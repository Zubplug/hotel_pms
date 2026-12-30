import { toast } from 'sonner';
import { HardwareBridge } from '@/lib/desktop/HardwareBridge';
import { loadTerminalHardwareConfig } from '@/lib/spa/terminal-hardware';

function assertDesktopPrinterAvailable(): boolean {
  if (!HardwareBridge.isAvailable()) {
    toast.error('Terminal thermal printer bridge is unavailable. Check Hardware Settings.');
    return false;
  }
  return true;
}

export async function printSpaAppointmentSlip(
  appointment: {
    id: string;
    appointmentNumber?: string | null;
    customerName?: string | null;
    customerPhone?: string | null;
    status?: string | null;
    paymentStatus?: string | null;
    scheduledStart?: string | null;
    scheduledEnd?: string | null;
    roomNumber?: string | null;
    roomNumberSnapshot?: string | null;
    deliveryMode?: string | null;
    deliveryAddress?: string | null;
    deliveryFee?: number | null;
    notes?: string | null;
    items?: Array<{
      serviceNameSnapshot?: string | null;
      service?: { name?: string | null; price?: number | null } | null;
      unitPrice?: number | null;
      price?: number | null;
      equipmentFee?: number | null;
      therapist?: { displayName?: string | null } | null;
      room?: { name?: string | null } | null;
    }>;
  },
  options: { isDesktopMode: boolean; branchName?: string | null },
): Promise<boolean> {
  const hw = loadTerminalHardwareConfig().printer;
  const items = (appointment.items ?? []).map((it) => {
    const unit = Number(it.unitPrice ?? it.price ?? it.service?.price ?? 0);
    const eq = Number(it.equipmentFee ?? 0);
    const mods: string[] = [];
    if (it.therapist?.displayName) mods.push(`Staff: ${it.therapist.displayName}`);
    if (it.room?.name) mods.push(`Room: ${it.room.name}`);
    if (eq > 0) mods.push(`Equipment: +${eq}`);
    return {
      name: it.serviceNameSnapshot || it.service?.name || 'Spa Service',
      quantity: 1,
      unitPrice: unit + eq,
      total: unit + eq,
      modifiers: mods.length > 0 ? mods : undefined,
    };
  });

  const subtotal = items.reduce((sum, i) => sum + i.total, 0);
  const deliveryFee = Number(appointment.deliveryFee ?? 0);
  const total = subtotal + deliveryFee;

  if (options.isDesktopMode) {
    if (!assertDesktopPrinterAvailable()) return false;
    try {
      await HardwareBridge.printReceipt({
        orderNumber: appointment.appointmentNumber || `APT-${appointment.id.slice(-8).toUpperCase()}`,
        tableNumber: appointment.roomNumberSnapshot || appointment.roomNumber || undefined,
        items:
          items.length > 0
            ? items
            : [{ name: 'Appointment Booking', quantity: 1, unitPrice: total, total }],
        subtotal,
        taxAmount: 0,
        serviceCharge: deliveryFee > 0 ? deliveryFee : 0,
        total,
        paymentMethod: appointment.paymentStatus || appointment.status || 'BOOKED',
        currency: 'NGN',
        serverName: appointment.customerName || 'Guest',
        outletName: options.branchName ? `${options.branchName} · Booking Slip` : 'Spa Booking Slip',
        propertyName: options.branchName || undefined,
        propertyAddress: appointment.deliveryAddress || undefined,
        printedAt: new Date().toISOString(),
      });
      toast.success(`Booking slip sent to thermal printer (${hw.paperWidth})`);
      return true;
    } catch (err: any) {
      toast.error(err?.message || 'Failed to print booking slip on terminal printer');
      return false;
    }
  }

  window.print();
  return true;
}

