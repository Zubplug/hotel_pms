import React, { useState, useEffect } from 'react';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { Percent, Hash } from 'lucide-react';
import { useLodgeCoreProvider } from '@/lib/desktop/DataProviderContext';
import { useProperty } from '@/components/PropertyProvider';
import { useQuery } from '@tanstack/react-query';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { COMPLIMENTARY_REASONS, complimentaryReasonLabel } from '@/lib/complimentary-reasons';
import { isConcessionManagementPosition } from '@/lib/concession-accountability';
import {
  FRONTDESK_DIALOG_CLASS,
  FRONTDESK_INPUT_CLASS,
  FrontDeskModalCallout,
  FrontDeskModalField,
  FrontDeskModalHeader,
} from './frontdesk-modal-shell';
type TargetType = 'RESERVATION_ROOM' | 'FOLIO_ITEM';

type FrontDeskDiscountModalProps = {
  isOpen: boolean;
  targetType: TargetType;
  targetId: string;
  targetTotal?: number;
  existingDiscount?: {
    type?: string | null;
    amount?: number | null;
    percent?: number | null;
    approvalId?: string | null;
    reason?: string | null;
  };
  onClose: () => void;
  onSuccess: () => void;
};

function formatAmountInput(value: string) {
  const normalized = value.replace(/[^0-9.]/g, '');
  const [whole = '', ...fractionParts] = normalized.split('.');
  const fraction = fractionParts.join('').slice(0, 2);
  const formattedWhole = whole.replace(/^0+(?=\d)/, '').replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return fractionParts.length > 0 ? `${formattedWhole || '0'}.${fraction}` : formattedWhole;
}

function numericAmount(value: string) {
  return Number(value.replace(/,/g, ''));
}

