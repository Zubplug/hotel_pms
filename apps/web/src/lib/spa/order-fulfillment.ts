export type SpaFulfillmentMode = 'PICKUP' | 'DELIVERY';

export type SpaFulfillmentStatus =
  | 'PENDING'
  | 'PREPARING'
  | 'READY_FOR_PICKUP'
  | 'DISPATCHED'
  | 'PICKED_UP'
  | 'DELIVERED';

export interface ParsedOrderFulfillment {
  isOnlineOrder: boolean;
  mode: SpaFulfillmentMode | null;
  status: SpaFulfillmentStatus;
  deliveryAddress: string | null;
  deliveryFee: number | null;
  zone: string | null;
}

const FULFILLMENT_TAG_REGEX = /\[FULFILLMENT:([A-Z_]+)\]/i;

export function parseOrderFulfillment(
  notes: string | null | undefined,
  explicitStatus?: string | null,
): ParsedOrderFulfillment {
  const raw = (notes || '').trim();
  const upper = raw.toUpperCase();

  const hasDeliveryAddress = /delivery address:/i.test(raw);
  const hasDeliveryFee = /delivery fee:/i.test(raw);
  const hasFulfillmentTag = FULFILLMENT_TAG_REGEX.test(raw);
  const mentionsPickup = /pickup|pick up|pick-up/i.test(raw);
  const mentionsDelivery = /delivery/i.test(raw) || hasDeliveryAddress;
  const mentionsOnline = /online|storefront|pay_online|pay_at_spa/i.test(raw);

  const mode: SpaFulfillmentMode | null = hasDeliveryAddress || (mentionsDelivery && !mentionsPickup)
    ? 'DELIVERY'
    : mentionsPickup || mentionsOnline || hasFulfillmentTag
      ? 'PICKUP'
      : null;

  const isOnlineOrder = Boolean(mentionsOnline || hasDeliveryAddress || hasDeliveryFee || hasFulfillmentTag || mode !== null);

  let status: SpaFulfillmentStatus = 'PENDING';
  const rawStatus = (explicitStatus || '').trim().toUpperCase();
  const tagMatch = raw.match(FULFILLMENT_TAG_REGEX);
  const candidate = rawStatus || (tagMatch ? tagMatch[1].toUpperCase() : '');
  if (
    candidate === 'PENDING' ||
    candidate === 'PREPARING' ||
    candidate === 'READY_FOR_PICKUP' ||
    candidate === 'DISPATCHED' ||
    candidate === 'PICKED_UP' ||
    candidate === 'DELIVERED'
  ) {
    status = candidate;
  } else if (upper.includes('DELIVERED')) {
    status = 'DELIVERED';
  } else if (upper.includes('PICKED UP') || upper.includes('PICKED_UP')) {
    status = 'PICKED_UP';
  } else if (upper.includes('DISPATCHED')) {
    status = 'DISPATCHED';
  }

  const addrMatch = raw.match(/Delivery Address:\s*([^\n|]+)/i);
  const feeMatch = raw.match(/Delivery Fee:\s*([\d.,]+)/i);
  const zoneMatch = raw.match(/Zone:\s*([^\n|]+)/i);

  return {
    isOnlineOrder,
    mode,
    status,
    deliveryAddress: addrMatch ? addrMatch[1].trim() : null,
    deliveryFee: feeMatch ? Number(feeMatch[1].replace(/,/g, '')) : null,
    zone: zoneMatch ? zoneMatch[1].trim() : null,
  };
}

export function encodeFulfillmentStatus(
  notes: string | null | undefined,
  status: SpaFulfillmentStatus,
  extraNote?: string | null,
): string {
  const clean = (notes || '').replace(FULFILLMENT_TAG_REGEX, '').trim();
  const tag = `[FULFILLMENT:${status}]`;
  const parts = [tag, clean];
  if (extraNote && extraNote.trim()) {
    parts.push(extraNote.trim());
  }
  return parts.filter(Boolean).join('\n');
}

export function getFulfillmentBadgeMeta(status: SpaFulfillmentStatus): {
  label: string;
  badgeClass: string;
} {
  switch (status) {
    case 'PREPARING':
      return { label: 'Preparing', badgeClass: 'border-sky-400/35 bg-sky-500/15 text-sky-200' };
    case 'READY_FOR_PICKUP':
      return { label: 'Ready for Pickup', badgeClass: 'border-teal-400/40 bg-teal-500/15 text-teal-200' };
    case 'DISPATCHED':
      return { label: 'Dispatched', badgeClass: 'border-indigo-400/40 bg-indigo-500/15 text-indigo-200' };
    case 'PICKED_UP':
      return { label: 'Picked Up', badgeClass: 'border-emerald-400/40 bg-emerald-500/15 text-emerald-200' };
    case 'DELIVERED':
      return { label: 'Delivered', badgeClass: 'border-emerald-400/40 bg-emerald-500/15 text-emerald-200' };
    default:
      return { label: 'Pending Fulfillment', badgeClass: 'border-amber-400/35 bg-amber-500/15 text-amber-200' };
  }
}

export function getNextFulfillmentActions(
  mode: SpaFulfillmentMode | null,
  status: SpaFulfillmentStatus,
): Array<{ status: SpaFulfillmentStatus; label: string; style: 'primary' | 'secondary' }> {
  if (mode === 'DELIVERY') {
    if (status === 'PENDING') {
      return [
        { status: 'PREPARING', label: 'Prepare', style: 'secondary' },
        { status: 'DISPATCHED', label: 'Dispatch for Delivery', style: 'primary' },
      ];
    }
    if (status === 'PREPARING') {
      return [{ status: 'DISPATCHED', label: 'Dispatch for Delivery', style: 'primary' }];
    }
    if (status === 'DISPATCHED') {
      return [{ status: 'DELIVERED', label: 'Mark Delivered', style: 'primary' }];
    }
    return [];
  }

  if (mode === 'PICKUP') {
    if (status === 'PENDING') {
      return [
        { status: 'PREPARING', label: 'Prepare', style: 'secondary' },
        { status: 'READY_FOR_PICKUP', label: 'Ready for Pickup', style: 'primary' },
      ];
    }
    if (status === 'PREPARING') {
      return [{ status: 'READY_FOR_PICKUP', label: 'Ready for Pickup', style: 'primary' }];
    }
    if (status === 'READY_FOR_PICKUP') {
      return [{ status: 'PICKED_UP', label: 'Mark Picked Up', style: 'primary' }];
    }
    return [];
  }

  return [];
}
