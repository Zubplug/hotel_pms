// LodgeCore Standalone API — server-side client
//
// SECURITY:
// - LC_PUBLISHABLE_KEY is intentionally NOT prefixed with NEXT_PUBLIC_
//   so Next.js never bundles it into client JavaScript.
// - All functions in this file must only be called from:
//   - Server Components (pages without 'use client')
//   - Route Handlers (app/api routes)
// - They must NEVER be imported from 'use client' components.

import type {
  RoomsResponse,
  PromotionResponse,
  AvailabilityResponse,
  AvailabilityQuery,
  HoldRequest,
  HoldResponse,
  ReservationRequest,
  ReservationResponse,
  CancelRequest,
  CancelResponse,
  PaymentIntentRequest,
  PaymentIntentResponse,
  ConfirmationResponse,
} from './types';

const LC_API = process.env.LC_API_URL ?? 'https://pms.zubplug.com.ng/api/v1/public';

function getPublishableKey(): string {
  const key = process.env.LC_PUBLISHABLE_KEY;
  if (!key || key === 'pk_live_REPLACE_ME') {
    throw new Error(
      '[LodgeCore] LC_PUBLISHABLE_KEY is not configured. ' +
      'Set it in .env.local — see .env.local.example for instructions.'
    );
  }
  return key;
}

async function lcFetch<T>(
  path: string,
  options: RequestInit & { idempotencyKey?: string } = {}
): Promise<T> {
  const { idempotencyKey, ...fetchOptions } = options;

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'X-Publishable-Key': getPublishableKey(),
    ...(idempotencyKey ? { 'X-Idempotency-Key': idempotencyKey } : {}),
    ...(fetchOptions.headers as Record<string, string> ?? {}),
  };

  const response = await fetch(`${LC_API}${path}`, {
    ...fetchOptions,
    headers,
  });

  const data = await response.json();

  if (!response.ok) {
    const envelope = data as { error?: unknown; message?: string; details?: unknown };
    const errorObject = envelope.error && typeof envelope.error === 'object' ? envelope.error as { code?: string; message?: string; details?: unknown } : null;
    throw new LodgeCoreApiError(
      errorObject?.message ?? envelope.message ?? (typeof envelope.error === 'string' ? envelope.error : 'API request failed'),
      response.status,
      errorObject?.code ?? (typeof envelope.error === 'string' ? envelope.error : 'UNKNOWN'),
      errorObject?.details ?? envelope.details
    );
  }

  // The public API returns { success: true, data: ... }. Keep the rest of
  // the standalone site typed against the endpoint payload itself.
  if (data && typeof data === 'object' && 'success' in data && (data as { success?: boolean }).success === true && 'data' in data) {
    return (data as { data: T }).data;
  }
  return data as T;
}

/** Typed API error — inspect .statusCode and .errorCode in route handlers */
export class LodgeCoreApiError extends Error {
  constructor(
    message: string,
    public readonly statusCode: number,
    public readonly errorCode: string,
    public readonly details?: unknown
  ) {
    super(message);
    this.name = 'LodgeCoreApiError';
  }
}

// ── Public read functions (safe to call server-side during SSR / ISR) ─────────

/**
 * Fetch all active room types for the property.
 * Response is cached for 1 hour at the CDN level (Cache-Control: s-maxage=3600).
 * Use next.revalidate in server components for additional ISR control.
 */
export async function getRoomTypes(): Promise<RoomsResponse> {
  return lcFetch<RoomsResponse>('/rooms', {
    next: { revalidate: 3600 },
  });
}

/** Fetch the currently active public booking promotion, if one exists. */
export async function getActivePromotion(): Promise<PromotionResponse> {
  return lcFetch<PromotionResponse>('/promotion', {
    next: { revalidate: 60 },
  });
}

/**
 * Check availability and pricing for given dates and occupancy.
 * Response is cached for 30s (availability changes frequently).
 * Always fetch fresh in booking-critical paths — do not read stale availability.
 */
