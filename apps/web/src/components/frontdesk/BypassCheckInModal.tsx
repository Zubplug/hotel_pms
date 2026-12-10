import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useLodgeCoreProvider } from '@/lib/desktop/DataProviderContext';
import { Dialog, DialogContent, DialogFooter } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Input } from '@/components/ui/input';
import { ShieldAlert } from 'lucide-react';
import {
  FRONTDESK_DIALOG_CLASS,
  FRONTDESK_INPUT_CLASS,
  FRONTDESK_SELECT_CONTENT_CLASS,
  FRONTDESK_SELECT_TRIGGER_CLASS,
  FrontDeskModalCallout,
  FrontDeskModalField,
  FrontDeskModalHeader,
} from './frontdesk-modal-shell';

interface BypassCheckInModalProps {
  isOpen: boolean;
  onClose: () => void;
  onAuthorized: (acknowledgedByStaffId: string, reason: string) => void;
  propertyId: string;
}

export function BypassCheckInModal({ isOpen, onClose, onAuthorized, propertyId }: BypassCheckInModalProps) {
  const { provider } = useLodgeCoreProvider();
  
  const [acknowledgedByStaffId, setAcknowledgedByStaffId] = useState('');
  const [reason, setReason] = useState('');
  
  const { data: staffRes, isLoading } = useQuery({
    queryKey: ['active-staff', propertyId],
    queryFn: () => provider.auth.getActiveStaff(),
    enabled: isOpen && !!propertyId,
  });

  const staffList = ((staffRes as { data?: Array<{ id: string; firstName?: string; lastName?: string }> })?.data || []);

  const handleConfirm = () => {
    if (!acknowledgedByStaffId || !reason.trim()) return;
    onAuthorized(acknowledgedByStaffId, reason);
    // Reset state for next time
    setAcknowledgedByStaffId('');
    setReason('');
  };

  return (
    <Dialog open={isOpen} onOpenChange={(val) => !val && onClose()}>
      <DialogContent showCloseButton={false} className={`${FRONTDESK_DIALOG_CLASS} sm:max-w-md`}>
        <FrontDeskModalHeader
          icon={<ShieldAlert className="h-5 w-5" />}
          eyebrow="Front Desk Override"
          title="Bypass Deposit Check"
          subtitle="Authorize check-in without advance deposit"
          tone="amber"
          onClose={onClose}
        />

        <div className="px-6 py-5 space-y-4">
          <FrontDeskModalCallout tone="amber" icon={<ShieldAlert className="h-4 w-4" />}>
            This action bypasses the advance deposit check. A Night Audit exception will be logged and MUST be verified.
          </FrontDeskModalCallout>

          <FrontDeskModalField label="Acknowledged By" required>
            <Select value={acknowledgedByStaffId} onValueChange={(val) => setAcknowledgedByStaffId(val || '')}>
              <SelectTrigger className={FRONTDESK_SELECT_TRIGGER_CLASS}>
                <SelectValue placeholder={isLoading ? 'Loading staff...' : 'Select staff member'}>{(value) => { const staff = staffList.find((candidate) => candidate.id === value); return staff ? `${staff.firstName} ${staff.lastName}` : (isLoading ? 'Loading staff...' : 'Select staff member'); }}</SelectValue>
              </SelectTrigger>
              <SelectContent className={FRONTDESK_SELECT_CONTENT_CLASS}>
                {staffList.map((staff) => (
                  <SelectItem key={staff.id} value={staff.id} className="focus:bg-white/[0.08] focus:text-white">
                    {staff.firstName} {staff.lastName}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </FrontDeskModalField>

          <FrontDeskModalField label="Reason" required>
            <Input
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="E.g. Approved by GM, Company to pay, etc."
              className={FRONTDESK_INPUT_CLASS}
            />
          </FrontDeskModalField>
        </div>

        <DialogFooter className="border-t border-white/[0.08] bg-[#080e1c] px-6 py-4 gap-2 sm:justify-end">
          <Button
            variant="outline"
            type="button"
            onClick={onClose}
            className="h-10 rounded-xl border-white/[0.12] bg-white/[0.04] text-slate-200 hover:bg-white/[0.08] hover:text-white"
          >
            Cancel
          </Button>
          <Button
            type="button"
            onClick={handleConfirm}
            disabled={!acknowledgedByStaffId || !reason.trim()}
            className="h-10 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold shadow-lg shadow-amber-950/40"
          >
            Authorize Bypass
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
