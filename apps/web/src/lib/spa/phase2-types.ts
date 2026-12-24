import { recommendIntelligentSlots, type OperatingHoursMap, type RankedSlotSuggestion } from './scheduler-engine';
import type { SpaDepartment, SpaResourceKind, SpaRoomType, SpaServiceType } from '@hotel-pms/types';

export type { SpaDepartment, SpaResourceKind, SpaRoomType, SpaServiceType } from '@hotel-pms/types';
export {
  SPA_DEPARTMENTS,
  SPA_DEPARTMENT_LABELS,
  SPA_RESOURCE_KINDS,
  SPA_RESOURCE_KIND_LABELS,
  SPA_ROOM_TYPES,
  SPA_ROOM_TYPE_LABELS,
  SPA_SERVICE_TYPES,
  SPA_SERVICE_TYPE_LABELS,
  resolveSpaDepartment,
  selectSpaResourceRequirements,
  selectSpaStepsForSelection,
  buildSpaStepTimeline,
  selectSpaFormFieldsForVariant,
  selectSpaConsentTemplatesForVariant,
  validateSpaIntakeAndConsents,
  checkSpaPatchTestWarning,
} from '@hotel-pms/types';

export type SpaFormFieldLite = {
  id: string;
  variantId?: string | null;
  fieldKey: string;
  label: string;
  fieldType: string;
  options?: unknown;
  required: boolean;
  isSafety: boolean;
  sortOrder: number;
  isActive?: boolean;
};

export type SpaConsentTemplateLite = {
  id: string;
  variantId?: string | null;
  title: string;
  body: string;
  version: string;
  requiresSignature: boolean;
  isActive?: boolean;
};

export type SpaAppointmentIntakeLite = {
  id: string;
  appointmentItemId?: string | null;
  fieldKey: string;
  labelSnapshot: string;
  value?: string | null;
  capturedAt?: string;
};

export type SpaAppointmentConsentLite = {
  id: string;
  appointmentItemId?: string | null;
  templateId?: string | null;
  titleSnapshot: string;
  bodySnapshot: string;
  version: string;
  signedName?: string | null;
  signedAt?: string | null;
};

export type SpaDeliveryMode = 'IN_SPA' | 'HOTEL_ROOM' | 'HOME_SERVICE' | 'OFFICE_SERVICE';

export const SPA_DELIVERY_MODE_LABELS: Record<SpaDeliveryMode, string> = {
  IN_SPA: 'In-Spa Sanctuary',
  HOTEL_ROOM: 'Hotel Room / In-Suite',
  HOME_SERVICE: 'Home Service',
  OFFICE_SERVICE: 'Office / Corporate On-Site',
};

export type DeliveryFeeConfigMap = Partial<Record<SpaDeliveryMode, number>>;

export function resolveDeliverySurcharge(params: {
  deliveryMode?: string | null;
  serviceSurcharges?: DeliveryFeeConfigMap | null;
  locationFeeConfig?: DeliveryFeeConfigMap | null;
}): number {
  const mode = (params.deliveryMode || 'IN_SPA').toUpperCase() as SpaDeliveryMode;
  if (mode === 'IN_SPA') return 0;
  const serviceFee = params.serviceSurcharges?.[mode];
  if (serviceFee !== undefined && serviceFee !== null && Number.isFinite(Number(serviceFee))) {
    return Math.max(0, Number(serviceFee));
  }
  const locFee = params.locationFeeConfig?.[mode];
  if (locFee !== undefined && locFee !== null && Number.isFinite(Number(locFee))) {
    return Math.max(0, Number(locFee));
  }
  return 0;
}

export type SpaLocationLite = {
  id: string;
  name: string;
  code: string;
  timezone?: string;
  defaultTurnaroundMinutes?: number;
  allowOnlineBooking?: boolean;
  operatingHours?: OperatingHoursMap | null;
  deliveryFeeConfig?: DeliveryFeeConfigMap | null;
};

export type SpaServiceVariantLite = {
  id: string;
  name: string;
  code: string;
  description?: string | null;
  durationMinutes: number;
  bufferMinutes: number;
  price: string | number;
  taxRate?: string | number | null;
  attributes?: Record<string, unknown> | null;
  isDefault?: boolean;
  isActive?: boolean;
  sortOrder?: number;
  patchTestRequiredHours?: number | null;
};

export type SpaServiceAddonLite = {
  id: string;
  name: string;
  code: string;
  description?: string | null;
  price: string | number;
  durationMinutes: number;
  bufferMinutes?: number;
  attributes?: Record<string, unknown> | null;
  isActive?: boolean;
  sortOrder?: number;
};

