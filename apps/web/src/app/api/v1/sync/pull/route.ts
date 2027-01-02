import { NextRequest, NextResponse } from 'next/server';
import prisma from '@hotel-pms/db';
import { authenticateSyncRequest } from '@/lib/sync-auth';
import { resolveBreakdownConfig } from '@/lib/room-rate-breakdown';
import { getOrDefaultSpaLoyaltyProgram } from '@/lib/spa/loyalty-service';

/**
 * GET /api/v1/sync/pull
 *
 * Secure desktop sync pull endpoint for Incremental Synchronization.
 */
export async function GET(req: NextRequest) {
  try {
    const propertyId  = req.nextUrl.searchParams.get('propertyId');
    const cursorParam = req.nextUrl.searchParams.get('cursor');
    const sinceParam  = req.nextUrl.searchParams.get('since');
    // New desktop clients synchronize guests through /sync/guests, which has
    // its own ID cursor and local transaction. Keep the legacy default for
    // older terminals until they are upgraded.
    const includeGuests = req.nextUrl.searchParams.get('includeGuests') !== 'false';
    const reconcileSessionIds = Array.from(new Set(
      (req.nextUrl.searchParams.get('reconcilePosSessionIds') || '')
        .split(',')
        .map(id => id.trim())
        .filter(id => /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id))
        .filter(Boolean)
    )).slice(0, 100);
    const limitParam  = req.nextUrl.searchParams.get('limit') || '500';
    
    // Support both ?since= (legacy) and ?cursor=
    const rawCursor = cursorParam || sinceParam;
    const since = rawCursor ? new Date(rawCursor) : undefined;
    const limit = parseInt(limitParam, 10);

    // 1. Establish Server Watermark
    // This protects against race conditions where records are modified during the query.
    const watermark = new Date();

    if (!propertyId) {
      return NextResponse.json({ error: 'propertyId is required' }, { status: 400 });
    }

    const authResult = await authenticateSyncRequest(req, propertyId);
    if (!authResult.success) {
      return NextResponse.json({ error: authResult.error }, { status: authResult.status });
    }

    // Helper to build queries that respect the watermark and incremental cursor
    const buildWhere = (baseWhere: any) => {
      if (!since) {
        // Initial sync: fetch all valid records up to watermark
        return { ...baseWhere, updatedAt: { lte: watermark } };
      }
      // Incremental sync: fetch ANY record (including inactive/deleted) changed in the window
      return { 
        propertyId: baseWhere.propertyId, // keep scope (e.g. propertyId or outletId)
        updatedAt: { gt: since, lte: watermark }
      };
    };

    const buildOutletWhere = (baseWhere: any) => {
      if (!since) {
        return { ...baseWhere, updatedAt: { lte: watermark } };
      }
      return { 
        outletId: baseWhere.outletId, 
        updatedAt: { gt: since, lte: watermark }
      };
    };

    const buildOrganizationWhere = (baseWhere: any) => {
      if (!since) {
        return { ...baseWhere, updatedAt: { lte: watermark } };
      }
      return { 
        organizationId: baseWhere.organizationId, 
        updatedAt: { gt: since, lte: watermark }
      };
    };

    let terminalOutletId: string | undefined = undefined;
    if (authResult.success && authResult.isDevice && authResult.deviceId) {
      const terminal = await prisma.posTerminal.findUnique({ where: { id: authResult.deviceId } });
      if (terminal) {
        terminalOutletId = terminal.outletId;
      }
    }

    // ---- Load property config -------------------------------------------
    const property = await prisma.property.findUnique({
      where: { id: propertyId },
    });

    if (!property) {
      return NextResponse.json({ error: 'Property not found' }, { status: 404 });
    }

    const syncBusinessDate = property.businessDate ?? new Date();

    // Front Desk and POS both use this sync endpoint. Ensure the property's
    // current business date is covered by an accounting period before either
    // client resumes posting offline transactions. This is intentionally
    // idempotent and never reopens a period that was deliberately closed.
    const accountingPeriod = await prisma.accountingPeriod.findFirst({
      where: {
        propertyId,
        periodStart: { lte: syncBusinessDate },
        periodEnd: { gte: syncBusinessDate },
      },
      select: { id: true },
    });

    if (!accountingPeriod) {
      const businessDate = new Date(syncBusinessDate);
      const periodStart = new Date(Date.UTC(businessDate.getUTCFullYear(), businessDate.getUTCMonth(), 1));
      const periodEnd = new Date(Date.UTC(businessDate.getUTCFullYear(), businessDate.getUTCMonth() + 1, 0));
      const periodName = new Intl.DateTimeFormat('en-US', {
        month: 'long',
        year: 'numeric',
        timeZone: 'UTC',
      }).format(businessDate);

      try {
        await prisma.accountingPeriod.create({
          data: {
            propertyId,
            name: periodName,
            periodStart,
            periodEnd,
            status: 'OPEN',
            notes: 'Automatically created during Front Desk/POS synchronization.',
          },
          select: { id: true },
        });
      } catch (error: any) {
        // Another Front Desk/POS sync may create the same period concurrently.
        // The unique propertyId + periodStart constraint makes that race safe.
        if (error?.code !== 'P2002') throw error;
      }
    }

    const noShowPolicy = await prisma.noShowPolicy.findFirst({
      where: { propertyId },
      orderBy: { name: 'asc' },
    });

    const cashAccounts = await prisma.cashAccount.findMany({
      // The shared sync feed also hydrates POS/server-banking accounts. The
      // front-desk client filters this set to FRONTDESK_TILL locally.
      where: buildWhere({ propertyId, isActive: true }),
      take: limit,
      orderBy: [{ updatedAt: 'asc' }, { id: 'asc' }],
    });

    // We include active Front Desk sessions, PLUS any that have changed recently
    // so the desktop knows when a session is submitted/completed/approved.
    const twoDaysAgo = new Date(watermark.getTime() - 2 * 24 * 60 * 60 * 1000);
    const frontdeskSessionsWhere: any = since 
      ? {
          propertyId,
          OR: [
            { status: 'OPEN' as any },
            { updatedAt: { gt: since, lte: watermark } }
          ]
        }
      : {
          propertyId,
          updatedAt: { lte: watermark },
          OR: [
            { status: 'OPEN' as any },
            { closedAt: { gte: twoDaysAgo } }
          ]
        };

    const frontdeskSessions = await prisma.frontdeskSession.findMany({
      where: frontdeskSessionsWhere,
      include: { cashMovements: true },
      take: limit,
      orderBy: [{ updatedAt: 'asc' }, { id: 'asc' }],
    });

    // Online booking alerts are part of the desktop snapshot so Front Desk
    // and POS can display them while fully offline after the last successful
    // pull. They are intentionally limited to guest-facing booking events.
    const onlineBookingNotificationTypes = [
      'RESERVATION_CREATED',
      'PAYMENT_RECEIVED',
      'RESERVATION_CANCELLED',
      'RESERVATION_EXPIRED',
      'SHIFT_APPROVED',
      'SHIFT_RETURNED',
      'SHIFT_APPROVED_WITH_VARIANCE',
    ];
    const onlineBookingNotifications = await prisma.notification.findMany({
      where: {
        propertyId,
        channel: 'in_app',
        readAt: null,
        category: { in: ['Operations', 'Finance'] },
        OR: onlineBookingNotificationTypes.map((notificationType) => ({
          metadata: { path: ['notificationType'], equals: notificationType },
        })),
        ...(since
          ? { createdAt: { gt: since, lte: watermark } }
          : { createdAt: { lte: watermark } }),
      },
      select: {
        id: true,
        propertyId: true,
        subject: true,
        body: true,
        category: true,
        priority: true,
        metadata: true,
        createdAt: true,
      },
      orderBy: { createdAt: 'desc' },
      take: limit,
    });

    // ---- Fetch Data -----------------------------------------------------
    // To support pagination across multiple tables, we fetch up to `limit` from EACH table,
    // then merge, sort by updatedAt, and slice the overall list to `limit`.

    const staffList = await prisma.staff.findMany({
      where: since
        ? { propertyAccess: { has: propertyId }, organizationId: property.organizationId, isActive: true, deletedAt: null, updatedAt: { gt: since, lte: watermark } }
        : { propertyAccess: { has: propertyId }, organizationId: property.organizationId, isActive: true, deletedAt: null, updatedAt: { lte: watermark } },
      take: limit,
      orderBy: [{ updatedAt: 'asc' }, { id: 'asc' }],
    });

    const rooms = await prisma.room.findMany({
      where: buildWhere({ propertyId, isActive: true }),
      include: {
        building: { select: { name: true } },
        floor: { select: { name: true, number: true } }
      },
      take: limit,
      orderBy: [{ updatedAt: 'asc' }, { id: 'asc' }],
    });

    const roomTypes = await prisma.roomType.findMany({
      where: buildWhere({ propertyId, isActive: true }),
      take: limit,
      orderBy: [{ updatedAt: 'asc' }, { id: 'asc' }],
    });

    const corporateAccounts = await prisma.corporateAccount.findMany({
      where: buildWhere({ propertyId }),
      take: limit,
      orderBy: [{ updatedAt: 'asc' }, { id: 'asc' }],
    });

    const ratePlans = await prisma.ratePlan.findMany({
      where: buildWhere({ propertyId, isActive: true }),
      take: limit,
      orderBy: [{ updatedAt: 'asc' }, { id: 'asc' }],
    });

    const rates = await prisma.rate.findMany({
      where: buildWhere({ propertyId }),
      take: limit,
      orderBy: [{ updatedAt: 'asc' }, { id: 'asc' }],
    });

    // Target window for Reservations: the operational in-house snapshot,
    // three days out, and the current day's departures. This must be based on
    // the property's business date rather than the terminal/server calendar
    // date. During night audit those dates can differ, and using `new Date()`
    // can leave the offline breakfast selector without the guest who qualified
    // on the last audited business date.
    const reservationWindowStart = new Date(syncBusinessDate);
    reservationWindowStart.setUTCDate(reservationWindowStart.getUTCDate() - 1);
    const reservationWindowEnd = new Date(syncBusinessDate);
    reservationWindowEnd.setUTCDate(reservationWindowEnd.getUTCDate() + 3);

    const resBaseWhere = {
      propertyId,
      deletedAt: null,
      OR: [
        { status: 'CHECKED_IN' },
        { status: 'CONFIRMED', checkIn: { lte: reservationWindowEnd, gte: reservationWindowStart } },
        { checkOut: { gte: reservationWindowStart, lte: reservationWindowEnd } }
      ]
    };

    const reservationInclude = {
      ...(includeGuests ? {
        primaryGuest: true,
        reservationGuests: { include: { guest: true } },
      } : {}),
      priorities: { select: { id: true, type: true, level: true, reason: true } },
      reservationRooms: { where: { status: 'ACTIVE' }, include: { room: true } },
      folios: { include: { items: true, payments: true, credits: true } },
      lockCredentials: true,
      lockOperations: { orderBy: { requestedAt: 'desc' as const }, take: 20 },
    } as const;

    const operationalReservations = await prisma.reservation.findMany({
      where: buildWhere(resBaseWhere),
      include: reservationInclude,
      take: limit,
      orderBy: [{ updatedAt: 'asc' }, { id: 'asc' }],
    });

    // A clean desktop install also needs cancelled online reservations so it
    // cannot recreate them from an old booking snapshot. Incremental pulls
    // already include every changed reservation through buildWhere(); this
    // supplemental query is only needed for the initial operational snapshot.
    const initiallyCancelledReservations = since
      ? []
      : await prisma.reservation.findMany({
          where: { propertyId, deletedAt: null, status: 'CANCELLED', updatedAt: { lte: watermark } },
          include: reservationInclude,
          take: limit,
          orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
        });

    const reservations = Array.from(
      new Map([...operationalReservations, ...initiallyCancelledReservations].map((reservation) => [reservation.id, reservation])).values(),
    );

    // Breakfast eligibility is an immutable Night Audit decision for the
    // current redeemable business date. It is intentionally pulled by the
    // property's business date on every sync, including incremental syncs,
    // so a terminal cannot retain yesterday's guest list after cutover.
    const breakfastEligibilitySnapshots = await prisma.breakfastEligibilitySnapshot.findMany({
      where: {
        propertyId,
        redeemableBusinessDate: syncBusinessDate,
        status: { in: ['ELIGIBLE', 'INELIGIBLE'] },
      },
      orderBy: [{ roomNumber: 'asc' }, { guestName: 'asc' }, { id: 'asc' }],
    });

    // A folio can change without its reservation.updatedAt changing (for
    // example, a payment, room charge, or credit application). Pull folios as
    // first-class sync data so individual guest folios are not missed by an
    // incremental desktop pull.
    const foliosChangedSinceCursor = await prisma.folio.findMany({
      where: since
        ? { propertyId, updatedAt: { gt: since, lte: watermark } }
        : { propertyId, status: 'OPEN', updatedAt: { lte: watermark } },
      include: { items: true, payments: true, credits: true },
      take: limit,
      orderBy: [{ updatedAt: 'asc' }, { id: 'asc' }],
    });

    // POS Configuration
    const posOutletsWhere: any = { propertyId, isActive: true };
    if (terminalOutletId) {
      posOutletsWhere.id = terminalOutletId;
    }

    const posOutlets = await prisma.posOutlet.findMany({
      where: buildWhere(posOutletsWhere),
      include: { warehouse: { select: { id: true } } },
      take: limit,
      orderBy: [{ updatedAt: 'asc' }, { id: 'asc' }],
    });
    
    const outletIds = posOutlets.map(o => o.id);
    const outletWarehouses = await prisma.warehouse.findMany({
      where: { propertyId, posOutletId: { in: outletIds }, isActive: true },
      select: { id: true },
    });
    const outletWarehouseIds = outletWarehouses.map((warehouse) => warehouse.id);
    const propertySettings = (property.settings as Record<string, unknown>) ?? {};
    const inventorySettings = (propertySettings.inventory as Record<string, unknown>) ?? {};
    const kitchenServiceOutletId = typeof inventorySettings.kitchenServiceOutletId === 'string'
      ? inventorySettings.kitchenServiceOutletId
      : null;
    const kitchenWarehouse = kitchenServiceOutletId
      ? await prisma.warehouse.findUnique({
          where: { posOutletId: kitchenServiceOutletId },
          select: { id: true },
        })
      : null;
    const posStockWarehouseIds = Array.from(new Set([
      ...outletWarehouseIds,
      kitchenWarehouse?.id,
    ].filter(Boolean) as string[]));
    // A POS terminal can sell kitchen items even when its physical outlet is
    // assigned to the bar. Sync all active production categories for the
    // property to offline tills; the assigned outlet is still used for
    // orders, tables, sessions, and inventory scope.
    const posCategoryWhere = terminalOutletId
      // Categories are a small reference dataset and are also the join used
      // by the offline POS to render products. Send the active category set
      // for device pulls even when the rest of the sync is incremental. This
      // repairs terminals that lost categories during an older incremental
      // sync and prevents a pool menu from disappearing after operator login.
      ? { outlet: { propertyId }, isActive: true, updatedAt: { lte: watermark } }
      : buildOutletWhere({ outletId: { in: outletIds }, isActive: true });
    const posCategories = await prisma.productCategory.findMany({
      where: posCategoryWhere,
      take: limit,
      orderBy: [{ updatedAt: 'asc' }, { id: 'asc' }],
    });
    
    // Product sync is property-scoped for a terminal. POS tills may sell
    // kitchen items routed through another outlet, and a modifier change does
    // not change the category's updatedAt. Restricting this query to the
    // categories returned in the current page can therefore drop a product
    // whose modifier changed independently (especially when categoryIds is
    // empty on an incremental pull).
    const posProductsBaseWhere: any = {
      propertyId,
      category: { outlet: { propertyId } },
    };

    // Modifiers are part of the POS product projection. A modifier can change
    // without the product itself changing, so include the parent product when
    // a modifier changed after the terminal's cursor. This prevents an offline
    // terminal from offering an option that the cloud has already deactivated.
    const changedModifierProductIds = since
      ? Array.from(new Set((await prisma.posProductModifier.findMany({
          where: {
            updatedAt: { gt: since, lte: watermark },
            product: {
              propertyId,
              category: { outlet: { propertyId } },
            },
          },
          select: { productId: true },
        })).map((modifier) => modifier.productId)))
      : [];
    const incrementalProductWhere = since
      ? {
          ...posProductsBaseWhere,
          OR: [
            { updatedAt: { gt: since, lte: watermark } },
            ...(changedModifierProductIds.length > 0
              ? [{ id: { in: changedModifierProductIds } }]
              : []),
          ],
        }
      : buildWhere({
          ...posProductsBaseWhere,
          isActive: true,
          category: { outlet: { propertyId }, isActive: true },
        });

    const posProducts = await prisma.posProduct.findMany({
      where: incrementalProductWhere,
      include: { modifiers: true },
      take: limit,
      orderBy: [{ updatedAt: 'asc' }, { id: 'asc' }],
    });

    // Only inventory mapped to active POS recipes belongs on a POS terminal.
    // Warehouse-only stock (assets, cleaning supplies, housekeeping items, etc.)
    // must remain available to inventory users without being synced to tills.
    const recipes = await prisma.recipe.findMany({
      where: buildWhere({ propertyId, isActive: true }),
      include: {
        versions: {
          where: { isActive: true },
          include: { ingredients: true },
        },
      },
      take: limit,
      orderBy: [{ updatedAt: 'asc' }, { id: 'asc' }],
    });
    const posRecipeStockItemIds = Array.from(new Set(
      recipes.flatMap((recipe: any) => recipe.versions.flatMap((version: any) =>
        version.ingredients.map((ingredient: any) => ingredient.stockItemId)
      )).filter(Boolean)
    ));
    const posDirectStockItemIds = posProducts.flatMap((product: any) => [
      ...(product.modifiers || []).map((modifier: any) => modifier.stockItemId),
    ]).filter(Boolean);
    const posMappedStockItemIds = Array.from(new Set([...posRecipeStockItemIds, ...posDirectStockItemIds]));

    // Inventory quantities are restricted to recipe-mapped items. On an
    // incremental pull, returning the mapped set also covers a newly-created
    // recipe link whose stock item itself has an older updatedAt timestamp.
    const stockWhere = buildWhere({ propertyId, warehouseId: { in: posStockWarehouseIds } });
    const stockItems = await prisma.stockItem.findMany({
      where: stockWhere,
      include: { stockUnits: true },
      take: limit,
      orderBy: [{ updatedAt: 'asc' }, { id: 'asc' }],
    });

    const mappedStockItems = posMappedStockItemIds.length > 0 
      ? await prisma.stockItem.findMany({
          where: { propertyId, id: { in: posMappedStockItemIds } },
          include: { stockUnits: true },
        })
      : [];

    const posFloorPlans = await prisma.posFloorPlan.findMany({
      where: buildOutletWhere({ outletId: { in: outletIds }, isActive: true }),
      take: limit,
      orderBy: [{ updatedAt: 'asc' }, { id: 'asc' }],
    });

    const posTables = await prisma.posTable.findMany({
      where: { floorPlanId: { in: posFloorPlans.map((fp: any) => fp.id) }, ...(!since ? { isActive: true, updatedAt: { lte: watermark } } : { updatedAt: { gt: since, lte: watermark } }) },
      take: limit,
      orderBy: [{ updatedAt: 'asc' }, { id: 'asc' }],
    });

    // ── POS Transactions (Sessions, Orders, KOTs, Payments) ──
    const buildPosSessionWhere = (baseWhere: any) => {
      if (!since) {
        // A POS session is a financial-control record, not disposable UI
        // cache data. The desktop may retain an old SUBMITTED projection while
        // Finance approves it days later. Returning only OPEN/recently-closed
        // sessions makes that approval impossible to recover after a cursor
        // reset or terminal reinstall, leaving the operator locked forever.
        // Include every session in the initial snapshot; global pagination
        // below still bounds each response and advances safely by timestamp.
        return { 
            ...baseWhere, 
            updatedAt: { lte: watermark }
        };
      }
      return {
        ...baseWhere,
        updatedAt: { gt: since, lte: watermark }
      };
    };

    const posSessions = await prisma.posSession.findMany({
      where: buildOutletWhere(buildPosSessionWhere({ outletId: { in: outletIds } })),
      include: { cashMovements: true },
      take: limit,
      orderBy: [{ updatedAt: 'asc' }, { id: 'asc' }],
    });

    // A terminal can have advanced its cursor before receiving Finance's
    // decision (or can have been offline for longer than the normal history
    // window). Re-send the exact local blocking aggregates so the desktop can
    // reconcile them without resetting its entire sync cursor.
    const recoveryPosSessions = reconcileSessionIds.length
      ? await prisma.posSession.findMany({
          where: {
            id: { in: reconcileSessionIds },
            outlet: { propertyId },
          },
          include: { cashMovements: true },
        })
      : [];
    const recoveryPosSessionIds = new Set(recoveryPosSessions.map(session => session.id));
    const posSessionById = new Map<string, any>();
    [...posSessions, ...recoveryPosSessions].forEach(session => posSessionById.set(session.id, session));
    const reconciledPosSessions = Array.from(posSessionById.values()).sort((a, b) =>
      a.updatedAt.getTime() - b.updatedAt.getTime() || a.id.localeCompare(b.id)
    );

    const buildPosOrderWhere = (baseWhere: any) => {
      if (!since) {
        const twoDaysAgo = new Date(watermark);
        twoDaysAgo.setDate(twoDaysAgo.getDate() - 2);
        return {
            ...baseWhere,
            updatedAt: { lte: watermark },
            OR: [
              // Keep every unpaid/non-terminal order available offline. Older
              // clients and imported orders may use OPEN/DRAFT-like statuses,
              // while the current enum uses SUBMITTED/IN_SERVICE.
              { status: { notIn: ['CLOSED', 'VOIDED'] }, paymentStatus: { not: 'PAID' } },
              { closedAt: { gte: twoDaysAgo } }
            ]
        };
      }
      return {
        ...baseWhere,
        updatedAt: { gt: since, lte: watermark }
      };
    };

    const posOrders = await prisma.posOrder.findMany({
      where: buildPosOrderWhere({ propertyId }),
      include: {
        items: { include: { modifiers: true } },
        checks: true,
        kots: { include: { items: true } },
        productionBatches: { include: { items: true } },
        payments: true
      },
      take: limit,
      orderBy: [{ updatedAt: 'asc' }, { id: 'asc' }],
    });

    const housekeepingTasks = await prisma.housekeepingTask.findMany({
      where: buildWhere({ propertyId }),
      take: limit,
      orderBy: [{ updatedAt: 'asc' }, { id: 'asc' }],
    });

    const maintenanceTickets = await prisma.maintenanceTicket.findMany({
      where: buildWhere({ propertyId }),
      take: limit,
      orderBy: [{ updatedAt: 'asc' }, { id: 'asc' }],
    });

    const laundryItems = await prisma.laundryItem.findMany({
      where: buildWhere({ propertyId }),
      take: limit,
      orderBy: [{ updatedAt: 'asc' }, { id: 'asc' }],
    });

    const laundryOrders = await prisma.laundryOrder.findMany({
      where: buildWhere({ propertyId }),
      include: {
        items: true,
        statusHistory: true,
      },
      take: limit,
      orderBy: [{ updatedAt: 'asc' }, { id: 'asc' }],
    });

    const allGuests = includeGuests
      ? await prisma.guest.findMany({
          where: buildWhere({ propertyId }),
          take: limit,
          orderBy: [{ updatedAt: 'asc' }, { id: 'asc' }]
        })
      : [];

    // ---- Merge and Paginate ---------------------------------------------
    
    // We attach an entityType and extract the updatedAt to globally sort
    type SyncEntity = { type: string, updatedAt: Date, data: any };
    let allEntities: SyncEntity[] = [];

    staffList.forEach(s => allEntities.push({ type: 'Staff', updatedAt: s.updatedAt, data: s }));
    rooms.forEach(s => allEntities.push({ type: 'Room', updatedAt: s.updatedAt, data: s }));
    roomTypes.forEach(s => allEntities.push({ type: 'RoomType', updatedAt: s.updatedAt, data: s }));
    corporateAccounts.forEach(s => allEntities.push({ type: 'CorporateAccount', updatedAt: s.updatedAt, data: s }));
    ratePlans.forEach(s => allEntities.push({ type: 'RatePlan', updatedAt: s.updatedAt, data: s }));
    rates.forEach(s => allEntities.push({ type: 'Rate', updatedAt: s.updatedAt, data: s }));
    reservations.forEach(s => allEntities.push({ type: 'Reservation', updatedAt: s.updatedAt, data: s }));
    posOutlets.forEach(s => allEntities.push({ type: 'PosOutlet', updatedAt: s.updatedAt, data: s }));
    posCategories.forEach(s => allEntities.push({ type: 'ProductCategory', updatedAt: s.updatedAt, data: s }));
    posProducts.forEach(s => allEntities.push({ type: 'PosProduct', updatedAt: s.updatedAt, data: s }));
    posFloorPlans.forEach(s => allEntities.push({ type: 'PosFloorPlan', updatedAt: s.updatedAt, data: s }));
    posTables.forEach(s => allEntities.push({ type: 'PosTable', updatedAt: s.updatedAt, data: s }));
    reconciledPosSessions.forEach(s => allEntities.push({ type: 'PosSession', updatedAt: s.updatedAt, data: s }));
    posOrders.forEach(s => allEntities.push({ type: 'PosOrder', updatedAt: s.updatedAt, data: s }));
    recipes.forEach(s => allEntities.push({ type: 'Recipe', updatedAt: s.updatedAt, data: s }));
    stockItems.forEach(s => allEntities.push({ type: 'StockItem', updatedAt: s.updatedAt, data: s }));
    housekeepingTasks.forEach(s => allEntities.push({ type: 'HousekeepingTask', updatedAt: s.updatedAt, data: s }));
    maintenanceTickets.forEach(s => allEntities.push({ type: 'MaintenanceTicket', updatedAt: s.updatedAt, data: s }));
    laundryItems.forEach(s => allEntities.push({ type: 'LaundryItem', updatedAt: s.updatedAt, data: s }));
    laundryOrders.forEach(s => allEntities.push({ type: 'LaundryOrder', updatedAt: s.updatedAt, data: s }));
    if (includeGuests) {
      allGuests.forEach(s => allEntities.push({ type: 'Guest', updatedAt: s.updatedAt, data: s }));
    }

    // ---- Fetch city-ledger invoices, payments, and guest credits ---------
    // These records are intentionally outside the cursor-paginated entity
    // stream. Front Desk needs the complete local city-ledger subledger to
    // settle walk-outs/corporate invoices offline and calculate outstanding
    // balances from allocations. Restricting this to REFUND_OWED caused the
    // offline City Ledger tab to appear empty even though online invoices
    // already existed.
    const cityLedgerEntries = await prisma.cityLedgerEntry.findMany({
      where: {
        propertyId,
        type: { in: ['TRANSFER_IN', 'PAYMENT', 'REFUND_OWED'] },
      },
      orderBy: { createdAt: 'asc' },
    });
    
    const cityLedgerAllocations = await prisma.cityLedgerAllocation.findMany({
      where: { payment: { propertyId, type: { in: ['PAYMENT', 'REFUND_OWED'] } } },
      orderBy: { createdAt: 'asc' },
    });

    // Sort globally by updatedAt ascending
    allEntities.sort((a, b) => a.updatedAt.getTime() - b.updatedAt.getTime());

    let hasMore = false;
    let nextCursor = watermark.toISOString();

    // Recovery records are point lookups for stale local state. They must not
    // move the incremental cursor backwards or cause the same page to repeat.
    const pageableEntities = since
      ? allEntities.filter(entity => !(entity.type === 'PosSession' && recoveryPosSessionIds.has(entity.data.id)))
      : allEntities;

    if (pageableEntities.length > limit) {
      // Find the safe cutoff timestamp
      const cutoffEntity = pageableEntities[limit - 1];
      const cutoffTime = cutoffEntity.updatedAt.getTime();
      
      // To prevent skipping records with identical timestamps, we must include ALL records 
      // up to the exact cutoffTime, even if it slightly exceeds the limit.
      const safeEntities = allEntities.filter(e =>
        (e.type === 'PosSession' && recoveryPosSessionIds.has(e.data.id)) ||
        e.updatedAt.getTime() <= cutoffTime
      );
      
      if (pageableEntities.some(e => e.updatedAt.getTime() > cutoffTime)) {
        hasMore = true;
      }
      
      allEntities = safeEntities;
      nextCursor = new Date(cutoffTime).toISOString();
    }

    // Now re-group back into arrays
    const finalStaff = allEntities.filter(e => e.type === 'Staff').map(e => e.data);
    const finalRooms = allEntities.filter(e => e.type === 'Room').map(e => e.data);
    const finalRoomTypes = allEntities.filter(e => e.type === 'RoomType').map(e => e.data);
    // A reservation carries a corporateAccountId foreign key, so the account
    // must travel with the reservation even when global pagination splits the
    // account and reservation into different pages. Without this dependency
    // closure, desktop stores the ID but cannot hydrate CorporateAccount and
    // incorrectly reports "Corporate Link Missing Offline".
    let finalCorporateAccounts = allEntities.filter(e => e.type === 'CorporateAccount').map(e => e.data);
    const finalRatePlans = allEntities.filter(e => e.type === 'RatePlan').map(e => e.data);
    const finalRates = allEntities.filter(e => e.type === 'Rate').map(e => e.data);
    const finalReservations = allEntities.filter(e => e.type === 'Reservation').map(e => e.data);
    const finalOutlets = allEntities.filter(e => e.type === 'PosOutlet').map(e => e.data);
    const finalCategories = allEntities.filter(e => e.type === 'ProductCategory').map(e => e.data);
    const finalProducts = allEntities.filter(e => e.type === 'PosProduct').map(e => e.data);
    const finalFloorPlans = allEntities.filter(e => e.type === 'PosFloorPlan').map(e => e.data);
    const finalTables = allEntities.filter(e => e.type === 'PosTable').map(e => e.data);
    const finalPosSessions = allEntities.filter(e => e.type === 'PosSession').map(e => e.data);
    const finalPosOrders = allEntities.filter(e => e.type === 'PosOrder').map(e => e.data);
    const finalRecipes = allEntities.filter(e => e.type === 'Recipe').map(e => e.data);
    const finalStockItems = allEntities.filter(e => e.type === 'StockItem').map(e => e.data);
    
    // Merge mapped stock items that might have older updated_at timestamps
    const finalStockItemIds = new Set(finalStockItems.map(s => s.id));
    mappedStockItems.forEach(s => {
      if (!finalStockItemIds.has(s.id)) finalStockItems.push(s);
    });

    const finalHousekeepingTasks = allEntities.filter(e => e.type === 'HousekeepingTask').map(e => e.data);
    const finalMaintenanceTickets = allEntities.filter(e => e.type === 'MaintenanceTicket').map(e => e.data);
    const finalLaundryItems = allEntities.filter(e => e.type === 'LaundryItem').map(e => e.data);
    const finalLaundryOrders = allEntities.filter(e => e.type === 'LaundryOrder').map(e => e.data);

    // Pool Terminal snapshot. Pool configuration and operational records are
    // small enough to travel as reference data, allowing the terminal to
    // render and continue local operations without an HTTP connection.
    const poolFacilities = await prisma.poolFacility.findMany({
      where: { propertyId, isActive: true },
      include: {
        passTypes: { where: { isActive: true }, orderBy: { name: 'asc' } },
        resources: { where: { isActive: true }, orderBy: { name: 'asc' } },
      },
      orderBy: { name: 'asc' },
    });
    const poolFacilityIds = poolFacilities.map((facility) => facility.id);
    const poolEntries = await prisma.poolEntry.findMany({
      where: {
        propertyId,
        facilityId: { in: poolFacilityIds },
        OR: [
          { status: { in: ['ACTIVE', 'RESERVED'] } },
          { entryDate: { gte: new Date(watermark.getTime() - 31 * 24 * 60 * 60 * 1000) } },
        ],
      },
      include: {
        guest: { select: { id: true, firstName: true, lastName: true, phone: true } },
        passType: { select: { id: true, name: true, code: true, guestClass: true } },
      },
      orderBy: { createdAt: 'desc' },
      take: 1000,
    });
    const poolSafetyChecks = await prisma.poolSafetyCheck.findMany({
      where: { propertyId, facilityId: { in: poolFacilityIds } },
      orderBy: { checkedAt: 'desc' },
      take: 100,
    });
    const poolIncidents = await prisma.poolIncident.findMany({
      where: { propertyId, facilityId: { in: poolFacilityIds }, status: { not: 'RESOLVED' } },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
    const poolResourceBookings = await prisma.poolResourceBooking.findMany({
      where: { propertyId, resource: { facilityId: { in: poolFacilityIds } }, status: { not: 'COMPLETED' } },
      orderBy: { startAt: 'asc' },
      take: 500,
    });

    const referencedCorporateAccountIds = [...new Set(
      finalReservations
        .map((reservation: any) => reservation.corporateAccountId)
        .filter(Boolean),
    )];
    if (referencedCorporateAccountIds.length > 0) {
      const includedCorporateAccountIds = new Set(
        finalCorporateAccounts.map((account: any) => account.id),
      );
      const missingCorporateAccounts = await prisma.corporateAccount.findMany({
        where: {
          propertyId,
          id: { in: referencedCorporateAccountIds },
          updatedAt: { lte: watermark },
        },
      });
      finalCorporateAccounts = [
        ...finalCorporateAccounts,
        ...missingCorporateAccounts.filter((account) => !includedCorporateAccountIds.has(account.id)),
      ];
    }

    // Existing desktop reservations may already be cached locally, so they
    // may not appear in an incremental reservation page after a corporate link
    // is added. Always include active accounts as small reference data so the
    // local CorporateAccount navigation can be hydrated before offline check-in.
    const activeCorporateAccounts = await prisma.corporateAccount.findMany({
      where: { propertyId, isActive: true },
    });
    const mergedCorporateAccountIds = new Set(
      finalCorporateAccounts.map((account: any) => account.id),
    );
    finalCorporateAccounts = [
      ...finalCorporateAccounts,
      ...activeCorporateAccounts.filter((account) => !mergedCorporateAccountIds.has(account.id)),
    ];

    // Pending discount requests are not written to ReservationRoom until the
    // night auditor approves them. Include their immutable request snapshot so
    // offline front desk can show the request status without treating it as an
    // approved price change.
    const pendingDiscounts = await prisma.approvalRequest.findMany({
      where: { propertyId, type: 'DISCOUNT', status: 'PENDING' },
      select: { id: true, reason: true, snapshot: true, details: true },
    });
    const pendingDiscountByRoom = new Map<string, any>();
    for (const approval of pendingDiscounts) {
      const snapshot: any = approval.snapshot || approval.details || {};
      const roomId = snapshot.reservationRoomId;
      if (snapshot.targetType === 'RESERVATION_ROOM' && roomId) {
        pendingDiscountByRoom.set(roomId, {
          id: approval.id,
          type: snapshot.discountType,
          amount: Number(snapshot.discountAmount || 0),
          percent: Number(snapshot.discountPercent || 0),
          reason: snapshot.reason || approval.reason,
        });
      }
    }

    // Full complimentary reservations are represented by a complimentary
    // record rather than a numeric one-night discount. The desktop deposit
    // guard needs that distinction so a multi-night FULL reservation does not
    // incorrectly expose the manager bypass action.
    const complimentaryRoomIds = [...new Set(
      finalReservations.flatMap((reservation: any) =>
        (reservation.reservationRooms || []).map((room: any) => room.roomId).filter(Boolean),
      ),
    )];
    const complimentaryGuestIds = [...new Set(
      finalReservations.map((reservation: any) => reservation.primaryGuestId).filter(Boolean),
    )];
    const complimentaryRecords = complimentaryRoomIds.length && complimentaryGuestIds.length
      ? await prisma.complimentaryRecord.findMany({
          where: {
            propertyId,
            sourceModule: 'FRONT_DESK',
            roomId: { in: complimentaryRoomIds },
            guestId: { in: complimentaryGuestIds },
            status: { in: ['PENDING_NIGHT_AUDIT', 'UNRESOLVED', 'VERIFIED'] },
          },
          select: { roomId: true, guestId: true, complType: true, businessDate: true },
        })
      : [];
    const complimentaryByRoomGuest = new Map<string, typeof complimentaryRecords>();
    for (const record of complimentaryRecords) {
      const key = `${record.roomId}:${record.guestId}`;
      const existing = complimentaryByRoomGuest.get(key) || [];
      existing.push(record);
      complimentaryByRoomGuest.set(key, existing);
    }

    // Shared corporate folios are independent of reservation.updatedAt. They
    // must be included on incremental pulls as well, otherwise a payment,
    // credit application, or night-audit correction on the ledger never
    // reaches the desktop unless one of the linked reservations changes.
    const sharedCorporateFolios = await prisma.folio.findMany({
      where: {
        propertyId,
        type: 'CITY_LEDGER',
        status: 'OPEN',
      },
      include: { items: true, payments: true, credits: true },
    });
    const sharedCorporateFolioByAccount = new Map(
      sharedCorporateFolios.map((folio: any) => [folio.corporateAccountId, folio]),
    );

    // Flatten folios from the resulting reservations. Guest records are
    // intentionally excluded for new clients; /sync/guests owns that cache.
    const guestMap = new Map<string, any>();
    if (includeGuests) {
      allEntities
        .filter(e => e.type === 'Guest')
        .forEach(e => guestMap.set(e.data.id, e.data));
    }
    const folioById = new Map<string, any>();
    const addFolio = (folio: any) => {
      if (folio?.id) folioById.set(folio.id, folio);
    };
    const plainReservations = finalReservations.map(r => {
      if (includeGuests && r.primaryGuest) guestMap.set(r.primaryGuest.id, r.primaryGuest);
      if (includeGuests) {
        (r.reservationGuests || []).forEach((rg: any) => { if (rg.guest) guestMap.set(rg.guest.id, rg.guest); });
      }
      r.folios.forEach((f: any) => addFolio(f));
      const sharedCorporateFolio = r.corporateAccountId
        ? sharedCorporateFolioByAccount.get(r.corporateAccountId)
        : null;
      if (sharedCorporateFolio && !r.folios.some((f: any) => f.id === sharedCorporateFolio.id)) {
        addFolio(sharedCorporateFolio);
      }

      const roomId = r.reservationRooms?.[0]?.roomId || null;
      const roomNumber = r.reservationRooms?.[0]?.room?.number || null;
      const roomTypeId = r.reservationRooms?.[0]?.room?.roomTypeId || null;
      const reservationRoom = r.reservationRooms?.[0] || null;
      const pendingDiscount = reservationRoom?.id ? pendingDiscountByRoom.get(reservationRoom.id) : null;
      const reservationStart = new Date(r.checkIn);
      const reservationEnd = new Date(r.checkOut);
      const complimentaryType = reservationRoom?.roomId && r.primaryGuestId
        ? (complimentaryByRoomGuest.get(`${reservationRoom.roomId}:${r.primaryGuestId}`) || [])
            .filter((record) => record.businessDate >= reservationStart && record.businessDate < reservationEnd)
            .sort((a, b) => b.businessDate.getTime() - a.businessDate.getTime())[0]?.complType || null
        : null;

      const { primaryGuest, reservationGuests, folios: rFolios, reservationRooms, ...rest } = r;
      // Reservation rooms are flattened for the desktop cache. Keep the
      // approved pricing adjustment fields in that flattened record too;
      // otherwise offline detail pages can only display the room type's full
      // base rate after a discount has been approved in the cloud.
      return {
        ...rest,
        roomId,
        roomNumber,
        roomTypeId,
        // Keep the reservation-room identity stable on the desktop. This is
        // different from the physical Room.id and is required by follow-up
        // offline events such as discount and complimentary requests.
        reservationRoomId: reservationRoom?.id ?? null,
        reservationRoomStatus: reservationRoom?.status ?? null,
        discountType: reservationRoom?.discountType ?? null,
        discountAmount: complimentaryType === 'FULL' ? 0 : (reservationRoom?.discountAmount ?? null),
        complimentaryType,
        discountPercent: reservationRoom?.discountPercent ?? null,
        discountReason: reservationRoom?.discountReason ?? null,
        discountApprovalId: reservationRoom?.discountApprovalId ?? null,
        pendingDiscountType: pendingDiscount?.type ?? null,
        pendingDiscountAmount: pendingDiscount?.amount ?? null,
        pendingDiscountPercent: pendingDiscount?.percent ?? null,
        pendingDiscountReason: pendingDiscount?.reason ?? null,
        pendingDiscountApprovalId: pendingDiscount?.id ?? null,
      };
    });

    sharedCorporateFolios.forEach(addFolio);
    foliosChangedSinceCursor.forEach(addFolio);
    // A reservation has one local folio and a corporate account has one
    // shared city-ledger folio. Older desktop clients enforce those
    // relationships with unique SQLite indexes, so do not send duplicate
    // representations of the same logical folio when a reservation snapshot
    // and the shared-ledger reference both appear in the pull page.
    const folioIdentityKeys = new Set<string>();
    const folios = Array.from(folioById.values()).filter((folio: any) => {
      const reservationId = typeof folio.reservationId === 'string' ? folio.reservationId.trim() : '';
      const corporateAccountId = typeof folio.corporateAccountId === 'string' ? folio.corporateAccountId.trim() : '';
      const identity = reservationId
        ? `reservation:${reservationId}`
        : folio.type === 'CITY_LEDGER' && corporateAccountId
          ? `corporate:${corporateAccountId}`
          : `folio:${folio.id}`;
      if (folioIdentityKeys.has(identity)) return false;
      folioIdentityKeys.add(identity);
      return true;
    });

    // Issued event invoices are first-class front-desk receivables. Keep the
    // offline tab searchable without exposing draft/void invoices to cashiers.
    const eventInvoices = await prisma.eventInvoice.findMany({
      where: since
        ? { OR: [{ propertyId }, { event: { propertyId } }], updatedAt: { gt: since, lte: watermark }, status: { notIn: ['DRAFT', 'VOID'] }, workflowStatus: 'ISSUED' }
        : { OR: [{ propertyId }, { event: { propertyId } }], status: { notIn: ['DRAFT', 'VOID'] }, workflowStatus: 'ISSUED', updatedAt: { lte: watermark } },
      include: {
        event: { include: { guest: true, corporateAccount: true } },
        cityLedgerAccount: true,
        cityLedgerInvoice: { include: { entries: true } },
        leaseBillingSchedule: { include: { leaseContract: { include: { hall: true, corporateAccount: true } } } },
      },
      take: limit,
      orderBy: [{ updatedAt: 'asc' }, { id: 'asc' }],
    });

    // Read-only event schedule for the offline Front Desk. Event operations
    // stay cloud-authoritative; the desktop only receives the current booking
    // snapshot needed for operational visibility.
    const eventSchedule = await prisma.eventBooking.findMany({
      where: {
        hall: { propertyId },
        status: { not: 'CANCELLED' },
        event: { status: { not: 'CANCELLED' } },
      },
      select: {
        id: true, eventId: true, hallId: true, startTime: true, endTime: true,
        setupBufferMinutes: true, teardownBufferMinutes: true, status: true, updatedAt: true,
        hall: { select: { name: true, code: true, capacity: true } },
        event: { select: { name: true, status: true, contactName: true, expectedGuests: true } },
      },
      orderBy: [{ updatedAt: 'asc' }, { id: 'asc' }],
    });
    const eventHalls = await prisma.hall.findMany({
      where: { propertyId, isActive: true },
      select: { id: true, name: true, code: true, capacity: true, updatedAt: true },
      orderBy: { name: 'asc' },
    });
    
    // Resolve permissions for staff
    const staffWithPermissions = await Promise.all(
      finalStaff.map(async (staff: any) => {
        let permissions: string[] = [];
        let roleName = '';
        const normalizedPosition = String(staff.position ?? '')
          .trim()
          .toUpperCase()
          .replace(/[^A-Z0-9]/g, '');
        const roleProvidesPosAccess = new Set([
          'WAITER', 'WAITRESS', 'CASHIER', 'POS', 'POSOPERATOR', 'POSCASHIER',
          'FNBMANAGER', 'MANAGER', 'HOTELMANAGER', 'POOLOPERATOR', 'POOLMANAGER',
          'SWIMMINGPOOLOPERATOR', 'SWIMMINGPOOLMANAGER',
          'RECEPTIONIST', 'FRONTDESK', 'FRONTDESKOPERATOR', 'FRONTDESKMANAGER',
          'SPARECEPTIONIST', 'SPACASHIER', 'SPAFRONTDESK', 'SPAMANAGER', 'SPATHERAPIST',
          'GENERALCASHIER', 'NIGHTAUDITOR', 'ADMIN', 'SUPERADMIN', 'CEO', 'OWNER',
        ]).has(normalizedPosition);
        let hasPosAccess = roleProvidesPosAccess;
        
        if (staff.userId) {
          const userRoles = await prisma.userRole.findMany({
            where: { userId: staff.userId, role: { organizationId: property.organizationId }, OR: [{ propertyId }, { propertyId: null }] },
            include: { role: { include: { permissions: { include: { permission: true } } } } }
          });

          permissions = Array.from(new Set<string>(
            userRoles.flatMap((ur: any) => ur.role.permissions.map((rp: any) => rp.permission.name))
          ));
          roleName = userRoles[0]?.role?.name ?? staff.position;

          hasPosAccess = roleProvidesPosAccess || permissions.some(p =>
            p === 'ACCESS_POS' || p === 'ACCESS_FRONT_DESK' || p === 'ACCESS_SPA' || p.startsWith('spa.') || p.startsWith('ACCESS_KEYCARD')
          );
        }

        // Fetch which outlets this staff member can operate in
        const outletAccess = await prisma.staffPosOutletAccess.findMany({
          where: { staffId: staff.id, outlet: { propertyId } },
          select: { outletId: true },
        });
        const allowedOutletIds = outletAccess.map((a: any) => a.outletId);

        return {
          id:              staff.id,
          firstName:       staff.firstName,
          lastName:        staff.lastName,
          // The operational position is the stable role used by offline POS
          // login. Permission role names can be generic (for example MEMBER)
          // and would otherwise hide valid operators after sync.
          role:            staff.position || roleName,
          posPinHash:      staff.posPinHash ?? null,
          posTokenVersion: staff.posTokenVersion,
          isActive:        staff.isActive,
          hasPosAccess,
          permissionsJson: JSON.stringify(permissions),
          allowedOutletIds,
        };
      })
    );

    const settings = (property.settings as Record<string, unknown>) ?? {};
    const financialControls = (settings.financialControls as Record<string, unknown>) ?? {};
    const spaWindowStart = new Date(Date.now() - 14 * 24 * 60 * 60 * 1000);
    const [
      spaLocations,
      spaServiceCategories,
      spaServices,
      spaTherapists,
      spaRooms,
      spaResources,
      spaServiceVariants,
      spaServiceAddons,
      spaServiceResourceRequirements,
      spaEquipment,
      spaAppointments,
      spaRetailProducts,
      spaConsultationTickets,
    ] = await Promise.all([
      prisma.spaLocation.findMany({ where: { propertyId }, orderBy: { createdAt: 'asc' } }),
      prisma.spaServiceCategory.findMany({ where: { propertyId }, orderBy: { sortOrder: 'asc' } }),
      prisma.spaService.findMany({
        where: { propertyId },
        include: {
          consumables: { include: { stockItem: { select: { id: true, name: true, baseUnit: true, costPrice: true, quantityOnHand: true } } } },
          variants: { where: { isActive: true }, orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }] },
          addonLinks: {
            where: { addon: { isActive: true } },
            include: { addon: true },
            orderBy: [{ sortOrder: 'asc' }],
          },
          resourceRequirements: { orderBy: [{ resourceKind: 'asc' }] },
          steps: { where: { isActive: true }, orderBy: [{ sequence: 'asc' }, { createdAt: 'asc' }] },
          formFields: { where: { isActive: true }, orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }] },
          consentTemplates: { where: { isActive: true }, orderBy: [{ createdAt: 'asc' }] },
          productRecommendations: {
            where: { isActive: true },
            include: { posProduct: { select: { id: true, name: true, price: true, itemCode: true } } },
            orderBy: { priority: 'asc' },
          },
        },
        orderBy: { name: 'asc' },
      }),
      prisma.spaTherapist.findMany({
        where: { propertyId, isActive: true },
        include: { qualifiedServices: { select: { serviceId: true } } },
        orderBy: { displayName: 'asc' },
      }),
      prisma.spaRoom.findMany({ where: { propertyId }, orderBy: { code: 'asc' } }),
      prisma.spaResource.findMany({ where: { propertyId }, orderBy: { code: 'asc' } }),
      prisma.spaServiceVariant.findMany({ where: { propertyId }, orderBy: [{ spaServiceId: 'asc' }, { sortOrder: 'asc' }] }),
      prisma.spaServiceAddon.findMany({ where: { propertyId }, orderBy: [{ spaLocationId: 'asc' }, { sortOrder: 'asc' }] }),
      prisma.spaServiceResourceRequirement.findMany({ where: { propertyId }, orderBy: [{ spaServiceId: 'asc' }, { resourceKind: 'asc' }] }),
      prisma.spaEquipment.findMany({ where: { propertyId }, orderBy: { name: 'asc' } }),
      prisma.spaAppointment.findMany({
        where: {
          propertyId,
          OR: [
            { scheduledStart: { gte: spaWindowStart } },
            { updatedAt: { gt: since ?? new Date(0), lte: watermark } },
          ],
        },
        include: {
          items: {
            include: {
              session: true,
              steps: { orderBy: { sequence: 'asc' } },
              therapists: { include: { therapist: { select: { id: true, displayName: true } } }, orderBy: { role: 'asc' } },
              equipment: { select: { id: true, name: true, serialCode: true, extraFee: true } },
            },
            orderBy: { scheduledStart: 'asc' },
          },
          intakes: { orderBy: { createdAt: 'asc' } },
          consents: { orderBy: { createdAt: 'asc' } },
          resourceBookings: true,
        },
        orderBy: { scheduledStart: 'asc' },
        take: 400,
      }),
      prisma.spaRetailProduct.findMany({
        where: { propertyId, isActive: true },
        include: {
          posProduct: { select: { id: true, name: true, itemCode: true, price: true, taxRate: true, image: true } },
          stockItem: { select: { id: true, name: true, baseUnit: true, quantityOnHand: true, costPrice: true, reorderLevel: true } },
        },
        orderBy: { createdAt: 'desc' },
      }),
      prisma.supportTicket.findMany({
        where: {
          organizationId: property.organizationId,
          number: { startsWith: 'CONS-' },
        },
        orderBy: { createdAt: 'desc' },
        take: 100,
      }).catch(() => []),
    ]);

    const spaOutletIds = spaLocations.map((l) => l.posOutletId).filter((o): o is string => Boolean(o));
    const [spaRecentOrders, spaOpenSessions] = await Promise.all([
      spaOutletIds.length
        ? prisma.posOrder.findMany({
            where: { propertyId, outletId: { in: spaOutletIds } },
            include: {
              items: { select: { id: true, productName: true, quantity: true, unitPrice: true, total: true } },
              payments: { select: { id: true, method: true, amount: true, status: true, paidAt: true } },
            },
            orderBy: { createdAt: 'desc' },
            take: 80,
          })
        : Promise.resolve([]),
      spaOutletIds.length
        ? prisma.posSession.findMany({
            where: { outletId: { in: spaOutletIds }, status: 'OPEN' },
            include: { cashMovements: true },
            orderBy: { openedAt: 'desc' },
          })
        : Promise.resolve([]),
    ]);
    const finalPosSessionsById = new Map<string, any>();
    for (const s of finalPosSessions as any[]) {
      if (s?.id) finalPosSessionsById.set(String(s.id), s);
    }
    for (const s of spaOpenSessions) {
      finalPosSessionsById.set(s.id, s);
    }
    const mergedPosSessions = Array.from(finalPosSessionsById.values());
    const spaWarehouseIds = spaLocations.map((l) => l.warehouseId).filter((w): w is string => Boolean(w));
    const [
      spaStockItems,
      spaBatches,
      spaTransactions,
      spaAlerts,
      spaMembershipPlans,
      spaMemberships,
      spaPackages,
      spaPackagePurchases,
      spaCreditLedger,
      spaVouchers,
      spaLoyaltyProgramRaw,
      spaLoyaltyAccounts,
      spaLoyaltyTransactions,
    ] =
      await Promise.all([
        spaWarehouseIds.length
          ? prisma.stockItem.findMany({
              where: { propertyId, warehouseId: { in: spaWarehouseIds }, isActive: true },
              include: { spaRetailProducts: { where: { isActive: true }, take: 1 } },
              orderBy: { name: 'asc' },
            })
          : [],
        spaWarehouseIds.length
          ? prisma.stockBatch.findMany({
              where: { propertyId, warehouseId: { in: spaWarehouseIds } },
              include: { stockItem: { select: { id: true, name: true, baseUnit: true, stockType: true } } },
              orderBy: [{ expiryDate: 'asc' }, { receivedAt: 'desc' }],
              take: 150,
            })
          : [],
        spaWarehouseIds.length
          ? prisma.stockTransaction.findMany({
              where: { propertyId, warehouseId: { in: spaWarehouseIds } },
              include: {
                stockItem: { select: { id: true, name: true, baseUnit: true } },
                stockBatch: { select: { id: true, batchNumber: true } },
              },
              orderBy: { timestamp: 'desc' },
              take: 60,
            })
          : [],
        spaWarehouseIds.length
          ? prisma.inventoryAlert.findMany({
              where: { propertyId, status: 'OPEN', stockItem: { warehouseId: { in: spaWarehouseIds } } },
              include: { stockItem: { select: { id: true, name: true, quantityOnHand: true, reorderLevel: true, baseUnit: true } } },
              orderBy: { createdAt: 'desc' },
            })
          : [],
        prisma.spaMembershipPlan.findMany({ where: { propertyId, isActive: true }, orderBy: { price: 'asc' } }),
        prisma.spaMembership.findMany({
          where: { propertyId, status: 'ACTIVE' },
          include: { plan: { select: { id: true, name: true, billingCycle: true, discountPercent: true } } },
          orderBy: { createdAt: 'desc' },
          take: 100,
        }),
        prisma.spaPackage.findMany({
          where: { propertyId, isActive: true },
          include: { eligibleService: { select: { id: true, name: true, price: true } } },
          orderBy: { price: 'asc' },
        }),
        prisma.spaPackagePurchase.findMany({
          where: { propertyId, status: 'ACTIVE' },
          include: { spaPackage: { select: { id: true, name: true, packageType: true, isShareable: true } } },
          orderBy: { createdAt: 'desc' },
          take: 100,
        }),
        prisma.spaCreditLedger.findMany({ where: { propertyId }, orderBy: { createdAt: 'desc' }, take: 80 }),
        prisma.spaVoucher.findMany({ where: { propertyId, isActive: true }, orderBy: { createdAt: 'desc' }, take: 50 }),
        getOrDefaultSpaLoyaltyProgram(prisma, property.organizationId, propertyId),
        prisma.spaLoyaltyAccount.findMany({
          where: { propertyId },
          include: {
            guest: { select: { id: true, firstName: true, lastName: true, phone: true, email: true, isVip: true, vipLevel: true } },
          },
          orderBy: [{ pointsBalance: 'desc' }, { updatedAt: 'desc' }],
          take: 500,
        }),
        prisma.spaLoyaltyTransaction.findMany({
          where: { propertyId },
          include: {
            guest: { select: { id: true, firstName: true, lastName: true, phone: true } },
          },
          orderBy: { createdAt: 'desc' },
          take: 120,
        }),
      ]);

    const spaLoyaltyProgram = {
      ...spaLoyaltyProgramRaw,
      earnCurrencyUnit: Number(spaLoyaltyProgramRaw.earnCurrencyUnit),
      earnPointsPerUnit: Number(spaLoyaltyProgramRaw.earnPointsPerUnit),
      nairaPerPoint: Number(spaLoyaltyProgramRaw.nairaPerPoint),
    };

    const propertyPayload = {
      id: property.id,
      name: property.name,
      propertyType: property.propertyType,
      address: property.address,
      city: property.city,
      state: property.state,
      phone: property.phone,
      email: property.email,
      currency: property.baseCurrency,
      timezone: property.timezone,
      businessDate: property.businessDate,
      breakfastEligibilitySnapshotDate: property.breakfastEligibilitySnapshotDate,
      auditStatus: property.auditStatus,
      isActive: property.isActive,
      keyAccessMode: property.keyAccessMode === 'MANUAL_KEY' ? 'MANUAL_KEY' : 'HARDWARE_ENCODER',
      kitchenServiceOutletId,
      earlyCheckinWindowHours: (settings.earlyCheckinWindowHours as number) ?? 2,
      bankingModel: ((settings.pos as any)?.bankingModel as string) ?? 'CENTRAL_CASHIER',
      fnbInventoryControlMode: String((settings.fnb as any)?.inventoryControl?.mode || 'DEDUCT').toUpperCase() === 'SALE_ONLY' ? 'SALE_ONLY' : 'DEDUCT',
      depositApprovalThreshold: Number(financialControls.depositApprovalThreshold ?? 250000),
      creditAdjustmentApprovalThreshold: Number(financialControls.creditAdjustmentApprovalThreshold ?? 1),
      refundApprovalThreshold: Number(financialControls.refundApprovalThreshold ?? 1),
      offlineHighValueDepositPolicy: String(financialControls.offlineHighValueDepositPolicy ?? 'ALLOW_WITH_APPROVAL').toUpperCase(),
      noShowCutoffTime: noShowPolicy?.cutoffTime ?? '02:00',
      checkInTime: property.checkInTime || '14:00',
      checkOutTime: property.checkOutTime || '12:00',
      stayTimingPolicyJson: JSON.stringify(((property.settings as any)?.stayTimingPolicy) ?? null),
      guestServiceCatalogJson: JSON.stringify(((property.settings as any)?.guestServiceCatalog) ?? null),
      noShowGracePeriodMinutes: noShowPolicy?.gracePeriodMinutes ?? 0,
      noShowChargeType: noShowPolicy?.chargeType ?? 'FIRST_NIGHT',
      noShowChargeValue: Number(noShowPolicy?.chargeValue ?? 0),
      noShowRefundableUnusedNights: noShowPolicy?.refundableUnusedNights ?? true,
      noShowAllowReinstatement: noShowPolicy?.allowReinstatement ?? true,
      noShowReinstatementRequiresApproval: noShowPolicy?.reinstatementRequiresApproval ?? true,
      rateBreakdownJson: JSON.stringify(resolveBreakdownConfig(property.settings as any)),
      rateBreakdownConfigVersion: Number((resolveBreakdownConfig(property.settings as any) as any).version ?? 1),
    };

    return NextResponse.json({
      // Pagination metadata
      syncedAt:   nextCursor,
      hasMore:    hasMore,
      
      property:   propertyPayload,
      cashAccounts,
      frontdeskSessions,
      staff:      staffWithPermissions,
      rooms:      finalRooms,
      roomTypes:  finalRoomTypes,
      corporateAccounts: finalCorporateAccounts,
      ratePlans: finalRatePlans,
      rates: finalRates,
      reservations: plainReservations,
      breakfastEligibilitySnapshots,
      // Keep the field for old terminals. New terminals request
      // includeGuests=false and receive an empty compatibility array.
      guests:     includeGuests ? Array.from(guestMap.values()) : [],
      folios,
      eventInvoices,
      eventSchedule,
      eventHalls,
      posOutlets: finalOutlets,
      posCategories: finalCategories,
      posProducts: finalProducts,
      stockItems: finalStockItems,
      recipes: finalRecipes,
      posFloorPlans: finalFloorPlans,
      posTables:  finalTables,
      posSessions: mergedPosSessions,
      posOrders: finalPosOrders,
      poolSnapshot: {
        businessDate: property.businessDate,
        currency: property.baseCurrency,
        bankingModel: String((property.settings as any)?.pos?.bankingModel || 'CENTRAL_CASHIER').toUpperCase(),
        facilities: poolFacilities,
        entries: poolEntries,
        safetyChecks: poolSafetyChecks,
        incidents: poolIncidents,
        resourceBookings: poolResourceBookings,
        capturedAt: watermark,
      },
      housekeepingTasks: finalHousekeepingTasks,
      maintenanceTickets: finalMaintenanceTickets,
      laundryItems: finalLaundryItems,
      laundryOrders: finalLaundryOrders,
      cityLedgerEntries,
      cityLedgerAllocations,
      onlineBookingNotifications,
      roomBlocks: await prisma.roomBlock.findMany({
        where: { propertyId, status: 'ACTIVE' },
        orderBy: { startDate: 'asc' },
        take: 200,
      }).catch(() => []),
      guestServiceRequests: await prisma.guestServiceRequest.findMany({
        where: { propertyId, isActive: true, status: { in: ['PENDING', 'ACKNOWLEDGED', 'IN_PROGRESS'] } },
        orderBy: [{ scheduledFor: 'asc' }, { requestedAt: 'desc' }],
        take: 200,
      }).catch(() => []),
      frontdeskShiftLogs: await prisma.frontdeskShiftLog.findMany({
        where: { propertyId },
        orderBy: [{ isPinned: 'desc' }, { createdAt: 'desc' }],
        take: 150,
      }).catch(() => []),
      lostAndFoundItems: await prisma.lostAndFoundItem.findMany({
        where: { propertyId },
        orderBy: [{ foundAt: 'desc' }],
        take: 250,
      }).catch(() => []),
      spaSnapshot: {
        propertyType: property.propertyType,
        propertyStatus: {
          propertyId: property.id,
          propertyName: property.name,
          isActive: property.isActive,
          suspended: !property.isActive,
          suspendedAt: !property.isActive ? (property.suspendedAt?.toISOString() ?? (property.settings as any)?.suspension?.suspendedAt ?? null) : null,
          suspensionReason: !property.isActive ? ((property.settings as any)?.suspension?.reason ?? 'This property has been suspended by LodgeCore HQ.') : null,
        },
        locations: spaLocations,
        categories: spaServiceCategories,
        services: spaServices,
        therapists: spaTherapists,
        rooms: spaRooms,
        resources: spaResources,
        serviceVariants: spaServiceVariants,
        serviceAddons: spaServiceAddons,
        resourceRequirements: spaServiceResourceRequirements,
        equipment: spaEquipment,
        appointments: spaAppointments,
        stockItems: spaStockItems,
        retailProducts: spaRetailProducts,
        batches: spaBatches,
        transactions: spaTransactions,
        alerts: spaAlerts,
        recentOrders: spaRecentOrders,
        membershipPlans: spaMembershipPlans,
        memberships: spaMemberships,
        packages: spaPackages,
        packagePurchases: spaPackagePurchases,
        creditLedger: spaCreditLedger,
        vouchers: spaVouchers,
        loyaltyProgram: spaLoyaltyProgram,
        loyaltyAccounts: spaLoyaltyAccounts,
        loyaltyTransactions: spaLoyaltyTransactions.map((t) => ({ ...t, nairaValue: Number(t.nairaValue) })),
        consultationRequests: spaConsultationTickets
          .filter((t) => {
            const meta = (t.metadata as Record<string, unknown> | null) ?? {};
            if (meta.source !== 'SPA_CONSULTATION_REQUEST') return false;
            if (meta.propertyId && String(meta.propertyId) !== propertyId) return false;
            return true;
          })
          .map((t) => {
            const meta = (t.metadata as Record<string, unknown> | null) ?? {};
            return {
              id: t.id,
              number: t.number,
              subject: t.subject,
              description: t.description,
              status: t.status,
              priority: t.priority,
              requesterEmail: t.requesterEmail,
              assignee: t.assignee,
              resolvedAt: t.resolvedAt ? t.resolvedAt.toISOString() : null,
              createdAt: t.createdAt.toISOString(),
              updatedAt: t.updatedAt.toISOString(),
              customerName: meta.customerName ? String(meta.customerName) : null,
              customerPhone: meta.customerPhone ? String(meta.customerPhone) : null,
              channel: meta.channel ? String(meta.channel) : 'VIDEO',
              channelLabel: meta.channelLabel ? String(meta.channelLabel) : null,
              topic: meta.topic ? String(meta.topic) : null,
              preferredSpecialistId: meta.preferredSpecialistId ? String(meta.preferredSpecialistId) : null,
              preferredSpecialistName: meta.preferredSpecialistName ? String(meta.preferredSpecialistName) : null,
              preferredDate: meta.preferredDate ? String(meta.preferredDate) : null,
              preferredTimeWindow: meta.preferredTimeWindow ? String(meta.preferredTimeWindow) : null,
              timeWindowLabel: meta.timeWindowLabel ? String(meta.timeWindowLabel) : null,
              spaLocationId: meta.spaLocationId ? String(meta.spaLocationId) : null,
              spaLocationName: meta.spaLocationName ? String(meta.spaLocationName) : null,
              staffNote: meta.staffNote ? String(meta.staffNote) : null,
              suggestedServiceId: meta.suggestedServiceId ? String(meta.suggestedServiceId) : null,
              suggestedServiceName: meta.suggestedServiceName ? String(meta.suggestedServiceName) : null,
              quotedPrice: Number(meta.quotedPrice ?? 0) || 0,
              quotedDurationMinutes: meta.quotedDurationMinutes != null ? Number(meta.quotedDurationMinutes) : null,
              currency: meta.currency ? String(meta.currency) : 'NGN',
              appointmentId: meta.appointmentId ? String(meta.appointmentId) : null,
            };
          }),
        expenses: (
          await prisma.expenseClaim
            .findMany({
              where: { propertyId },
              include: {
                staff: { select: { firstName: true, lastName: true, email: true } },
              },
              orderBy: [{ createdAt: 'desc' }],
              take: 150,
            })
            .catch(() => [])
        ).map((e) => ({
          id: e.id,
          claimNumber: e.claimNumber,
          category: e.category,
          amount: Number(e.amount),
          currency: e.currency,
          receiptUrl: e.receiptUrl,
          description: e.description,
          status: e.status,
          requestedPaymentMethod: e.requestedPaymentMethod,
          paymentMethod: e.paymentMethod,
          paymentReference: e.paymentReference,
          rejectionReason: e.rejectionReason,
          approvedAt: e.approvedAt?.toISOString() ?? null,
          paidAt: e.paidAt?.toISOString() ?? null,
          createdAt: e.createdAt.toISOString(),
          updatedAt: e.updatedAt.toISOString(),
          submittedBy: e.staff
            ? `${e.staff.firstName} ${e.staff.lastName}`.trim() || e.staff.email
            : 'Staff',
          submittedById: e.staffId,
          syncStatus: 'SYNCED',
        })),
        capturedAt: watermark,
      },
    });

  } catch (error: any) {
    console.error('[sync/pull] Error:', error);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}
