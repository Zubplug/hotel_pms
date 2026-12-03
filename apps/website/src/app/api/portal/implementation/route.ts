import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { auth } from "@/auth";
import prisma, { Prisma } from "@hotel-pms/db";

const checklistStatuses = ["PENDING", "IN_PROGRESS", "COMPLETED", "BLOCKED"] as const;
const checklistItems = ["propertyProfile", "roomTypesAndRooms", "staffAndRoles", "outletsAndTerminals", "taxAndAccounting", "offlineDesktop", "goLiveReview"] as const;
type ChecklistStatus = typeof checklistStatuses[number];
type ChecklistEntry = { status: ChecklistStatus; note?: string; updatedAt?: string; updatedBy?: string };
type ReadinessCheck = { passed: boolean; automatic: boolean; evidence: string };
const updateSchema = z.object({
  projectId: z.string().uuid(),
  propertySetupId: z.string().uuid(),
  item: z.enum(checklistItems),
  status: z.enum(checklistStatuses),
  note: z.string().trim().max(500).optional(),
});

function organizationIdFromSession(session: unknown) {
  const user = (session as { user?: { organizationId?: string | null } } | null)?.user;
  return user?.organizationId ?? undefined;
}

function propertySetupStatus(checklist: Record<string, unknown>) {
  const statuses = Object.values(checklist).map((value) => typeof value === "string" ? value : (value as { status?: string })?.status).filter((value): value is string => typeof value === "string");
  if (statuses.length > 0 && statuses.every((status) => status === "COMPLETED")) return "COMPLETED";
  if (statuses.some((status) => status === "COMPLETED" || status === "IN_PROGRESS")) return "IN_PROGRESS";
  if (statuses.some((status) => status === "BLOCKED")) return "BLOCKED";
  return "PENDING";
}

function normalizeChecklist(value: unknown): Record<string, ChecklistEntry> {
  const source = value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
  return Object.fromEntries(checklistItems.map((item) => {
    const raw = source[item];
    if (typeof raw === "string" && checklistStatuses.includes(raw as ChecklistStatus)) return [item, { status: raw as ChecklistStatus }];
    if (raw && typeof raw === "object" && !Array.isArray(raw)) {
      const entry = raw as Record<string, unknown>;
      const status = checklistStatuses.includes(entry.status as ChecklistStatus) ? entry.status as ChecklistStatus : "PENDING";
      return [item, { status, ...(typeof entry.note === "string" && entry.note ? { note: entry.note } : {}), ...(typeof entry.updatedAt === "string" ? { updatedAt: entry.updatedAt } : {}), ...(typeof entry.updatedBy === "string" ? { updatedBy: entry.updatedBy } : {}) }];
    }
    return [item, { status: "PENDING" as const }];
  }));
}

async function readinessForProperty(propertyId: string, organizationId: string): Promise<Record<string, ReadinessCheck>> {
  const [property, roomTypes, rooms, staff, memberships, outlets] = await Promise.all([
    prisma.property.findFirst({ where: { id: propertyId, organizationId, isActive: true }, select: { name: true, address: true, city: true, state: true, country: true, phone: true, baseCurrency: true, settings: true } }),
    prisma.roomType.count({ where: { propertyId, isActive: true, deletedAt: null } }),
    prisma.room.count({ where: { propertyId, isActive: true } }),
    prisma.staff.count({ where: { organizationId, isActive: true, deletedAt: null } }),
    prisma.organizationMembership.count({ where: { organizationId, status: "ACTIVE" } }),
    prisma.posOutlet.findMany({ where: { propertyId, isActive: true }, select: { taxMode: true, serviceChargeRate: true, desktopTerminalEnabled: true, terminals: { where: { registrationState: "REGISTERED", licenseState: "VALID" }, select: { id: true } } } }),
  ]);
  const settings = property?.settings && typeof property.settings === "object" && !Array.isArray(property.settings) ? property.settings as Record<string, unknown> : {};
  const accounting = settings.accountingConfig && typeof settings.accountingConfig === "object" && !Array.isArray(settings.accountingConfig) ? settings.accountingConfig as Record<string, unknown> : {};
  const revenueAccounts = accounting.revenueAccounts && typeof accounting.revenueAccounts === "object" ? Object.keys(accounting.revenueAccounts as object).length : 0;
  const profileReady = Boolean(property && [property.name, property.address, property.city, property.state, property.country, property.phone, property.baseCurrency].every(Boolean));
  const terminalReady = outlets.some((outlet) => outlet.desktopTerminalEnabled && outlet.terminals.length > 0);
  return {
    propertyProfile: { passed: profileReady, automatic: true, evidence: profileReady ? "Property identity, contact and currency are configured." : "Complete the property identity, contact and currency fields." },
    roomTypesAndRooms: { passed: roomTypes > 0 && rooms > 0, automatic: true, evidence: `${roomTypes} active room type(s) and ${rooms} active room(s) found.` },
    staffAndRoles: { passed: staff > 0 || memberships > 0, automatic: true, evidence: `${staff} active staff record(s) and ${memberships} active organization member(s) found.` },
    outletsAndTerminals: { passed: outlets.length > 0 && outlets.every((outlet) => !outlet.desktopTerminalEnabled || outlet.terminals.length > 0), automatic: true, evidence: `${outlets.length} active outlet(s); every desktop-enabled outlet must have a valid registered terminal.` },
    taxAndAccounting: { passed: outlets.length > 0 && outlets.every((outlet) => Boolean(outlet.taxMode) && Number(outlet.serviceChargeRate) >= 0) && revenueAccounts > 0, automatic: true, evidence: `${outlets.length} outlet policy/policies and ${revenueAccounts} revenue mapping(s) found.` },
    offlineDesktop: { passed: false, automatic: false, evidence: terminalReady ? "A valid registered desktop terminal is available; the Windows offline acceptance test is still required." : "Register a valid desktop terminal before the offline acceptance test." },
    goLiveReview: { passed: false, automatic: false, evidence: "Requires implementation-team review and customer sign-off." },
  };
}