export type SpaServiceAddonLinkLite = {
  id: string;
  addonId: string;
  variantId?: string | null;
  isDefault?: boolean;
  sortOrder?: number;
  addon: SpaServiceAddonLite;
};

export type SpaServiceStepLite = {
  id?: string;
  sequence?: number;
  name: string;
  durationMinutes: number;
  requiresTherapist?: boolean;
  holdsTherapist?: boolean;
  holdsResource?: boolean;
  resourceKind?: string | null;
  isActive?: boolean;
  variantId?: string | null;
};

export type SpaAppointmentItemStepLite = {
  id: string;
  sequence: number;
  nameSnapshot: string;
  durationMinutes: number;
  scheduledStart: string;
  scheduledEnd: string;
  status: string;
  therapistId?: string | null;
  resourceId?: string | null;
};

export type SpaResourceLite = {
  id: string;
  name: string;
  code: string;
  kind: SpaResourceKind | string;
  capacity?: number;
  status: 'AVAILABLE' | 'OCCUPIED' | 'CLEANING' | 'MAINTENANCE' | string;
  turnaroundMinutes?: number;
  legacyRoomId?: string | null;
  isActive?: boolean;
};

export type SpaServiceResourceRequirementLite = {
  id: string;
  spaServiceId: string;
  variantId?: string | null;
  addonId?: string | null;
  resourceKind: SpaResourceKind | string;
  resourceId?: string | null;
  quantity: number;
  allowFallback: boolean;
};

export type SpaAppointmentSnapshotItem = {
  spaServiceId: string;
  serviceName: string;
  serviceCode: string;
  department: string;
  serviceType: string;
  variantId?: string | null;
  variantName?: string | null;
  variantCode?: string | null;
  addons: Array<{ id: string; name: string; code: string; durationMinutes: number; price: number }>;
  durationMinutes: number;
  bufferMinutes: number;
  serviceBasePrice: number;
  addonsTotal: number;
  unitPrice: number;
  taxRate: number;
  taxTreatment: string;
};

export type SpaServiceLite = {
  id: string;
  name: string;
  code?: string | null;
  description?: string | null;
  treatmentType?: string;
  serviceType?: SpaServiceType | string | null;
  department?: SpaDepartment | string | null;
  variants?: SpaServiceVariantLite[];
  addons?: SpaServiceAddonLite[];
  addonLinks?: SpaServiceAddonLinkLite[];
  resourceRequirements?: SpaServiceResourceRequirementLite[];
  steps?: SpaServiceStepLite[];
  formFields?: SpaFormFieldLite[];
  consentTemplates?: SpaConsentTemplateLite[];
  patchTestRequiredHours?: number | null;
  durationMinutes: number;
  bufferMinutes: number;
  price: string | number;
  requiresRoomType?: string | null;
  imageUrl?: string | null;
  supportedDeliveryModes?: string[];
  deliverySurcharges?: DeliveryFeeConfigMap | null;
  requiredTherapists?: number;
  allowPause?: boolean;
  isActive?: boolean;
  isConsultation?: boolean;
  consultationChannels?: string[];
  category?: { id: string; name: string } | null;
  productRecommendations?: Array<{
    id?: string;
    posProductId: string;
    reasonNote?: string | null;
    posProduct?: { id: string; name: string; price: string | number; itemCode?: string | null } | null;
  }>;
};

export type SpaTherapistScheduleLite = {
  dayOfWeek: number;
  startTime: string;
  endTime: string;
  isWorking: boolean;
};

export type SpaTherapistLeaveLite = {
  id?: string;
  leaveType?: string;
  startsAt: string;
  endsAt: string;
  status?: string;
};

export type SpaTherapistLite = {
  id: string;
  staffId?: string | null;
  userId?: string | null;
  displayName: string;
  specialties?: string[];
  compensationType?: 'COMMISSION_ONLY' | 'SALARY_ONLY' | 'SALARY_PLUS_COMMISSION' | string;
  monthlySalary?: string | number;
  defaultCommissionPercent?: string | number | null;
  isActive?: boolean;
  acceptingWalkIns?: boolean;
  user?: { id?: string; firstName?: string; lastName?: string; email?: string } | null;
  services?: Array<{ spaServiceId: string }>;
  schedules?: SpaTherapistScheduleLite[];
  leaves?: SpaTherapistLeaveLite[];
};

export type SpaRoomLite = {
  id: string;
  name: string;
  code?: string | null;
  roomType?: string | null;
  status: 'AVAILABLE' | 'OCCUPIED' | 'CLEANING' | 'MAINTENANCE' | string;
  capacity?: number;
  isActive?: boolean;
};

