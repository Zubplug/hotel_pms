import prisma from '@hotel-pms/db';
import { requireHQAdmin } from '@/lib/auth/hq';
import { SupportTicketControlCenter } from './SupportTicketControlCenter';

export default async function HQSupportPage() {
  await requireHQAdmin();
  const tickets = await prisma.supportTicket.findMany({
    orderBy: { createdAt: 'desc' },
    take: 500,
    include: { organization: { select: { id: true, name: true, slug: true } } },
  });
  return <SupportTicketControlCenter initialTickets={tickets.map((ticket) => ({ ...ticket, createdAt: ticket.createdAt.toISOString(), metadata: ticket.metadata && typeof ticket.metadata === 'object' && !Array.isArray(ticket.metadata) ? ticket.metadata as Record<string, unknown> : null }))} />;
}