export async function printSpaGiftCardVoucher(
  card: {
    code: string;
    amount: number;
    remainingBalance: number;
    currency?: string | null;
    recipientName?: string | null;
    senderName?: string | null;
    locationName?: string | null;
    status?: string | null;
  },
  options: {
    isDesktopMode: boolean;
    appliedAmount?: number;
    redemptionRef?: string | null;
  },
): Promise<boolean> {
  const hw = loadTerminalHardwareConfig().printer;
  const applied = Number(options.appliedAmount ?? 0);
  const isRedemption = applied > 0;
  const currency = (card.currency || 'NGN').toUpperCase();

  if (options.isDesktopMode) {
    if (!assertDesktopPrinterAvailable()) return false;
    try {
      await HardwareBridge.printReceipt({
        orderNumber: options.redemptionRef || card.code,
        tableNumber: card.code,
        items: [
          {
            name: isRedemption
              ? `E-Gift Card Redeemed (${card.code})`
              : `E-Gift Card Voucher (${card.code})`,
            quantity: 1,
            unitPrice: isRedemption ? applied : Number(card.remainingBalance || card.amount || 0),
            total: isRedemption ? applied : Number(card.remainingBalance || card.amount || 0),
            modifiers: [
              card.recipientName ? `To: ${card.recipientName}` : '',
              card.senderName ? `From: ${card.senderName}` : '',
              `Face Value: ${currency} ${Number(card.amount || 0).toLocaleString()}`,
              `Remaining Balance: ${currency} ${Number(card.remainingBalance || 0).toLocaleString()}`,
            ].filter(Boolean),
          },
        ],
        subtotal: isRedemption ? applied : Number(card.remainingBalance || card.amount || 0),
        taxAmount: 0,
        total: isRedemption ? applied : Number(card.remainingBalance || card.amount || 0),
        paymentMethod: isRedemption ? 'GIFT_CARD_REDEEM' : card.status || 'ACTIVE',
        currency,
        serverName: card.recipientName || 'Guest',
        outletName: card.locationName ? `${card.locationName} · Gift Card` : 'Spa E-Gift Card',
        propertyName: card.locationName || undefined,
        printedAt: new Date().toISOString(),
      });
      toast.success(`Gift card voucher sent to thermal printer (${hw.paperWidth})`);
      return true;
    } catch (err: any) {
      toast.error(err?.message || 'Failed to print gift card voucher on terminal printer');
      return false;
    }
  }

  window.print();
  return true;
}

export async function printSpaShiftZReading(
  shift: {
    id?: string;
    cashierName?: string | null;
    businessDate?: string | null;
    status?: string | null;
    ordersCount?: number | null;
    grossSales?: number | null;
    netSales?: number | null;
    cashSales?: number | null;
    cardSales?: number | null;
    bankTransferSales?: number | null;
    roomCharges?: number | null;
    expectedCash?: number | null;
    actualCash?: number | null;
    declaredCash?: number | null;
    variance?: number | null;
    totalDiscounts?: number | null;
    currency?: string | null;
    paymentSummary?: Array<{ method: string; amount: number }>;
  },
  options: { isDesktopMode: boolean; reportTitle?: string },
): Promise<boolean> {
  if (options.isDesktopMode) {
    if (!assertDesktopPrinterAvailable()) return false;
    try {
      await HardwareBridge.printShiftReport({
        staffName: shift.cashierName || 'Spa Cashier',
        ordersCount: Number(shift.ordersCount ?? 0),
        grossSales: Number(shift.grossSales ?? 0),
        netSales: Number(shift.netSales ?? shift.grossSales ?? 0),
        cashSales: Number(shift.cashSales ?? 0),
        cardSales: Number(shift.cardSales ?? 0),
        bankTransferSales: Number(shift.bankTransferSales ?? 0),
        roomCharges: Number(shift.roomCharges ?? 0),
        totalDiscounts: Number(shift.totalDiscounts ?? 0),
        currency: shift.currency || 'NGN',
        printedAt: new Date().toISOString(),
        shiftReference: shift.businessDate || shift.id || null,
        expectedCash: Number(shift.expectedCash ?? 0),
        declaredCash:
          shift.declaredCash != null
            ? Number(shift.declaredCash)
            : shift.actualCash != null
              ? Number(shift.actualCash)
              : null,
        variance: shift.variance != null ? Number(shift.variance) : null,
        reportTitle: options.reportTitle || 'SPA Z-READING / SHIFT APPROVAL',
        paymentSummary: shift.paymentSummary,
      });
      toast.success('Shift slip sent to terminal thermal printer');
      return true;
    } catch (err: any) {
      toast.error(err?.message || 'Failed to print shift slip on terminal printer');
      return false;
    }
  }

  window.print();
  return true;
}