export type SpaSessionLite = {
  id: string;
  status: 'READY' | 'IN_PROGRESS' | 'PAUSED' | 'COMPLETED' | string;
  startedAt?: string | null;
  pausedAt?: string | null;
  resumedAt?: string | null;
  completedAt?: string | null;
  totalPausedSeconds?: number | null;
  therapistId?: string | null;
  roomId?: string | null;
  therapistNotes?: string | null;
  recommendedProductNote?: string | null;
};

export type SpaAppointmentItemLite = {
  id: string;
  spaServiceId: string;
  variantId?: string | null;
  resourceId?: string | null;
  serviceNameSnapshot?: string | null;
  serviceCodeSnapshot?: string | null;
  departmentSnapshot?: string | null;
  serviceTypeSnapshot?: string | null;
  variantNameSnapshot?: string | null;
  variantCodeSnapshot?: string | null;
  addonsSnapshot?: Array<{ id: string; name: string; code: string; durationMinutes: number; price: number }> | null;
  serviceBasePrice?: string | number | null;
  addonsTotal?: string | number | null;
  taxTreatmentSnapshot?: string | null;
  therapistId?: string | null;
  roomId?: string | null;
  equipmentId?: string | null;
  scheduledStart: string;
  scheduledEnd: string;
  bufferMinutes?: number;
  durationMinutes?: number;
  price?: string | number;
  unitPrice?: string | number;
  equipmentFee?: string | number;
  status: string;
  service?: {
    id: string;
    name: string;
    code?: string | null;
    department?: SpaDepartment | string | null;
    serviceType?: SpaServiceType | string | null;
    treatmentType?: string | null;
    durationMinutes: number;
    bufferMinutes: number;
    allowPause?: boolean;
    requiredTherapists?: number;
    imageUrl?: string | null;
    isConsultation?: boolean;
    consultationChannels?: string[];
  } | null;
  therapist?: { id: string; displayName: string } | null;
  therapists?: Array<{
    therapistId: string;
    role?: string;
    commissionShare?: string | number;
    therapist?: { id: string; displayName: string } | null;
  }>;
  room?: { id: string; name: string; code?: string | null; status?: string } | null;
  equipment?: { id: string; name: string; serialCode?: string | null; extraFee?: string | number } | null;
  session?: SpaSessionLite | null;
  steps?: SpaAppointmentItemStepLite[];
};

export type SpaAppointmentLite = {
  id: string;
  appointmentNumber?: string;
  spaLocationId: string;
  source: string;
  customerType: 'HOTEL_GUEST' | 'EXTERNAL' | string;
  deliveryMode?: SpaDeliveryMode | string;
  deliveryAddress?: string | null;
  deliveryFee?: string | number;
  guestId?: string | null;
  reservationId?: string | null;
  roomNumber?: string | null;
  roomNumberSnapshot?: string | null;
  customerName: string;
  customerPhone?: string | null;
  customerEmail?: string | null;
  status: 'BOOKED' | 'CONFIRMED' | 'CHECKED_IN' | 'IN_PROGRESS' | 'COMPLETED' | 'CANCELLED' | 'NO_SHOW' | string;
  scheduledStart: string;
  scheduledEnd: string;
  notes?: string | null;
  reminderSentAt?: string | null;
  checkedInAt?: string | null;
  completedAt?: string | null;
  posOrderId?: string | null;
  posOrder?: { id: string; orderNumber?: string | null; status?: string | null; paymentStatus?: string | null; total?: string | number | null } | null;
  consultationChannel?: string | null;
  consultationRoom?: { id: string; channel?: string | null; status?: string | null; consultationTier?: string | null } | null;
  catalogueSnapshotVersion?: number | null;
  serviceSummarySnapshot?: SpaAppointmentSnapshotItem[] | null;
  intakes?: SpaAppointmentIntakeLite[];
  consents?: SpaAppointmentConsentLite[];
  items: SpaAppointmentItemLite[];
};

export type SpaSnapshotPayload = {
  operatingMode: 'STANDALONE' | 'HOTEL_INTEGRATED';
  propertyId: string;
  defaultLocationId: string;
  locations: SpaLocationLite[];
  services: SpaServiceLite[];
  therapists: SpaTherapistLite[];
  rooms: SpaRoomLite[];
  resources?: SpaResourceLite[];
  equipment: Array<{
    id: string;
    name: string;
    code?: string | null;
    serialCode?: string | null;
    quantity?: number;
    extraFee?: string | number;
    status?: string;
    isActive?: boolean;
    totalUnits?: number;
    availableUnits?: number;
  }>;
  appointments: SpaAppointmentLite[];
};

