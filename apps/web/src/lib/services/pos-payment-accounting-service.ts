import { PosPayment, PosOrder, PosOrderItem, PosProduct, ProductCategory } from '@hotel-pms/db';
import { GLMappingService } from './gl-mapping-service';
import { GeneralLedgerService } from './general-ledger-service';

export class PosPaymentAccountingService {
  /**
   * Processes the double-entry accounting journal for a POS Payment.
   * This is explicitly extracted to guarantee offline sync and online POS flows
   * share the exact same byte-for-byte accounting construction logic.
   */
  static async processPaymentAccounting(
    tx: any,
    payment: PosPayment,
    order: PosOrder & {
      items: (PosOrderItem & { product: (PosProduct & { category: ProductCategory | null }) | null })[],
      property: { organizationId: string | null },
      outlet?: { type: string } | null
    },
    staffId: string | null
  ) {
    const amount = Number(payment.amount);
    
    // Authoritative totals from the transaction, NOT reverse-engineered from payment.
    const orderTotalRoomServiceFee = Number((order as any).roomServiceFee || 0);
    const orderTotalGross = Number(order.subtotal) + orderTotalRoomServiceFee;
    const orderTotalDiscount = Number(order.discount);
    const orderTotalTax = Number(order.taxAmount);
    const orderTotalServiceCharge = Number(order.serviceCharge);
    const isComplimentaryPayment = String(payment.method).toUpperCase() === 'COMPLIMENTARY';
    const isBreakfastRedemption = Boolean(payment.reference?.startsWith('BREAKFAST_ENTITLEMENT'));

    // Critical Safeguard: Complimentary Breakfast Allocation was already recognized
    // into GL 4250 by Night Audit once per entitled room-night.
    // The POS redemption ticket is a non-revenue settlement; it must NEVER credit
    // GL 4250 or general revenue a second time.
    if (isBreakfastRedemption) {
      return;
    }

    // POS complimentary events are represented by a complimentary record and
    // the order's discount field for backward compatibility. Split that value
    // before posting so a complimentary amount can never land in 4900.
    const complimentaryRecord = await tx.complimentaryRecord.findFirst({
      where: {
        posOrderId: order.id,
        status: { notIn: ['UNRESOLVED', 'REVERSED'] },
      },
      orderBy: { createdAt: 'desc' },
      select: { complAmount: true },
    });
    const orderTotalComplimentary = Math.min(
      Math.max(0, orderTotalDiscount),
      Math.max(0, Number(complimentaryRecord?.complAmount || 0)),
    );
    const orderTotalDiscountAllowance = Math.max(0, orderTotalDiscount - orderTotalComplimentary);
    
    // Net order total = Gross - Discount + Tax + ServiceCharge
    const netOrderTotal = Number(order.total);
    
    // Determine the ratio of THIS payment to the ENTIRE order for proportional recognition
    const paymentRatio = netOrderTotal > 0 ? (amount / netOrderTotal) : 1.0;

    const lines: Array<{
      accountId: string;
      debit: number;
      credit: number;
      description: string;
      sourceType: string;
      sourceId: string;
      departmentId?: string;
      outletId?: string;
    }> = [];

    try {
      // 1. Resolve Asset GL Account for payment
      const debitGlAccountId = await GLMappingService.getAssetAccountForMethod(order.propertyId, payment.method);
      
      lines.push({
        accountId: debitGlAccountId,
        debit: amount,
        credit: 0,
        description: `POS ${payment.method} Payment for Order ${order.id}`,
        sourceType: 'POS_PAYMENT',
        sourceId: payment.id,
      });

      // 2. Resolve & Post Discount Allowance if applicable (Contra-Revenue Debit)
      if (orderTotalDiscountAllowance > 0) {
        const discountGlAccountId = await GLMappingService.getDiscountAllowanceAccount(order.propertyId);
        const discountAllocated = Math.round(orderTotalDiscountAllowance * paymentRatio * 100) / 100;
        if (discountAllocated > 0) {
          lines.push({
            accountId: discountGlAccountId,
            debit: discountAllocated,
            credit: 0,
            description: `POS Discount Allowance for Order ${order.id}`,
            sourceType: 'POS_PAYMENT',
            sourceId: payment.id,
          });
        }
      }

      // A complimentary adjustment paired with a non-complimentary payment
      // reduces the amount ultimately collected and must be posted separately
      // from ordinary discounts. A COMPLIMENTARY payment already debits 4950
      // as its tender account, so do not debit the allowance twice.
      if (orderTotalComplimentary > 0 && !isComplimentaryPayment) {
        const complimentaryGlAccountId = await GLMappingService.getComplimentaryAllowanceAccount(order.propertyId);
        const complimentaryAllocated = Math.round(orderTotalComplimentary * paymentRatio * 100) / 100;
        if (complimentaryAllocated > 0) {
          lines.push({
            accountId: complimentaryGlAccountId,
            debit: complimentaryAllocated,
            credit: 0,
            description: `POS Complimentary Allowance for Order ${order.id}`,
            sourceType: 'POS_PAYMENT',
            sourceId: payment.id,
          });
        }
      }

      // 3. Resolve & Post Tax Liability if applicable (Credit)
      if (orderTotalTax > 0) {
        const taxGlAccountId = await GLMappingService.getTaxPayableAccount(order.propertyId);
        const taxAllocated = Math.round(orderTotalTax * paymentRatio * 100) / 100;
        if (taxAllocated > 0) {
          lines.push({
            accountId: taxGlAccountId,
            debit: 0,
            credit: taxAllocated,
            description: `POS Tax Liability for Order ${order.id}`,
            sourceType: 'POS_PAYMENT',
            sourceId: payment.id,
          });
        }
      }

      // 4. Resolve & Post Service Charge Liability if applicable (Credit)
      if (orderTotalServiceCharge > 0) {
        const scGlAccountId = await GLMappingService.getServiceChargePayableAccount(order.propertyId);
        const scAllocated = Math.round(orderTotalServiceCharge * paymentRatio * 100) / 100;
        if (scAllocated > 0) {
          lines.push({
            accountId: scGlAccountId,
            debit: 0,
            credit: scAllocated,
            description: `POS Service Charge for Order ${order.id}`,
            sourceType: 'POS_PAYMENT',
            sourceId: payment.id,
          });
        }
      }

      // 5. Calculate and Distribute Gross Revenue Credits based on fnbClass proportions
      const outlet = order.outlet ?? await tx.posOutlet.findUnique({
        where: { id: order.outletId },
        select: { type: true }
      });
      const isRecreationOutlet = outlet?.type === 'RECREATION';
      const isSpaOutlet = outlet?.type === 'SPA';
      const department = await tx.department.findFirst({
        where: {
          propertyId: order.propertyId,
          name: {
            in: isSpaOutlet
              ? ['Spa', 'Spa & Wellness', 'Wellness']
              : isRecreationOutlet
                ? ['Recreation', 'Pool']
                : ['F&B', 'Food & Beverage', 'Food and Beverage'],
          },
        },
        select: { id: true },
      });
      let orderTotalFromItems = 0;
      const classTotals = new Map<string, number>();

      for (const item of order.items) {
        const categoryName = item.product?.category?.name || '';
        const isPoolItem = isRecreationOutlet
          || item.product?.itemCode?.startsWith('REC-POOL')
          || categoryName.toLowerCase().includes('pool');
        const isSpaItem = isSpaOutlet || categoryName.toLowerCase().startsWith('spa');
        const isSpaRetail = isSpaItem && (
          Boolean((item.product as any)?.spaRetailProduct)
          || categoryName === 'Spa Retail'
          || Boolean(item.product?.itemCode?.startsWith('SPAR-'))
        );
        // POS categories historically defaulted to OTHER. For a normal F&B
        // outlet that is an unclassified food item, not Other Revenue. Keep
        // recreation/pool items on 4100 and Spa service/retail on 4150/4160.
        const rawFnbClass = item.product?.category?.fnbClass || 'OTHER';
        const fnbClass = isSpaItem
          ? (isSpaRetail ? 'SPA_RETAIL' : 'SPA_SERVICE')
          : isPoolItem
            ? 'POOL'
            : (rawFnbClass === 'OTHER' ? 'FOOD' : rawFnbClass);
        const itemTotal = Number(item.quantity) * Number(item.unitPrice);
        classTotals.set(fnbClass, (classTotals.get(fnbClass) || 0) + itemTotal);
        orderTotalFromItems += itemTotal;
      }

      // Fallback if no items but subtotal exists
      if (orderTotalFromItems === 0) {
        orderTotalFromItems = Number(order.subtotal) > 0 ? Number(order.subtotal) : amount;
        classTotals.set(isSpaOutlet ? 'SPA_SERVICE' : isRecreationOutlet ? 'POOL' : 'OTHER', orderTotalFromItems);
      }
      if (orderTotalRoomServiceFee > 0) {
        classTotals.set('ROOM_SERVICE_FEE', orderTotalRoomServiceFee);
        orderTotalFromItems += orderTotalRoomServiceFee;
      }

      let totalRevenueCredited = 0;
      // Revenue target is the GROSS revenue proportional to this payment
      const revenueTarget = Math.round(orderTotalGross * paymentRatio * 100) / 100;

      const fnbEntries = Array.from(classTotals.entries());
      for (let i = 0; i < fnbEntries.length; i++) {
        const [fnbClass, classTotal] = fnbEntries[i];
        const accountId = await GLMappingService.getPosRevenueAccount(order.propertyId, fnbClass);
        const proportion = classTotal / orderTotalFromItems;
        
        let classCreditAmount = Math.round(revenueTarget * proportion * 100) / 100;
        
        // Handle rounding on the last item
        if (i === fnbEntries.length - 1) {
          classCreditAmount = Number((revenueTarget - totalRevenueCredited).toFixed(2));
        }
        
        if (classCreditAmount > 0) {
          totalRevenueCredited += classCreditAmount;
          lines.push({
            accountId,
            debit: 0,
            credit: classCreditAmount,
            description: `POS Gross Revenue (${fnbClass}) for Order ${order.id}`,
            sourceType: 'POS_PAYMENT',
            sourceId: payment.id,
            departmentId: department?.id,
            outletId: order.outletId,
          });
        }
      }

      // Safeguard Balancing Adjustments
      let totalDebits = 0;
      let totalCredits = 0;
      for (const line of lines) {
        totalDebits += line.debit;
        totalCredits += line.credit;
      }

      const diff = Number((totalDebits - totalCredits).toFixed(2));
      if (diff !== 0) {
         // If rounding error happens, adjust it into the last revenue line
         const lastRevLine = lines.slice().reverse().find(l => l.credit > 0);
         if (lastRevLine) {
            lastRevLine.credit = Number((lastRevLine.credit + diff).toFixed(2));
         } else {
            throw new Error(`CRITICAL_ACCOUNTING_ERROR: Cannot balance journal for order ${order.id}`);
         }
      }

    } catch (e: any) {
      if (e.message?.includes('Missing') || e.message?.includes('mapping required') || e.message?.includes('is missing')) {
        throw new Error(`RETRYABLE_ACCOUNTING_CONFIG: Accounting Configuration Required: ${e.message}`);
      }
      throw e;
    }

    if (lines.length > 0) {
      const systemCtx = {
        userId: staffId || 'system',
        propertyIds: [order.propertyId],
        organizationId: order.property.organizationId || '',
        role: 'SYSTEM',
        permissions: [],
        outletIds: []
      } as any;

      await GeneralLedgerService.postJournal(
        systemCtx,
        {
          propertyId: order.propertyId,
          entryDate: payment.businessDate || new Date(),
          reference: payment.reference || payment.id,
          description: `POS Settlement - Order ${order.id}`,
          sourceModule: 'POS',
          lines
        },
        tx
      );
    }
  }
}