export async function getAvailability(query: AvailabilityQuery): Promise<AvailabilityResponse> {
  const params = new URLSearchParams();
  params.set('checkIn', query.checkIn);
  params.set('checkOut', query.checkOut);
  if (query.ratePlanId) params.set('ratePlanId', query.ratePlanId);
  if (query.adults != null) params.set('adults', String(query.adults));
  if (query.children != null) params.set('children', String(query.children));

  return lcFetch<AvailabilityResponse>(`/availability?${params.toString()}`, {
    next: { revalidate: 30 },
  });
}

// ── Mutating functions (only call from Route Handlers, never from GET handlers) ─

/**
 * Place an inventory hold.
 * Returns the opaque holdToken and server-assigned expiry — always use the
 * returned expiresAt rather than computing an expiry client-side.
 */
export async function createHold(body: HoldRequest): Promise<HoldResponse> {
  return lcFetch<HoldResponse>('/hold', {
    method: 'POST',
    body: JSON.stringify(body),
    cache: 'no-store',
  });
}

/**
 * Convert a hold into a reservation.
 * idempotencyKey must be unique per booking attempt and stable across retries.
 * Use crypto.randomUUID() generated on the client and sent with the form submission.
 */
export async function createReservation(
  body: ReservationRequest,
  idempotencyKey: string
): Promise<ReservationResponse> {
  return lcFetch<ReservationResponse>('/reservations', {
    method: 'POST',
    body: JSON.stringify(body),
    idempotencyKey,
    cache: 'no-store',
  });
}

/**
 * Cancel a reservation via the guest cancel token.
 * Returns penalty and refund details.
 */
export async function cancelReservation(
  body: CancelRequest,
  idempotencyKey: string
): Promise<CancelResponse> {
  return lcFetch<CancelResponse>('/cancel', {
    method: 'POST',
    body: JSON.stringify(body),
    idempotencyKey,
    cache: 'no-store',
  });
}

export async function previewCancellation(body: CancelRequest): Promise<CancelResponse> {
  return lcFetch<CancelResponse>('/cancel', {
    method: 'POST',
    body: JSON.stringify({ ...body, preview: true }),
    cache: 'no-store',
  });
}

/** Start payment for a pending reservation. */
export async function createPaymentIntent(
  body: PaymentIntentRequest,
  idempotencyKey: string
): Promise<PaymentIntentResponse> {
  return lcFetch<PaymentIntentResponse>('/payment/intent', {
    method: 'POST',
    body: JSON.stringify(body),
    idempotencyKey,
    cache: 'no-store',
  });
}

/** Read the current reservation/payment status after gateway redirect. */
export async function getConfirmation(token: string): Promise<ConfirmationResponse> {
  return lcFetch<ConfirmationResponse>(`/confirmation?token=${encodeURIComponent(token)}`, {
    cache: 'no-store',
  });
}

export async function getManagedReservation(params: URLSearchParams): Promise<unknown> {
  const query = new URLSearchParams();
  for (const key of ['token', 'confirmationNumber', 'email']) {
    const value = params.get(key);
    if (value) query.set(key, value);
  }
  return lcFetch<unknown>(`/manage?${query.toString()}`, { cache: 'no-store' });
}

export async function getRefundStatus(query: string): Promise<unknown> {
  const params = new URLSearchParams({ query: query.trim() });
  return lcFetch<unknown>(`/refund-status?${params.toString()}`, { cache: 'no-store' });
}

export async function createStayExtension(input: { confirmationNumber: string; guestEmail: string; newCheckOut: string; returnUrl: string }, idempotencyKey: string): Promise<{ authorizationUrl: string; amount: number; currency: string; newCheckOut: string; additionalNights: number }> {
  return lcFetch<{ authorizationUrl: string; amount: number; currency: string; newCheckOut: string; additionalNights: number }>('/extend', { method: 'POST', body: JSON.stringify({ ...input, idempotencyKey }), idempotencyKey, cache: 'no-store' });
}
