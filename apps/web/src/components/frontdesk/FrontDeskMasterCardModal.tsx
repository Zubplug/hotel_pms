import React, { useState } from 'react';
import { Key, Calendar, ArrowRight, CheckCircle2 } from 'lucide-react';
import { useLodgeCoreProvider } from '@/lib/desktop/DataProviderContext';
import { format, addDays } from 'date-fns';
import { useQuery } from '@tanstack/react-query';
import { useProperty } from '@/components/PropertyProvider';
import { Dialog, DialogContent, DialogFooter } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import {
  FRONTDESK_DIALOG_CLASS,
  FRONTDESK_INPUT_CLASS,
  FRONTDESK_SELECT_CONTENT_CLASS,
  FRONTDESK_SELECT_TRIGGER_CLASS,
  FrontDeskModalCallout,
  FrontDeskModalField,
  FrontDeskModalHeader,
} from './frontdesk-modal-shell';
import { useGuestAccessMode } from './useGuestAccessMode';

type FrontDeskMasterCardModalProps = {
  isOpen: boolean;
  onClose: () => void;
};

export function FrontDeskMasterCardModal({ isOpen, onClose }: FrontDeskMasterCardModalProps) {
  const { provider } = useLodgeCoreProvider();

  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState(false);

  const [startDate, setStartDate] = useState(format(new Date(), 'yyyy-MM-dd'));
  const [endDate, setEndDate] = useState(format(addDays(new Date(), 1), 'yyyy-MM-dd'));
  const [acknowledgedByStaffId, setAcknowledgedByStaffId] = useState('');
  const [reason, setReason] = useState('');

  const { propertyId } = useProperty();
  const { isManualKeyMode } = useGuestAccessMode(propertyId);
  const { data: managersRes } = useQuery({
    queryKey: ['managers-local', propertyId],
    queryFn: async () => {
      return provider.auth.getActiveStaff();
    },
    enabled: !!propertyId && isOpen,
    staleTime: 300_000,
  });
  const activeStaff = ((managersRes as { data?: Array<{ id: string; firstName?: string; lastName?: string }> })?.data || []);

  const quickReasons = ['Emergency Access', 'Lockout', 'Maintenance', 'Management Access', 'Security Incident', 'Other'];

  const handleOpenChange = (open: boolean) => {
    if (!open && !isLoading) {
      setStartDate(format(new Date(), 'yyyy-MM-dd'));
      setEndDate(format(addDays(new Date(), 1), 'yyyy-MM-dd'));
      setAcknowledgedByStaffId('');
      setReason('');
      setError('');
      setSuccess(false);
      onClose();
    }
  };

  if (!isOpen) return null;

  const maxEndDate = startDate ? format(addDays(new Date(startDate), 1), 'yyyy-MM-dd') : undefined;

  const handleCreateClick = async () => {
    if (isManualKeyMode) {
      setError('Master cards are unavailable because this property uses manual physical keys.');
      return;
    }
    if (!acknowledgedByStaffId) {
      setError('Please select an acknowledging staff member.');
      return;
    }
    if (!reason.trim()) {
      setError('Please provide a reason.');
      return;
    }

    if (new Date(endDate) > new Date(maxEndDate!)) {
      setError('Master card validity cannot exceed 24 hours.');
      return;
    }

    setIsLoading(true);
    setError('');

    try {
      const res = await provider.keycards.encodeMasterCard({
        startDate: `${startDate}T00:00:00`,
        endDate: `${endDate}T23:59:59`,
        acknowledgedByStaffId,
        reason,
      });
      if (res.success) {
        setSuccess(true);
        setTimeout(() => {
          setSuccess(false);
          onClose();
        }, 2000);
      } else {
        setError(res.error?.message || 'Failed to encode Master Card');
      }
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'An unexpected error occurred');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <Dialog open={isOpen} onOpenChange={handleOpenChange}>
      <DialogContent showCloseButton={false} className={`${FRONTDESK_DIALOG_CLASS} sm:max-w-md flex flex-col max-h-[90vh]`}>
        <FrontDeskModalHeader
          icon={<Key className="w-5 h-5" />}
          eyebrow={isManualKeyMode ? 'Manual Room Access' : 'Master Security Access'}
          title={isManualKeyMode ? 'Master Card Unavailable' : 'Create Master Card'}
          subtitle={isManualKeyMode ? 'This property does not use electronic access cards' : 'Encode a 24-hour multi-door master access card'}
          tone="amber"
          onClose={() => handleOpenChange(false)}
        />

        {isManualKeyMode ? (
          <div className="p-8 flex flex-col items-center justify-center text-center space-y-4">
            <div className="w-16 h-16 rounded-full bg-slate-500/15 border border-slate-400/30 flex items-center justify-center text-slate-300">
              <Key className="w-8 h-8" />
            </div>
            <h3 className="text-lg font-bold text-white">Manual physical keys are enabled</h3>
            <p className="text-sm text-slate-400 max-w-sm">Master-card encoding is not applicable. Use the hotel&apos;s controlled master-key procedure and record access through the normal audit process.</p>
            <Button onClick={() => handleOpenChange(false)} className="w-full h-10 rounded-xl bg-[#E5C17B] text-[#09090B] font-bold">Close</Button>
          </div>
        ) : success ? (
          <div className="p-8 flex flex-col items-center justify-center text-center space-y-3">
            <div className="w-16 h-16 rounded-full bg-emerald-500/15 border border-emerald-400/30 flex items-center justify-center text-emerald-300">
              <CheckCircle2 className="w-8 h-8" />
            </div>
            <h3 className="text-lg font-bold text-white">Master Card Encoded!</h3>
            <p className="text-sm text-slate-400">The master card is now ready to use.</p>
          </div>
        ) : (
          <>
            <div className="p-6 space-y-4 overflow-y-auto flex-1">
              <FrontDeskModalCallout tone="amber">
                A Master Card opens any door on property. Validity is strictly capped at 24 hours and logged for audit.
              </FrontDeskModalCallout>

              <div className="grid grid-cols-2 gap-3">
                <FrontDeskModalField label="Valid From">
                  <div className="relative">
                    <Calendar className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                    <input
                      type="date"
                      value={startDate}
                      onChange={(e) => setStartDate(e.target.value)}
                      className={`${FRONTDESK_INPUT_CLASS} pl-9`}
                    />
                  </div>
                </FrontDeskModalField>

                <FrontDeskModalField label="Valid Until">
                  <div className="relative">
                    <Calendar className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                    <input
                      type="date"
                      value={endDate}
                      min={startDate}
                      max={maxEndDate}
                      onChange={(e) => setEndDate(e.target.value)}
                      className={`${FRONTDESK_INPUT_CLASS} pl-9`}
                    />
                  </div>
                </FrontDeskModalField>
              </div>

              <FrontDeskModalField label="Acknowledged By" required>
                <Select value={acknowledgedByStaffId} onValueChange={(val) => setAcknowledgedByStaffId(val || '')}>
                  <SelectTrigger className={FRONTDESK_SELECT_TRIGGER_CLASS}>
                    <SelectValue placeholder="Select staff member">{(value) => { const staff = activeStaff.find((candidate) => candidate.id === value); return staff ? `${staff.firstName} ${staff.lastName}` : 'Select staff member'; }}</SelectValue>
                  </SelectTrigger>
                  <SelectContent className={FRONTDESK_SELECT_CONTENT_CLASS}>
                    {activeStaff.map((staff) => (
                      <SelectItem key={staff.id} value={staff.id} className="focus:bg-white/[0.08] focus:text-white">
                        {staff.firstName} {staff.lastName}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </FrontDeskModalField>

              <FrontDeskModalField label="Reason" required>
                <div className="flex flex-wrap gap-1.5 mb-2">
                  {quickReasons.map(qr => (
                    <button
                      type="button"
                      key={qr}
                      onClick={() => setReason(qr)}
                      className={`px-2.5 py-1 text-[11px] font-semibold rounded-full border transition-colors ${
                        reason === qr
                          ? 'bg-[#E5C17B]/15 border-[#E5C17B]/45 text-[#F6DFB0]'
                          : 'bg-white/[0.04] border-white/[0.08] hover:bg-white/[0.08] text-slate-300'
                      }`}
                    >
                      {qr}
                    </button>
                  ))}
                </div>
                <input
                  type="text"
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder="Explain why a master card is being issued"
                  className={FRONTDESK_INPUT_CLASS}
                />
              </FrontDeskModalField>

              {error && (
                <FrontDeskModalCallout tone="rose">{error}</FrontDeskModalCallout>
              )}
            </div>

            <DialogFooter className="border-t border-white/[0.08] bg-[#080e1c] px-6 py-4 gap-2 shrink-0">
              <Button
                type="button"
                variant="outline"
                onClick={() => handleOpenChange(false)}
                disabled={isLoading}
                className="h-10 rounded-xl border-white/[0.12] bg-white/[0.04] text-slate-200 hover:bg-white/[0.08] hover:text-white"
              >
                Cancel
              </Button>
              <Button
                type="button"
                onClick={handleCreateClick}
                disabled={isLoading || !startDate || !endDate || !acknowledgedByStaffId || !reason.trim()}
                className="h-10 flex-1 bg-[#E5C17B] hover:bg-[#F3DDA8] text-[#09090B] font-bold rounded-xl flex items-center justify-center disabled:opacity-50"
              >
                {isLoading ? (
                  <div className="w-4 h-4 border-2 border-white/25 border-t-white rounded-full animate-spin" />
                ) : (
                  <>
                    Create Master Card <ArrowRight className="w-4 h-4 ml-2" />
                  </>
                )}
              </Button>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
