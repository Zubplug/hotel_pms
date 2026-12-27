'use client';

import { FormEvent, useCallback, useEffect, useState } from 'react';

interface Preset {
  id: string;
  label: string;
  type: string;
  slaMinutes: number;
  placeholder: string;
  defaultText: string;
  needsSchedule?: boolean;
}

const PRESETS: Preset[] = [
  { id: 'towels', label: 'Towels & Toiletries', type: 'SPECIAL_REQUEST', slaMinutes: 10, placeholder: 'e.g., 2 bath towels, soap, toothbrush kit', defaultText: 'Extra towels / toiletries please' },
  { id: 'pillows', label: 'Pillows / Blanket', type: 'EXTRA_BED', slaMinutes: 15, placeholder: 'e.g., 2 extra pillows or 1 blanket', defaultText: 'Extra pillows / blanket please' },
  { id: 'taxi', label: 'Taxi / Transfer', type: 'AIRPORT_TRANSFER', slaMinutes: 15, placeholder: 'e.g., Airport pickup or taxi at 9:00 AM', defaultText: 'Please arrange a taxi / transfer', needsSchedule: true },
  { id: 'wakeup', label: 'Wake-Up Call', type: 'WAKE_UP_CALL', slaMinutes: 10, placeholder: 'e.g., Call my room at 6:30 AM sharp', defaultText: 'Wake-up call requested', needsSchedule: true },
  { id: 'late_checkout', label: 'Late Check-Out', type: 'SPECIAL_REQUEST', slaMinutes: 30, placeholder: 'e.g., Requesting late check-out until 2:00 PM', defaultText: 'Requesting late check-out', needsSchedule: true },
  { id: 'laundry', label: 'Laundry Pickup', type: 'LAUNDRY', slaMinutes: 20, placeholder: 'e.g., 1 bag ready by the door', defaultText: 'Please pick up laundry from my room' },
  { id: 'maintenance', label: 'AC / Wi-Fi / Fix', type: 'OTHER', slaMinutes: 20, placeholder: 'e.g., AC is not cooling, Wi-Fi help', defaultText: 'Maintenance / room assistance needed' },
  { id: 'message', label: 'Message Desk', type: 'SPECIAL_REQUEST', slaMinutes: 15, placeholder: 'Type your message to Front Desk…', defaultText: '' },
];

interface Msg {
  id: string;
  sender: 'GUEST' | 'STAFF';
  senderName: string;
  text: string;
  createdAt: string;
}

interface Ticket {
  id: string;
  type: string;
  status: string;
  description: string | null;
  requestedAt: string;
  completedAt?: string | null;
  slaMinutes: number;
  categoryLabel?: string | null;
  messages: Msg[];
}

function statusLabel(status: string) {
  switch (String(status).toUpperCase()) {
    case 'PENDING': return 'New';
    case 'ACKNOWLEDGED': return 'Accepted';
    case 'IN_PROGRESS': return 'In Progress';
    case 'COMPLETED': return 'Done';
    case 'CANCELLED': return 'Cancelled';
    default: return status;
  }
}

function statusColor(status: string) {
  switch (String(status).toUpperCase()) {
    case 'COMPLETED': return '#176b4d';
    case 'ACKNOWLEDGED': return '#1d4ed8';
    case 'IN_PROGRESS': return '#4338ca';
    case 'CANCELLED': return '#64748b';
    default: return '#9a6700';
  }
}