export function FrontDeskDiscountModal({ isOpen, targetType, targetId, targetTotal, existingDiscount, onClose, onSuccess }: FrontDeskDiscountModalProps) {
  const { provider } = useLodgeCoreProvider();
  const { propertyId } = useProperty();
  const [type, setType] = useState<'percent' | 'amount'>('percent');
  const [value, setValue] = useState('');
  const [reason, setReason] = useState('');
  const [beneficiaryType, setBeneficiaryType] = useState<'GUEST' | 'STAFF'>('GUEST');
  const [beneficiaryStaffId, setBeneficiaryStaffId] = useState('');
  const [acknowledgedByStaffId, setAcknowledgedByStaffId] = useState('');
  const [confirmedHighValue, setConfirmedHighValue] = useState(false);
  const [confirmedReplacement, setConfirmedReplacement] = useState(false);
  
  const [error, setError] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  
  useEffect(() => {
    if (isOpen) {
      setConfirmedReplacement(false);
      setError('');
    }
  }, [isOpen, targetId]);

  const { data: staffResponse } = useQuery({
    queryKey: ['frontdesk-acknowledging-staff', propertyId],
    queryFn: () => provider.auth.getActiveStaff(undefined, propertyId),
    enabled: !!propertyId && isOpen,
    staleTime: 300_000,
  });
  const responseData = staffResponse as any;
  const allActiveStaff = Array.isArray(responseData?.data)
    ? responseData.data
    : Array.isArray(responseData)
      ? responseData
      : [];
  const staffLoadError = responseData?.error || '';
  const activeStaff = allActiveStaff;
  const managementStaff = allActiveStaff.filter((staff: any) => isConcessionManagementPosition(staff.position || staff.role));
  const hasExistingDiscount = targetType === 'RESERVATION_ROOM' && Boolean(
    ['PERCENTAGE', 'FIXED_AMOUNT'].includes(String(existingDiscount?.type || '').toUpperCase()) &&
    (existingDiscount?.approvalId || Number(existingDiscount?.amount || 0) > 0 || Number(existingDiscount?.percent || 0) > 0),
  );
  const existingDiscountIsPending = String(existingDiscount?.approvalId || '').startsWith('PENDING:');

  if (!isOpen) return null;

  const handleSubmit = async () => {
    const numValue = type === 'amount' ? numericAmount(value) : Number(value);
    if (!value || !Number.isFinite(numValue) || numValue <= 0) {
      setError('Please enter a valid discount value.');
      return;
    }
    if (!reason) {
      setError('Please select an approved reason for the discount.');
      return;
    }
    if (!acknowledgedByStaffId) {
      setError('Please select the staff member who acknowledged this discount.');
      return;
    }
    if (beneficiaryType === 'STAFF' && !beneficiaryStaffId) {
      setError('Please select the staff member receiving this discount.');
      return;
    }
    const isHighValueFixedDiscount = type === 'amount' && Boolean(targetTotal) && numValue >= Number(targetTotal) * 0.5;
    if (isHighValueFixedDiscount && !confirmedHighValue) {
      setError('This discount is at least 50% of the room total. Confirm the amount before submitting.');
      return;
    }
    if (hasExistingDiscount && !confirmedReplacement) {
      setError('Confirm that you want to replace the existing discount before submitting.');
      return;
    }
    const amount = type === 'amount' ? numValue : 0;
    const percentage = type === 'percent' ? numValue : 0;

    setIsLoading(true);
    setError('');

    try {
      const payload: Record<string, any> = {
        targetType,
        discountType: type === 'amount' ? 'FIXED_AMOUNT' : 'PERCENTAGE',
        discountAmount: amount,
        discountPercent: percentage,
        reason: complimentaryReasonLabel(reason),
        beneficiaryType,
        beneficiaryStaffId: beneficiaryType === 'STAFF' ? beneficiaryStaffId : null,
        acknowledgedByStaffId,
        replaceExistingDiscount: hasExistingDiscount,
      };
      // Map targetId to the field name the backend expects per targetType
      if (targetType === 'RESERVATION_ROOM') payload.reservationRoomId = targetId;
      else if (targetType === 'FOLIO_ITEM') { payload.folioId = targetId; payload.targetFolioItemId = targetId; }
      else if (targetType === 'POS_ORDER') payload.orderId = targetId;

      const res = await provider.approvals.requestDiscount(payload);
      
      if (!res.success) {
        setError(res.error || 'Failed to apply discount.');
      } else {
        onSuccess();
        onClose();
      }
    } catch (err: any) {
      setError(err.message || 'An unexpected error occurred.');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <>
      <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
        <DialogContent showCloseButton={false} className={`${FRONTDESK_DIALOG_CLASS} sm:max-w-md flex flex-col max-h-[90vh]`}>
          <FrontDeskModalHeader
            icon={<Percent className="w-5 h-5" />}
            eyebrow="Rate Concession"
            title="Request Discount"
            subtitle="Submit a percentage or fixed discount for Night Audit approval"
            tone="amber"
            onClose={onClose}
          />

          <div className="p-6 space-y-5 overflow-y-auto">
            {error && (
              <FrontDeskModalCallout tone="rose">{error}</FrontDeskModalCallout>
            )}

            {staffLoadError && (
              <FrontDeskModalCallout tone="amber">
                Staff list unavailable. Refresh the page and try again.
              </FrontDeskModalCallout>
            )}

            {hasExistingDiscount && (
              <FrontDeskModalCallout tone="amber" title="Replace existing discount?">
                <p className="leading-5">
                  {existingDiscountIsPending
                    ? 'A discount request is already pending approval for this stay. This new request will replace it.'
                    : 'An approved discount is already attached to this stay. This request will require approval again, but the current discount remains active until the replacement is approved.'}
                </p>
                <label className="mt-3 flex items-start gap-2 font-semibold text-amber-100 cursor-pointer">
                  <input type="checkbox" checked={confirmedReplacement} onChange={(event) => setConfirmedReplacement(event.target.checked)} className="mt-0.5 h-4 w-4 accent-amber-400" />
                  <span>I understand this will replace the existing discount.</span>
                </label>
              </FrontDeskModalCallout>
            )}

            <div className="flex bg-[#14161D] border border-white/[0.08] p-1 rounded-xl">
              <button
                type="button"
                className={`flex-1 flex items-center justify-center gap-2 py-2.5 rounded-lg text-xs sm:text-sm font-semibold transition-all ${
                  type === 'percent' ? 'bg-[#E5C17B] text-[#09090B] shadow-sm' : 'text-zinc-400 hover:text-[#F8F6F0]'
                }`}
                onClick={() => { setType('percent'); setConfirmedHighValue(false); }}
              >
                <Percent className="w-4 h-4" /> Percentage
              </button>
              <button
                type="button"
                className={`flex-1 flex items-center justify-center gap-2 py-2.5 rounded-lg text-xs sm:text-sm font-semibold transition-all ${
                  type === 'amount' ? 'bg-[#E5C17B] text-[#09090B] shadow-sm' : 'text-zinc-400 hover:text-[#F8F6F0]'
                }`}
                onClick={() => { setType('amount'); setConfirmedHighValue(false); }}
              >
                <Hash className="w-4 h-4" /> Fixed Amount
              </button>
            </div>

            <FrontDeskModalField label={`Discount ${type === 'percent' ? 'Percentage' : 'Amount'}`}>
              <div className="relative">
                <div className="absolute inset-y-0 left-0 pl-4 flex items-center pointer-events-none text-slate-400 font-bold">
                  {type === 'percent' ? '%' : '₦'}
                </div>
                <input
                  type={type === 'amount' ? 'text' : 'number'}
                  inputMode={type === 'amount' ? 'decimal' : 'numeric'}
                  min="0"
                  step={type === 'percent' ? '1' : '0.01'}
                  value={type === 'amount' ? formatAmountInput(value) : value}
                  onChange={(e) => { setValue(type === 'amount' ? formatAmountInput(e.target.value) : e.target.value); setConfirmedHighValue(false); }}
                  className={`${FRONTDESK_INPUT_CLASS} pl-10 text-base font-semibold tabular-nums`}
                  placeholder="0.00"
                />
              </div>
            </FrontDeskModalField>

            {type === 'amount' && targetTotal && numericAmount(value) >= Number(targetTotal) * 0.5 && (
              <label className="flex items-start gap-3 rounded-xl border border-amber-400/25 bg-amber-500/10 p-3 text-xs sm:text-sm text-amber-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={confirmedHighValue}
                  onChange={(event) => setConfirmedHighValue(event.target.checked)}
                  className="mt-0.5 h-4 w-4 accent-amber-400"
                />
                <span>I confirm this discount is at least 50% of the room total and the amount is correct.</span>
              </label>
            )}

            <FrontDeskModalField label="Benefit recipient">
              <div className="flex bg-[#14161D] border border-white/[0.08] p-1 rounded-xl mb-3">
                {(['GUEST', 'STAFF'] as const).map((kind) => (
                  <button
                    key={kind}
                    type="button"
                    onClick={() => { setBeneficiaryType(kind); if (kind === 'GUEST') setBeneficiaryStaffId(''); }}
                    className={`flex-1 py-2 rounded-lg text-xs sm:text-sm font-semibold transition-colors ${beneficiaryType === kind ? 'bg-[#E5C17B] text-[#09090B] shadow-sm' : 'text-zinc-400 hover:text-[#F8F6F0]'}`}
                  >
                    {kind === 'GUEST' ? 'Guest / customer' : 'Staff member'}
                  </button>
                ))}
              </div>
              {beneficiaryType === 'STAFF' && (
                <SearchableSelect dark value={beneficiaryStaffId} onChange={setBeneficiaryStaffId} placeholder="Select beneficiary staff" searchPlaceholder="Search active staff..." inputClassName="h-11 rounded-xl" options={activeStaff.map((staff: any) => ({ value: staff.id, label: `${staff.firstName} ${staff.lastName}`, searchText: `${staff.firstName} ${staff.lastName} ${staff.role || ''}` }))} />
              )}
            </FrontDeskModalField>

            <FrontDeskModalField label="Acknowledged By" required>
              <SearchableSelect dark value={acknowledgedByStaffId} onChange={setAcknowledgedByStaffId} placeholder="Select acknowledging staff" searchPlaceholder="Search management staff..." inputClassName="h-11 rounded-xl" options={managementStaff.map((staff: any) => ({ value: staff.id, label: `${staff.firstName} ${staff.lastName}`, searchText: `${staff.firstName} ${staff.lastName} ${staff.position || staff.role || ''}` }))} />
            </FrontDeskModalField>

            <FrontDeskModalField label="Reason" required>
              <SearchableSelect dark value={reason} onChange={setReason} placeholder="Select an approved reason" searchPlaceholder="Search approved reasons..." inputClassName="h-11 rounded-xl" options={COMPLIMENTARY_REASONS.map((option) => ({ value: option.value, label: option.label, searchText: option.label }))} />
            </FrontDeskModalField>

          </div>

          <div className="px-6 py-4 bg-[#080e1c] border-t border-white/[0.08] flex gap-3 shrink-0">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 py-2.5 px-4 rounded-xl text-sm font-semibold text-slate-300 bg-white/[0.04] border border-white/[0.12] hover:bg-white/[0.08] hover:text-white transition-colors"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => handleSubmit()}
              disabled={isLoading || !value || !reason.trim() || !acknowledgedByStaffId}
              className="flex-1 py-2.5 px-4 rounded-xl text-sm font-bold text-[#09090B] bg-[#E5C17B] hover:bg-[#F3DDA8] disabled:opacity-50 transition-colors"
            >
              {isLoading ? 'Submitting...' : 'Submit for Night Audit'}
            </button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
