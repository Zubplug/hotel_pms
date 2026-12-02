import React, { useState } from 'react';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { Gift, User } from 'lucide-react';
import { useLodgeCoreProvider } from '@/lib/desktop/DataProviderContext';
import { useQuery } from '@tanstack/react-query';
import { useProperty } from '@/components/PropertyProvider';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { COMPLIMENTARY_REASONS, complimentaryReasonLabel } from '@/lib/complimentary-reasons';
import { isConcessionManagementPosition } from '@/lib/concession-accountability';
import { showActionSuccess } from '@/components/ui/action-success-dialog';
import {
  FRONTDESK_DIALOG_CLASS,
  FRONTDESK_INPUT_CLASS,
  FrontDeskModalCallout,
  FrontDeskModalField,
  FrontDeskModalHeader,
} from './frontdesk-modal-shell';

type TargetType = 'RESERVATION_ROOM' | 'FOLIO_ITEM' | 'POS_ORDER';

type FrontDeskComplimentaryModalProps = {
  isOpen: boolean;
  targetType: TargetType;
  targetId: string;
  targetTotal?: number;
  onClose: () => void;
  onSuccess: () => void;
};

export function FrontDeskComplimentaryModal({ isOpen, targetType, targetId, targetTotal, onClose, onSuccess }: FrontDeskComplimentaryModalProps) {
  const { provider } = useLodgeCoreProvider();
  const { propertyId } = useProperty();
  
  const [benefitType, setBenefitType] = useState<'FULL' | 'PARTIAL'>('FULL');
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');
  const [beneficiaryType, setBeneficiaryType] = useState<'GUEST' | 'STAFF'>('GUEST');
  const [beneficiaryStaffId, setBeneficiaryStaffId] = useState('');
  const [settlementType, setSettlementType] = useState<'DUTY_MANAGER' | 'STAFF_PAY_LATER'>('DUTY_MANAGER');
  const [acknowledgedByStaffId, setAcknowledgedByStaffId] = useState('');
  
  const [error, setError] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  
  const { data: managersRes } = useQuery({
    queryKey: ['managers-local', propertyId],
    queryFn: async () => {
      return provider.auth.getActiveStaff();
    },
    enabled: !!propertyId && isOpen,
    staleTime: 300_000,
  });
  const allActiveStaff = (managersRes as any)?.data || [];
  const activeStaff = allActiveStaff;
  const managementStaff = allActiveStaff.filter((staff: any) => isConcessionManagementPosition(staff.position || staff.role));

  if (!isOpen) return null;

  const handleSubmit = async () => {
    if (benefitType === 'PARTIAL' && (!amount || isNaN(Number(amount)) || Number(amount) <= 0)) {
      setError('Please enter a valid partial complimentary amount.');
      return;
    }
    if (!reason) {
      setError('Please select an approved reason.');
      return;
    }
    if (!acknowledgedByStaffId) {
      setError('Please select the staff member who acknowledged this complimentary request.');
      return;
    }
    if (beneficiaryType === 'STAFF' && !beneficiaryStaffId) {
      setError('Please select the staff member receiving this complimentary benefit.');
      return;
    }

    const numValue = benefitType === 'PARTIAL' ? Number(amount) : (targetTotal || 0);

    setIsLoading(true);
    setError('');

    try {
      const payload = {
        targetType,
        reservationRoomId: targetType === 'RESERVATION_ROOM' ? targetId : undefined,
        orderId: targetType === 'POS_ORDER' ? targetId : undefined,
        compType: benefitType,
        compAmount: numValue,
        reason: complimentaryReasonLabel(reason),
        beneficiaryType,
        beneficiaryStaffId: beneficiaryType === 'STAFF' ? beneficiaryStaffId : undefined,
        settlementType: beneficiaryType === 'STAFF' ? settlementType : 'DUTY_MANAGER',
        acknowledgedByStaffId,
      };

      const res = await provider.approvals.requestComplimentary(payload);
      
      if (!res.success) {
        setError(res.error || 'Failed to apply complimentary.');
      } else {
        showActionSuccess({ title: 'Complimentary request submitted', description: 'The approval workflow has been updated.' });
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
    <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <DialogContent showCloseButton={false} className={`${FRONTDESK_DIALOG_CLASS} sm:max-w-md flex flex-col max-h-[90vh]`}>
        <FrontDeskModalHeader
          icon={<Gift className="w-5 h-5" />}
          eyebrow="Complimentary Request"
          title="Request Complimentary"
          subtitle="Record recipient and obtain Night Audit sign-off"
          tone="emerald"
          onClose={onClose}
        />

        <div className="p-6 space-y-5 overflow-y-auto">
          {error && (
            <FrontDeskModalCallout tone="rose">{error}</FrontDeskModalCallout>
          )}

          <FrontDeskModalCallout tone="cyan" icon={<User className="h-4 w-4" />}>
            Record the person receiving this complimentary benefit.
          </FrontDeskModalCallout>

          <FrontDeskModalField label="Benefit recipient">
            <div className="grid grid-cols-2 gap-2">
              {(['GUEST', 'STAFF'] as const).map((type) => (
                <button
                  key={type}
                  type="button"
                  onClick={() => { setBeneficiaryType(type); if (type === 'GUEST') { setBeneficiaryStaffId(''); setSettlementType('DUTY_MANAGER'); } }}
                  className={`rounded-xl border px-3 py-2.5 text-xs sm:text-sm font-semibold transition ${
                    beneficiaryType === type
                      ? 'border-indigo-400/50 bg-indigo-500/20 text-indigo-100'
                      : 'border-white/[0.08] bg-[#060b16] text-slate-400 hover:border-white/[0.2] hover:text-white'
                  }`}
                >
                  {type === 'GUEST' ? 'Guest / customer' : 'Staff member'}
                </button>
              ))}
            </div>
          </FrontDeskModalField>

          {beneficiaryType === 'STAFF' && <>
            <FrontDeskModalField label="Staff beneficiary" required>
              <SearchableSelect dark value={beneficiaryStaffId} onChange={setBeneficiaryStaffId} placeholder="Select staff beneficiary" searchPlaceholder="Search active staff..." inputClassName="h-11 rounded-xl" options={activeStaff.map((staff: any) => ({ value: staff.id, label: `${staff.firstName} ${staff.lastName}`, searchText: `${staff.firstName} ${staff.lastName} ${staff.role || ''}` }))} />
            </FrontDeskModalField>
            <FrontDeskModalField label="Staff settlement">
              <SearchableSelect dark value={settlementType} onChange={(value) => setSettlementType(value as 'DUTY_MANAGER' | 'STAFF_PAY_LATER')} searchPlaceholder="Search settlement types..." inputClassName="h-11 rounded-xl" options={[{ value: 'DUTY_MANAGER', label: 'Duty Manager · Free benefit', searchText: 'company sponsored' }, { value: 'STAFF_PAY_LATER', label: 'Pay later · Staff receivable', searchText: 'pending approval' }]} />
            </FrontDeskModalField>
          </>}

          <FrontDeskModalField label="Acknowledged By" required>
            <SearchableSelect dark value={acknowledgedByStaffId} onChange={setAcknowledgedByStaffId} placeholder="Select acknowledging staff" searchPlaceholder="Search management staff..." inputClassName="h-11 rounded-xl" options={managementStaff.map((staff: any) => ({ value: staff.id, label: `${staff.firstName} ${staff.lastName}`, searchText: `${staff.firstName} ${staff.lastName} ${staff.position || staff.role || ''}` }))} />
          </FrontDeskModalField>

          <FrontDeskModalField label="Benefit Type">
            <SearchableSelect dark value={benefitType} onChange={(value) => setBenefitType(value as 'FULL' | 'PARTIAL')} searchPlaceholder="Search benefit types..." inputClassName="h-11 rounded-xl" options={[{ value: 'FULL', label: 'Full complimentary · 100%', searchText: 'full free benefit' }, { value: 'PARTIAL', label: 'Partial complimentary', searchText: 'partial benefit amount' }]} />
          </FrontDeskModalField>

          {benefitType === 'PARTIAL' && (
            <FrontDeskModalField label="Partial Amount" required>
              <div className="relative">
                <div className="absolute inset-y-0 left-0 pl-4 flex items-center pointer-events-none text-slate-400 font-bold">
                  ₦
                </div>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  className={`${FRONTDESK_INPUT_CLASS} pl-10 text-base font-semibold tabular-nums`}
                  placeholder="0.00"
                />
              </div>
            </FrontDeskModalField>
          )}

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
            onClick={handleSubmit}
            disabled={isLoading || !reason || !acknowledgedByStaffId}
            className="flex-1 py-2.5 px-4 rounded-xl text-sm font-semibold text-white bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 transition-colors"
          >
            {isLoading ? 'Submitting...' : 'Submit for Night Audit'}
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
