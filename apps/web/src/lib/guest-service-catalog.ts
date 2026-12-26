export type GuestServiceType =
  | 'WAKE_UP_CALL'
  | 'AIRPORT_TRANSFER'
  | 'EXTRA_BED'
  | 'ROOM_SERVICE'
  | 'LAUNDRY'
  | 'SPECIAL_REQUEST'
  | 'OTHER';

export type GuestServiceChargeUnit = 'PER_REQUEST' | 'PER_NIGHT' | 'PER_GUEST';

export interface GuestServiceCatalogItem {
  id: string;
  name: string;
  type: GuestServiceType;
  price: number;
  unit: GuestServiceChargeUnit;
  taxable: boolean;
  allowPriceOverride: boolean;
  active: boolean;
  description?: string;
}

export const GUEST_SERVICE_TYPE_OPTIONS: Array<{ value: GuestServiceType; label: string }> = [
  { value: 'WAKE_UP_CALL', label: 'Wake-Up Call' },
  { value: 'AIRPORT_TRANSFER', label: 'Airport Transfer' },
  { value: 'EXTRA_BED', label: 'Extra Bed' },
  { value: 'ROOM_SERVICE', label: 'Room Service' },
  { value: 'LAUNDRY', label: 'Laundry' },
  { value: 'SPECIAL_REQUEST', label: 'Special Request' },
  { value: 'OTHER', label: 'Other' },
];

export const GUEST_SERVICE_UNIT_OPTIONS: Array<{ value: GuestServiceChargeUnit; label: string }> = [
  { value: 'PER_REQUEST', label: 'Per request' },
  { value: 'PER_NIGHT', label: 'Per night' },
  { value: 'PER_GUEST', label: 'Per guest' },
];

export const DEFAULT_GUEST_SERVICE_CATALOG: GuestServiceCatalogItem[] = [
  {
    id: 'wake-up-call',
    name: 'Wake-Up Call',
    type: 'WAKE_UP_CALL',
    price: 0,
    unit: 'PER_REQUEST',
    taxable: false,
    allowPriceOverride: false,
    active: true,
    description: 'Scheduled courtesy wake-up call.',
  },
  {
    id: 'airport-pickup-sedan',
    name: 'Airport Pickup — Sedan',
    type: 'AIRPORT_TRANSFER',
    price: 25000,
    unit: 'PER_REQUEST',
    taxable: true,
    allowPriceOverride: false,
    active: true,
    description: 'One-way airport transfer (sedan).',
  },
  {
    id: 'extra-bed-rollaway',
    name: 'Extra Bed (Rollaway)',
    type: 'EXTRA_BED',
    price: 15000,
    unit: 'PER_NIGHT',
    taxable: true,
    allowPriceOverride: false,
    active: true,
    description: 'Rollaway extra bed with linen set.',
  },
  {
    id: 'baby-cot',
    name: 'Baby Cot',
    type: 'EXTRA_BED',
    price: 0,
    unit: 'PER_REQUEST',
    taxable: false,
    allowPriceOverride: false,
    active: true,
    description: 'Complimentary infant crib.',
  },
  {
    id: 'birthday-room-setup',
    name: 'Birthday / Celebration Room Setup',
    type: 'SPECIAL_REQUEST',
    price: 20000,
    unit: 'PER_REQUEST',
    taxable: true,
    allowPriceOverride: true,
    active: true,
    description: 'Standard room decor arrangement.',
  },
];

const VALID_TYPES = new Set<string>(GUEST_SERVICE_TYPE_OPTIONS.map((o) => o.value));
const VALID_UNITS = new Set<string>(GUEST_SERVICE_UNIT_OPTIONS.map((o) => o.value));

export function resolveGuestServiceCatalog(
  propertySettings: Record<string, any> | null | undefined,
): GuestServiceCatalogItem[] {
  const raw = propertySettings?.guestServiceCatalog;
  if (!Array.isArray(raw)) {
    return DEFAULT_GUEST_SERVICE_CATALOG.map((item) => ({ ...item }));
  }
  return raw
    .filter((entry): entry is Record<string, any> => Boolean(entry && typeof entry === 'object' && typeof entry.name === 'string' && entry.name.trim()))
    .map((entry, idx) => {
      const priceNum = Number(entry.price);
      const type = VALID_TYPES.has(String(entry.type)) ? (entry.type as GuestServiceType) : 'OTHER';
      const unit = VALID_UNITS.has(String(entry.unit)) ? (entry.unit as GuestServiceChargeUnit) : 'PER_REQUEST';
      return {
        id: typeof entry.id === 'string' && entry.id.trim() ? entry.id.trim() : `svc-${idx + 1}`,
        name: entry.name.trim().slice(0, 120),
        type,
        price: Number.isFinite(priceNum) && priceNum >= 0 ? Math.round(priceNum * 100) / 100 : 0,
        unit,
        taxable: typeof entry.taxable === 'boolean' ? entry.taxable : priceNum > 0,
        allowPriceOverride: typeof entry.allowPriceOverride === 'boolean' ? entry.allowPriceOverride : false,
        active: typeof entry.active === 'boolean' ? entry.active : true,
        description: typeof entry.description === 'string' ? entry.description.trim().slice(0, 240) : undefined,
      };
    });
}
