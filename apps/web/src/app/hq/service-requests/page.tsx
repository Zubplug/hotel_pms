import prisma from '@hotel-pms/db';
import { requireHQAdmin } from '@/lib/auth/hq';
import { reviewCommercialServiceRequest, completeCommercialServiceRequest } from './actions';

function money(amount: number, currency: string) {
  return (amount / 100).toLocaleString('en-NG', { style: 'currency', currency });
}

export default async function HQServiceRequestsPage() {
  await requireHQAdmin();
  const requests = await prisma.commercialServiceRequest.findMany({
    orderBy: { createdAt: 'desc' },
    take: 200,
    include: {
      organization: { select: { name: true } },
      property: { select: { name: true } },
      product: { select: { name: true, code: true } },
      price: { select: { amount: true, currency: true, interval: true } },
    },
  });

  return <main style={{ maxWidth: 1200, margin: '0 auto', padding: 32 }}>
    <div style={{ marginBottom: 24 }}>
      <div style={{ fontSize: 11, letterSpacing: '.12em', textTransform: 'uppercase', color: 'var(--accent)' }}>Commercial operations</div>
      <h1 style={{ margin: '8px 0' }}>Professional service requests</h1>
      <p style={{ color: 'var(--text-muted)' }}>Review customer requests before issuing payment links. No service is charged automatically.</p>
    </div>
    <div style={{ display: 'grid', gap: 12 }}>
      {requests.map((request) => <section key={request.id} style={{ border: '1px solid var(--border)', borderRadius: 12, padding: 18, background: 'rgba(255,255,255,.02)' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 20, flexWrap: 'wrap' }}>
          <div><strong>{request.product.name}</strong><div style={{ color: 'var(--text-muted)', fontSize: 13, marginTop: 5 }}>{request.organization.name}{request.property ? ` · ${request.property.name}` : ''} · Qty {request.quantity}</div><div style={{ color: 'var(--text-muted)', fontSize: 12, marginTop: 4 }}>{request.requestedByEmail || 'No requester email'} · {request.createdAt.toLocaleString()}</div></div>
          <div style={{ textAlign: 'right' }}><div style={{ fontWeight: 700 }}>{money(request.approvedAmount ?? request.price.amount * request.quantity, request.currency)}</div><div style={{ fontSize: 11, letterSpacing: '.08em', color: request.status === 'REQUESTED' ? '#f5c542' : 'var(--accent)' }}>{request.status}</div></div>
        </div>
        {request.customerNotes && <p style={{ color: 'var(--text-secondary)', fontSize: 13, margin: '14px 0' }}>{request.customerNotes}</p>}
        {request.status === 'REQUESTED' && <form action={reviewCommercialServiceRequest} style={{ display: 'flex', gap: 8, alignItems: 'center', marginTop: 14, flexWrap: 'wrap' }}>
          <input type="hidden" name="requestId" value={request.id} />
          <input name="approvedAmountNgn" type="number" min="0.01" step="0.01" defaultValue={((request.price.amount * request.quantity) / 100).toFixed(2)} aria-label="Approved amount in NGN" placeholder="Approved amount (₦)" style={{ width: 170 }} />
          <input name="reviewNotes" placeholder="Review note (optional)" style={{ flex: 1, minWidth: 180 }} />
          <button className="btn btn-primary btn-sm" name="decision" value="APPROVED">Approve and enable payment</button>
          <button className="btn btn-outline btn-sm" name="decision" value="REJECTED">Reject</button>
        </form>}
        {['PAID', 'IN_PROGRESS'].includes(request.status) && <form action={completeCommercialServiceRequest} style={{ marginTop: 14 }}><input type="hidden" name="requestId" value={request.id} /><button className="btn btn-primary btn-sm">Mark completed</button></form>}
      </section>)}
      {!requests.length && <div style={{ color: 'var(--text-muted)' }}>No service requests have been submitted.</div>}
    </div>
  </main>;
}
