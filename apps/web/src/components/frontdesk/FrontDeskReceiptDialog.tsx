'use client';

import { Dialog, DialogContent } from '@/components/ui/dialog';
import { PaymentReceipt } from '@/components/payments/PaymentReceipt';

interface FrontDeskReceiptDialogProps {
  paymentId: string | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  localData?: any;
}

export function FrontDeskReceiptDialog({ paymentId, open, onOpenChange, localData }: FrontDeskReceiptDialogProps) {
  if (!paymentId) return null;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[820px] p-2 sm:p-4 overflow-y-auto max-h-[90vh] bg-[#0b1324] border border-white/[0.12] rounded-2xl shadow-2xl shadow-black/75">
        <PaymentReceipt 
          id={paymentId}
          localData={localData}
          onClose={() => onOpenChange(false)} 
          hideBack={false} // Keeping false allows the back button to act as a close button
        />
      </DialogContent>
    </Dialog>
  );
}
