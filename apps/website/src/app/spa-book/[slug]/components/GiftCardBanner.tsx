'use client';

import React, { useState } from 'react';
import { useSpaLocale } from './SpaLocaleProvider';

const PRESET_AMOUNTS = [25000, 50000, 100000, 150000];

export function GiftCardBanner({ slug, spaName }: { slug: string; spaName: string }) {
  const { t } = useSpaLocale();
  const [open, setOpen] = useState(false);
  const [amount, setAmount] = useState(50000);
  const [recipientName, setRecipientName] = useState('');
  const [recipientEmail, setRecipientEmail] = useState('');
  const [senderName, setSenderName] = useState('');
  const [senderEmail, setSenderEmail] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [issuedCode, setIssuedCode] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/public/spa/${encodeURIComponent(slug)}/gift-cards`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          amount,
          recipientName,
          recipientEmail,
          senderName,
          senderEmail,
          message: message || null,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || 'Unable to create e-gift card');
      if (json.authorizationUrl) {
        window.location.href = String(json.authorizationUrl);
        return;
      }
      setIssuedCode(json.code || 'PENDING');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create e-gift card');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="spa-surface-soft rounded-2xl border border-[color:var(--champagne-line)] p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="spa-eyebrow text-[color:var(--champagne)]">{t('giftCardsEyebrow')}</p>
          <p className="mt-0.5 text-sm font-semibold text-[color:var(--ink)]">
            {t('giftCardsTitle')} — {spaName}
          </p>
          <p className="text-[11px] text-[color:var(--muted)]">{t('giftCardsDesc')}</p>
        </div>
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          className="spa-button spa-button-outline text-xs"
        >
          {open ? t('close') : t('sendGiftCard')}
        </button>
      </div>

      {open && (
        <form onSubmit={submit} className="mt-4 space-y-3 border-t border-[color:var(--line)] pt-3">
          {issuedCode ? (
            <div className="rounded-xl border border-emerald-400/40 bg-emerald-500/10 p-3 text-xs text-[color:var(--ink)]">
              <strong>{t('giftCardReserved')}</strong> {t('giftCardCodeLabel')}: <code>{issuedCode}</code> (₦{amount.toLocaleString()}). {t('giftCardConfirmSentTo')} <strong>{senderEmail}</strong>.
            </div>
          ) : (
            <>
              <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
                {PRESET_AMOUNTS.map((val) => (
                  <button
                    key={val}
                    type="button"
                    onClick={() => setAmount(val)}
                    className={`min-h-[40px] rounded-full px-3.5 py-2 text-xs font-semibold transition sm:min-h-[36px] sm:py-1.5 ${
                      amount === val
                        ? 'bg-[color:var(--ink)] text-[color:var(--surface)]'
                        : 'border border-[color:var(--line-strong)] bg-[color:var(--surface)] text-[color:var(--ink-2)]'
                    }`}
                  >
                    ₦{val.toLocaleString()}
                  </button>
                ))}
              </div>
              <div className="grid gap-2 sm:grid-cols-2">
                <input
                  required
                  type="text"
                  placeholder={t('recipientName')}
                  value={recipientName}
                  onChange={(e) => setRecipientName(e.target.value)}
                  className="spa-field text-xs"
                />
                <input
                  required
                  type="email"
                  placeholder={t('recipientEmail')}
                  value={recipientEmail}
                  onChange={(e) => setRecipientEmail(e.target.value)}
                  className="spa-field text-xs"
                />
                <input
                  required
                  type="text"
                  placeholder={t('yourName')}
                  value={senderName}
                  onChange={(e) => setSenderName(e.target.value)}
                  className="spa-field text-xs"
                />
                <input
                  required
                  type="email"
                  placeholder={t('yourEmail')}
                  value={senderEmail}
                  onChange={(e) => setSenderEmail(e.target.value)}
                  className="spa-field text-xs"
                />
              </div>
              <textarea
                rows={2}
                placeholder={t('giftNoteOptional')}
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                className="spa-field text-xs"
              />
              {error && <p className="text-[11px] font-medium text-rose-500">{error}</p>}
              <button
                type="submit"
                disabled={busy}
                className="spa-button spa-button-ink w-full text-xs"
              >
                {busy ? t('creatingGiftCard') : `${t('requestGiftCard')} (₦${amount.toLocaleString()})`}
              </button>
            </>
          )}
        </form>
      )}
    </div>
  );
}