export async function GET() {
  const session = await auth();
  const organizationId = organizationIdFromSession(session);
  if (!organizationId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const projects = await prisma.implementationProject.findMany({
    where: { organizationId },
    orderBy: { createdAt: "desc" },
    include: {
      propertySetups: { include: { property: { select: { name: true } } } },
      dataMigrations: true,
      trainings: true,
    },
  });

  const projectPayload = await Promise.all(projects.map(async (project) => ({
      id: project.id,
      name: project.name,
      status: project.status,
      startDate: project.createdAt,
      targetGoLiveAt: project.targetGoLiveAt,
      propertySetups: await Promise.all(project.propertySetups.map(async (setup) => ({
        id: setup.id,
        propertyName: setup.property.name,
        status: setup.status,
        checklist: normalizeChecklist(setup.checklist),
        readiness: await readinessForProperty(setup.propertyId, organizationId),
      }))),
      dataMigrations: project.dataMigrations,
      trainings: project.trainings.map((training) => ({
        id: training.id,
        topic: training.topic,
        status: training.status,
        scheduledAt: training.scheduledAt,
      })),
    })));
  return NextResponse.json({ projects: projectPayload });
}

export async function PATCH(request: NextRequest) {
  const session = await auth();
  const organizationId = organizationIdFromSession(session);
  if (!organizationId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const parsed = updateSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid implementation checklist update" }, { status: 400 });

  const setup = await prisma.propertySetup.findFirst({
    where: {
      id: parsed.data.propertySetupId,
      projectId: parsed.data.projectId,
      project: { organizationId },
    },
    select: { id: true, projectId: true, propertyId: true, status: true, checklist: true },
  });
  if (!setup) return NextResponse.json({ error: "Implementation checklist not found" }, { status: 404 });

  const currentChecklist = normalizeChecklist(setup.checklist);
  const sessionUser = (session as { user?: { email?: string | null } } | null)?.user;
  const checklist = {
    ...currentChecklist,
    [parsed.data.item]: {
      ...currentChecklist[parsed.data.item],
      status: parsed.data.status,
      ...(parsed.data.note !== undefined ? { note: parsed.data.note || undefined } : {}),
      updatedAt: new Date().toISOString(),
      updatedBy: sessionUser?.email || "Customer",
    },
  };
  const status = propertySetupStatus(checklist);
  if (parsed.data.item === "goLiveReview" && parsed.data.status === "COMPLETED") return NextResponse.json({ error: "Go-live review must be completed by the LodgeCore implementation team" }, { status: 403 });
  if (parsed.data.status === "COMPLETED" && parsed.data.item !== "goLiveReview") {
    const readiness = await readinessForProperty(setup.propertyId, organizationId);
    if (!readiness[parsed.data.item]?.passed) return NextResponse.json({ error: "This step is not ready to complete", readiness }, { status: 409 });
  }

  const updated = await prisma.$transaction(async (tx) => {
    const propertySetup = await tx.propertySetup.update({ where: { id: setup.id }, data: { checklist: checklist as Prisma.InputJsonValue, status } });
    await tx.implementationProject.updateMany({
      where: { id: setup.projectId, organizationId, status: "DISCOVERY" },
      data: { status: "IN_PROGRESS" },
    });
    return propertySetup;
  });

  return NextResponse.json({ setup: { id: updated.id, status: updated.status, checklist: normalizeChecklist(updated.checklist) } });
}