export function GuestRequestsSection({
  confirmationNumber,
  guestEmail,
}: {
  confirmationNumber?: string;
  guestEmail?: string;
}) {
  const [token, setToken] = useState<string | null>(null);
  const [authError, setAuthError] = useState('');
  const [selected, setSelected] = useState<Preset>(PRESETS[0]);
  const [note, setNote] = useState('');
  const [scheduledFor, setScheduledFor] = useState('');
  const [sending, setSending] = useState(false);
  const [feedback, setFeedback] = useState<{ text: string; error?: boolean } | null>(null);
  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});
  const [replyingId, setReplyingId] = useState<string | null>(null);

  useEffect(() => {
    if (!confirmationNumber || !guestEmail) return;
    let cancelled = false;
    setAuthError('');
    fetch('/api/guest-requests/auth', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ bookingRef: confirmationNumber, email: guestEmail }),
    })
      .then((res) => res.json().then((data) => ({ ok: res.ok, data })))
      .then(({ ok, data }) => {
        if (cancelled) return;
        if (!ok || !data?.data?.token) {
          setAuthError(data?.error?.message || 'Guest messaging is currently unavailable for this booking.');
          return;
        }
        setToken(data.data.token);
      })
      .catch(() => {
        if (!cancelled) setAuthError('Could not connect to Front Desk messaging.');
      });
    return () => {
      cancelled = true;
    };
  }, [confirmationNumber, guestEmail]);

  const loadTickets = useCallback(async () => {
    if (!token) return;
    try {
      const res = await fetch('/api/guest-requests', {
        headers: { 'x-guest-portal-token': token },
      });
      if (!res.ok) return;
      const json = await res.json();
      setTickets(json?.data?.requests ?? []);
    } catch {}
  }, [token]);

  useEffect(() => {
    if (!token) return;
    void loadTickets();
    const timer = setInterval(loadTickets, 20_000);
    return () => clearInterval(timer);
  }, [token, loadTickets]);

  async function submitRequest(e: FormEvent) {
    e.preventDefault();
    if (!token) return;
    const text = note.trim() || selected.defaultText;
    if (!text) {
      setFeedback({ text: 'Please enter a short message for Front Desk.', error: true });
      return;
    }
    setSending(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/guest-requests', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-guest-portal-token': token,
        },
        body: JSON.stringify({
          presetId: selected.id,
          type: selected.type,
          description: text,
          scheduledFor: scheduledFor ? new Date(scheduledFor).toISOString() : null,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setFeedback({ text: json?.error?.message || 'Could not send request.', error: true });
        return;
      }
      setNote('');
      setScheduledFor('');
      setFeedback({ text: `Sent to Front Desk! Expected response within ${json?.data?.slaMinutes ?? selected.slaMinutes} mins.` });
      await loadTickets();
    } catch {
      setFeedback({ text: 'Network error — please try again.', error: true });
    } finally {
      setSending(false);
    }
  }

  async function sendReply(ticketId: string) {
    const text = (replyDrafts[ticketId] || '').trim();
    if (!token || !text) return;
    setReplyingId(ticketId);
    try {
      const res = await fetch(`/api/guest-requests/${ticketId}/reply`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-guest-portal-token': token,
        },
        body: JSON.stringify({ text }),
      });
      if (res.ok) {
        setReplyDrafts((prev) => ({ ...prev, [ticketId]: '' }));
        await loadTickets();
      }
    } finally {
      setReplyingId(null);
    }
  }

  return (
    <section
      style={{
        marginTop: 18,
        background: 'var(--color-white)',
        border: '1px solid var(--border)',
        borderRadius: 18,
        padding: 26,
      }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 12, flexWrap: 'wrap', marginBottom: 8 }}>
        <h3 style={{ margin: 0 }}>Message Front Desk &amp; Requests</h3>
        <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>Live ticket updates · no phone call needed</span>
      </div>
      <p style={{ color: 'var(--text-muted)', fontSize: 14, marginBottom: 18 }}>
        Ask for extra towels, pillows, airport taxi, wake-up call, or late check-out — our Front Desk responds directly here.
      </p>

      {authError ? (
        <p style={{ color: '#b42318', fontSize: 13 }}>{authError}</p>
      ) : !token ? (
        <p style={{ color: 'var(--text-muted)', fontSize: 13 }}>Connecting securely to Front Desk…</p>
      ) : (
        <div style={{ display: 'grid', gap: 22 }}>
          <form onSubmit={submitRequest} style={{ display: 'grid', gap: 14 }}>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(175px, 1fr))', gap: 8 }}>
              {PRESETS.map((p) => {
                const active = p.id === selected.id;
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => { setSelected(p); setFeedback(null); }}
                    style={{
                      textAlign: 'left',
                      padding: '10px 12px',
                      borderRadius: 12,
                      border: active ? '1.5px solid var(--color-green)' : '1px solid var(--border)',
                      background: active ? 'rgba(20, 61, 46, 0.08)' : 'var(--color-ivory-dark)',
                      color: 'inherit',
                      cursor: 'pointer',
                    }}
                  >
                    <strong style={{ display: 'block', fontSize: 13 }}>{p.label}</strong>
                    <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>~{p.slaMinutes}m target</span>
                  </button>
                );
              })}
            </div>

            {selected.needsSchedule && (
              <div className="field">
                <label className="field-label">Preferred date &amp; time (optional)</label>
                <input
                  type="datetime-local"
                  className="field-input"
                  value={scheduledFor}
                  onChange={(e) => setScheduledFor(e.target.value)}
                />
              </div>
            )}

            <div className="field">
              <label className="field-label">Details / Message</label>
              <textarea
                rows={2}
                className="field-input"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder={selected.placeholder}
              />
            </div>

            {feedback && (
              <p style={{ fontSize: 13, color: feedback.error ? '#b42318' : '#176b4d', margin: 0 }}>
                {feedback.text}
              </p>
            )}

            <div>
              <button className="btn btn-secondary" type="submit" disabled={sending}>
                {sending ? 'Sending…' : `Send ${selected.label} Request`}
              </button>
            </div>
          </form>

          <div>
            <h4 style={{ fontSize: 14, marginBottom: 10 }}>Your Requests ({tickets.length})</h4>
            {tickets.length === 0 ? (
              <p style={{ fontSize: 13, color: 'var(--text-muted)' }}>
                No requests yet. Anything you send will appear and update live here.
              </p>
            ) : (
              <div style={{ display: 'grid', gap: 12 }}>
                {tickets.map((t) => {
                  const isClosed = t.status === 'COMPLETED' || t.status === 'CANCELLED';
                  const badgeColor = statusColor(t.status);
                  return (
                    <div key={t.id} style={{ border: '1px solid var(--border)', borderRadius: 12, padding: 14, background: '#fafaf8' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'start', gap: 12 }}>
                        <div>
                          <strong style={{ fontSize: 14 }}>{t.categoryLabel || t.type.replaceAll('_', ' ')}</strong>
                          <p style={{ fontSize: 13, color: 'var(--text-muted)', margin: '4px 0 0' }}>{t.description}</p>
                        </div>
                        <span style={{ borderRadius: 999, padding: '4px 10px', fontSize: 11, fontWeight: 700, background: `${badgeColor}18`, color: badgeColor }}>
                          {statusLabel(t.status)}
                        </span>
                      </div>

                      {t.messages?.length > 0 && (
                        <div style={{ marginTop: 10, display: 'grid', gap: 6 }}>
                          {t.messages.map((m) => (
                            <div
                              key={m.id}
                              style={{
                                alignSelf: m.sender === 'GUEST' ? 'end' : 'start',
                                maxWidth: '88%',
                                padding: '6px 10px',
                                borderRadius: 10,
                                fontSize: 12,
                                background: m.sender === 'GUEST' ? 'rgba(20, 61, 46, 0.08)' : '#fff',
                                border: '1px solid var(--border)',
                              }}
                            >
                              <strong style={{ display: 'block', fontSize: 10, opacity: 0.7 }}>{m.senderName}</strong>
                              {m.text}
                            </div>
                          ))}
                        </div>
                      )}

                      {!isClosed && (
                        <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
                          <input
                            className="field-input"
                            style={{ flex: 1, padding: '8px 10px', fontSize: 12 }}
                            value={replyDrafts[t.id] || ''}
                            onChange={(e) => setReplyDrafts((prev) => ({ ...prev, [t.id]: e.target.value }))}
                            placeholder="Add a follow-up note…"
                          />
                          <button
                            type="button"
                            className="btn btn-outline-dark"
                            disabled={replyingId === t.id || !(replyDrafts[t.id] || '').trim()}
                            onClick={() => void sendReply(t.id)}
                          >
                            {replyingId === t.id ? 'Sending…' : 'Send'}
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
