import prisma from '@hotel-pms/db';
import { requireHQAdmin } from '@/lib/auth/hq';
import { SupportTicketControlCenter } from './SupportTicketControlCenter';
import type { HQAdminOption, HQOrganizationOption, HQSupportTicket } from './support-utils';

export default async function HQSupportPage() {
  const admin = await requireHQAdmin();

  const [tickets, adminUsers, organizations] = await Promise.all([
    prisma.supportTicket.findMany({
      orderBy: { createdAt: 'desc' },
      take: 500,
      include: { organization: { select: { id: true, name: true, slug: true } } },
    }),
    prisma.user.findMany({
      where: { isLodgeCoreAdmin: true },
      select: { id: true, email: true, firstName: true, lastName: true },
      orderBy: { email: 'asc' },
    }),
    prisma.organization.findMany({
      select: {
        id: true,
        name: true,
        slug: true,
        _count: { select: { properties: true } },
      },
      orderBy: { name: 'asc' },
      take: 250,
    }),
  ]);

  const initialTickets: HQSupportTicket[] = tickets.map((ticket) => ({
    id: ticket.id,
    number: ticket.number,
    subject: ticket.subject,
    description: ticket.description,
    status: ticket.status,
    priority: ticket.priority,
    requesterEmail: ticket.requesterEmail,
    assignee: ticket.assignee,
    organizationId: ticket.organizationId,
    organization: ticket.organization,
    slaDueAt: ticket.slaDueAt ? ticket.slaDueAt.toISOString() : null,
    resolvedAt: ticket.resolvedAt ? ticket.resolvedAt.toISOString() : null,
    createdAt: ticket.createdAt.toISOString(),
    updatedAt: ticket.updatedAt.toISOString(),
    metadata:
      ticket.metadata && typeof ticket.metadata === 'object' && !Array.isArray(ticket.metadata)
        ? (ticket.metadata as Record<string, unknown>)
        : null,
  }));

  const hqAdmins: HQAdminOption[] = adminUsers.map((user) => ({
    id: user.id,
    email: user.email,
    name:
      [user.firstName, user.lastName].filter(Boolean).join(' ').trim() ||
      user.email.split('@')[0],
  }));

  const orgOptions: HQOrganizationOption[] = organizations.map((org) => ({
    id: org.id,
    name: org.name,
    slug: org.slug,
    propertiesCount: org._count.properties,
  }));

  return (
    <SupportTicketControlCenter
      initialTickets={initialTickets}
      hqAdmins={hqAdmins}
      organizations={orgOptions}
      currentAdmin={{
        id: admin.id,
        email: admin.email || '',
        name: admin.name || admin.email || 'HQ Admin',
      }}
    />
  );
}
