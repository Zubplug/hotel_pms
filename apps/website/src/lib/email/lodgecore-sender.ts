import { resolveBookingOrigin } from '@/lib/booking-engine/request-origin';

type OriginRequest = {
  headers: { get(name: string): string | null };
};

export function escapeEmailHtml(value: string): string {
  return value.replace(
    /[&<>'"]/g,
    (character) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' }[character] || character),
  );
}

/**
 * Resolve transactional email credentials for LodgeCore platform/portal emails,
 * preferring the dedicated LODGECORE_FROM_EMAIL sender over property booking defaults.
 */
export function resolveLodgeCoreEmailConfig(): { apiKey: string; from: string } {
  const apiKey = process.env.RESEND_API_KEY?.trim() || '';
  const from = process.env.LODGECORE_FROM_EMAIL?.trim() || process.env.RESEND_FROM_EMAIL?.trim() || '';
  if (!apiKey || !from) {
    throw new Error('Transactional email is not configured.');
  }
  return { apiKey, from };
}

/**
 * Resolve the canonical public origin for LodgeCore portal links in emails,
 * avoiding internal Docker hostnames such as container IDs.
 */
export function resolvePortalOrigin(request: OriginRequest): string {
  const configured =
    process.env.WEBSITE_URL?.trim() ||
    process.env.NEXT_PUBLIC_WEBSITE_URL?.trim() ||
    process.env.NEXT_PUBLIC_SITE_URL?.trim();
  if (configured) {
    return configured.replace(/\/$/, '');
  }
  return resolveBookingOrigin(request.headers, 'https://lodgecore.zubplug.com.ng');
}