export function formatNaira(amount: string | number | null | undefined): string {
  const num = Number(amount ?? 0);
  return `₦${Number.isFinite(num) ? num.toLocaleString('en-NG', { maximumFractionDigits: 0 }) : '0'}`;
}

export function formatTimeShort(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export function computeSessionElapsedSeconds(session: SpaSessionLite | null | undefined, nowMs: number): number {
  if (!session?.startedAt) return 0;
  const startedMs = new Date(session.startedAt).getTime();
  if (Number.isNaN(startedMs)) return 0;
  const endMs =
    session.status === 'COMPLETED' && session.completedAt
      ? new Date(session.completedAt).getTime()
      : session.status === 'PAUSED' && session.pausedAt
        ? new Date(session.pausedAt).getTime()
        : nowMs;
  const rawSeconds = Math.max(0, Math.floor((endMs - startedMs) / 1000));
  const pausedSeconds = Math.max(0, Number(session.totalPausedSeconds ?? 0));
  return Math.max(0, rawSeconds - pausedSeconds);
}

export function formatDurationClock(totalSeconds: number): string {
  const hrs = Math.floor(totalSeconds / 3600);
  const mins = Math.floor((totalSeconds % 3600) / 60);
  const secs = totalSeconds % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function statusBadgeClass(status: string): string {
  switch (status) {
    case 'BOOKED':
      return 'bg-sky-500/15 text-sky-300 border-sky-500/30';
    case 'CONFIRMED':
      return 'bg-indigo-500/15 text-indigo-300 border-indigo-500/30';
    case 'CHECKED_IN':
      return 'bg-amber-500/15 text-amber-300 border-amber-500/30';
    case 'IN_PROGRESS':
      return 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30';
    case 'PAUSED':
      return 'bg-orange-500/15 text-orange-300 border-orange-500/30';
    case 'COMPLETED':
      return 'bg-teal-500/15 text-teal-300 border-teal-500/30';
    case 'CANCELLED':
    case 'NO_SHOW':
      return 'bg-rose-500/15 text-rose-300 border-rose-500/30';
    case 'AVAILABLE':
      return 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30';
    case 'OCCUPIED':
      return 'bg-amber-500/15 text-amber-300 border-amber-500/30';
    case 'CLEANING':
      return 'bg-cyan-500/15 text-cyan-300 border-cyan-500/30';
    case 'MAINTENANCE':
      return 'bg-rose-500/15 text-rose-300 border-rose-500/30';
    default:
      return 'bg-slate-800 text-slate-300 border-slate-700';
  }
}

export function windowsOverlap(startA: number, endA: number, startB: number, endB: number): boolean {
  return startA < endB && endA > startB;
}

export type SlotSuggestion = {
  startIso: string;
  label: string;
  therapistId: string;
  therapistName: string;
  roomId: string;
  roomName: string;
  resourceId?: string | null;
  resourceName?: string | null;
};

/**
 * Computes conflict-free therapist + room + slot recommendations for a requested service on a target date.
 * Delegates to the Phase 7 intelligent scheduler engine so online and offline modes share ranking logic.
 */
export function suggestAppointmentSlots(params: {
  dateStr: string;
  service: SpaServiceLite;
  therapists: SpaTherapistLite[];
  rooms: SpaRoomLite[];
  resources?: SpaResourceLite[];
  appointments: SpaAppointmentLite[];
  variantId?: string | null;
  addonIds?: string[] | null;
  operatingHours?: OperatingHoursMap | null;
  defaultTurnaroundMinutes?: number;
  preferredTherapistId?: string | null;
  preferredTimeHm?: string | null;
  deliveryMode?: string | null;
  bookingSource?: string;
  limit?: number;
}): RankedSlotSuggestion[] {
  return recommendIntelligentSlots(params);
}

/**
 * Snapshot-first display name for an appointment item.
 * Old rows without snapshots fall back to the live service relation.
 */
export function spaAppointmentItemDisplayName(
  item: Pick<SpaAppointmentItemLite, 'serviceNameSnapshot' | 'variantNameSnapshot' | 'addonsSnapshot' | 'service'>,
): string {
  const base = item.serviceNameSnapshot || item.service?.name || 'Treatment';
  const variant = item.variantNameSnapshot ? ` — ${item.variantNameSnapshot}` : '';
  const addons = Array.isArray(item.addonsSnapshot) && item.addonsSnapshot.length > 0
    ? ` + ${item.addonsSnapshot.map((addon) => addon.name).filter(Boolean).join(', ')}`
    : '';
  return `${base}${variant}${addons}`;
}
