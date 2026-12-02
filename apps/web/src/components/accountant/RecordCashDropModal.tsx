'use client';

import React, { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import * as z from 'zod';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { ArrowDownToLine, Loader2, Plus } from 'lucide-react';

import { Dialog, DialogContent, DialogTrigger } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import {
  CASH_DIALOG_CLASS,
  CASH_FIELD_INPUT_CLASS,
  CASH_FIELD_TEXTAREA_CLASS,
  CASH_SELECT_CONTENT_CLASS,
  CASH_SELECT_TRIGGER_CLASS,
  CashModalCallout,
  CashModalHeader,
} from '@/components/cash-management/cash-modal-shell';
import { cn } from '@/lib/utils';

const formSchema = z.object({
  amount: z.coerce.number().positive({ message: 'Amount must be a positive number' }),
  drawerId: z.string().min(1, { message: 'Drawer is required' }),
  notes: z.string().optional(),
});

type FormValues = z.infer<typeof formSchema>;

interface PosSession {
  id: string;
  outlet?: { name: string } | null;
  primaryOperator?: { firstName: string; lastName: string } | null;
}

interface FrontdeskSession {
  id: string;
  shiftReference: string;
  staff?: { firstName: string; lastName: string } | null;
}

interface RecordCashDropModalProps {
  posSessions: PosSession[];
  frontdeskSessions: FrontdeskSession[];
}

export function RecordCashDropModal({
  posSessions,
  frontdeskSessions,
}: RecordCashDropModalProps) {
  const [open, setOpen] = useState(false);
  const router = useRouter();

  const form = useForm<FormValues>({
    resolver: zodResolver(formSchema),
    defaultValues: {
      amount: 0,
      drawerId: '',
      notes: '',
    },
  });

  const onSubmit = async (values: FormValues) => {
    try {
      const operationId = crypto.randomUUID();
      const response = await fetch('/api/v1/accountant/cash-bank/drop', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...values, operationId }),
      });

      if (!response.ok) {
        const errorData = await response.json().catch(() => null);
        throw new Error(errorData?.error || 'Failed to record cash drop');
      }

      toast.success('Cash drop recorded successfully');
      setOpen(false);
      form.reset();
      router.refresh();
    } catch (error: unknown) {
      toast.error(
        error instanceof Error ? error.message : 'An unexpected error occurred'
      );
    }
  };

  return (
    <Dialog open={open} onOpenChange={(next) => !form.formState.isSubmitting && setOpen(next)}>
      <DialogTrigger>
        <Button
          size="sm"
          className="h-9 gap-2 rounded-xl border border-emerald-400/30 bg-emerald-600 px-3.5 text-xs font-semibold text-white shadow-[0_8px_20px_rgba(16,185,129,0.28)] hover:bg-emerald-500"
        >
          <Plus className="h-4 w-4" />
          Record Cash Drop
        </Button>
      </DialogTrigger>
      <DialogContent showCloseButton={false} className={cn(CASH_DIALOG_CLASS, 'sm:max-w-[460px]')}>
        <CashModalHeader
          icon={<ArrowDownToLine className="h-5 w-5" />}
          eyebrow="Safe Custody Sweep"
          title="Record Cash Drop"
          subtitle="Move counted cash from an open POS or Front Desk till into the General Cashier Safe."
          tone="emerald"
          onClose={() => !form.formState.isSubmitting && setOpen(false)}
        />
        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)}>
            <div className="space-y-4 px-6 py-5">
              <CashModalCallout tone="info">
                Posts directly to the drawer&apos;s active business date and feeds into the bank deposit pipeline.
              </CashModalCallout>

              <FormField
                control={form.control}
                name="drawerId"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel className="text-[11px] font-bold uppercase tracking-[0.12em] text-slate-300">
                      Source Drawer <span className="text-rose-400">*</span>
                    </FormLabel>
                    <Select onValueChange={field.onChange} defaultValue={field.value}>
                      <FormControl>
                        <SelectTrigger className={CASH_SELECT_TRIGGER_CLASS}>
                          <SelectValue placeholder="Select an active drawer" />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent className={CASH_SELECT_CONTENT_CLASS}>
                        {posSessions.map((session) => (
                          <SelectItem
                            key={`POS:${session.id}`}
                            value={`POS:${session.id}`}
                            className="focus:bg-white/[0.08] focus:text-white"
                          >
                            POS · {session.outlet?.name || 'Unknown'} ·{' '}
                            {session.id.substring(0, 8)}
                          </SelectItem>
                        ))}
                        {frontdeskSessions.map((session) => (
                          <SelectItem
                            key={`FRONT_DESK:${session.id}`}
                            value={`FRONT_DESK:${session.id}`}
                            className="focus:bg-white/[0.08] focus:text-white"
                          >
                            Front Desk · {session.shiftReference} ·{' '}
                            {session.staff
                              ? `${session.staff.firstName} ${session.staff.lastName}`
                              : 'Unassigned'}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <FormMessage className="text-xs text-rose-300" />
                  </FormItem>
                )}
              />

              <FormField
                control={form.control}
                name="amount"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel className="text-[11px] font-bold uppercase tracking-[0.12em] text-slate-300">
                      Counted Cash Amount (₦) <span className="text-rose-400">*</span>
                    </FormLabel>
                    <FormControl>
                      <Input
                        type="number"
                        step="0.01"
                        className={cn(CASH_FIELD_INPUT_CLASS, 'font-bold tabular-nums')}
                        placeholder="0.00"
                        {...field}
                      />
                    </FormControl>
                    <FormMessage className="text-xs text-rose-300" />
                  </FormItem>
                )}
              />

              <FormField
                control={form.control}
                name="notes"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel className="text-[11px] font-bold uppercase tracking-[0.12em] text-slate-300">
                      Custody Notes <span className="font-normal text-slate-500">(Optional)</span>
                    </FormLabel>
                    <FormControl>
                      <Textarea
                        className={CASH_FIELD_TEXTAREA_CLASS}
                        placeholder="Bag seal reference or denomination count notes..."
                        rows={2}
                        {...field}
                      />
                    </FormControl>
                    <FormMessage className="text-xs text-rose-300" />
                  </FormItem>
                )}
              />
            </div>

            <div className="flex items-center justify-end gap-2.5 border-t border-white/[0.08] bg-[#0a101d] px-6 py-4">
              <button
                type="button"
                onClick={() => setOpen(false)}
                disabled={form.formState.isSubmitting}
                className="inline-flex h-10 items-center justify-center rounded-xl border border-white/[0.1] bg-white/[0.04] px-4 text-xs font-semibold text-slate-300 transition hover:bg-white/[0.09] hover:text-white"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={form.formState.isSubmitting}
                className="inline-flex h-10 items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 text-xs font-semibold text-white shadow-[0_8px_20px_rgba(16,185,129,0.28)] transition hover:bg-emerald-500 disabled:opacity-50"
              >
                {form.formState.isSubmitting && <Loader2 className="h-4 w-4 animate-spin" />}
                {form.formState.isSubmitting ? 'Recording…' : 'Record Drop'}
              </button>
            </div>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  );
}
