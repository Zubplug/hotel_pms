'use client';

import { useState } from 'react';
import { format, isPast, isFuture, isWithinInterval, differenceInDays } from 'date-fns';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Edit, KeySquare, History, User, ShieldCheck, ShieldOff, Clock, CreditCard, ChevronDown, ChevronUp, CheckCircle2, CalendarDays, Fingerprint, Wifi } from 'lucide-react';
import { RetryKeyCardButton } from '@/components/reservations/RetryKeyCardButton';
import { cn } from '@/lib/utils';
import { useGuestAccessMode } from './useGuestAccessMode';

function getCredentialStatusConfig(cred: any) {
  const now = new Date();
  const validFrom = new Date(cred.validFrom);
  const validUntil = new Date(cred.validUntil);

  if (cred.status === 'REVOKED') return { label: 'Revoked', color: 'bg-rose-500/15 text-rose-300 border-rose-400/25', dot: 'bg-rose-400', icon: ShieldOff };
  if (cred.status === 'EXPIRED' || isPast(validUntil)) return { label: 'Expired', color: 'bg-white/[0.05] text-slate-400 border-white/[0.1]', dot: 'bg-slate-400', icon: Clock };
  if (cred.status === 'PENDING' || isFuture(validFrom)) return { label: 'Pending', color: 'bg-amber-500/15 text-amber-300 border-amber-400/25', dot: 'bg-amber-400', icon: Clock };
  if (isWithinInterval(now, { start: validFrom, end: validUntil })) return { label: 'Active', color: 'bg-emerald-500/15 text-emerald-300 border-emerald-400/25', dot: 'bg-emerald-400', icon: ShieldCheck };
  return { label: cred.status, color: 'bg-white/[0.05] text-slate-300 border-white/[0.1]', dot: 'bg-slate-400', icon: CreditCard };
}

function getCredentialTypeIcon(type: string) {
  switch (type?.toLowerCase()) {
    case 'rfid': return CreditCard;
    case 'nfc': return Wifi;
    default: return KeySquare;
  }
}

function getOperationStatusColor(status: string) {
  switch (status) {
    case 'SUCCESS':
    case 'COMPLETED':
    case 'ACTIVE': return 'text-emerald-300';
    case 'FAILED': return 'text-rose-300';
    case 'WAITING_FOR_CARD':
    case 'ENCODING':
    case 'CARD_DETECTED':
    case 'DISPATCHING': return 'text-amber-300';
    default: return 'text-slate-400';
  }
}

function getOperationLabel(op: string) {
  const map: Record<string, string> = {
    CREATE_CREDENTIAL: 'Create Credential',
    ENCODE_CARD: 'Encode Card',
    VERIFY_CARD: 'Verify Card',
    REVOKE_CREDENTIAL: 'Revoke Card',
    READ_CARD: 'Read Card',
  };
  return map[op] || op;
}

function shouldShowCardRetry(credentials: unknown[], operations: unknown[]) {
  const hasActiveCredential = credentials.some((credential) => {
    if (!credential || typeof credential !== 'object') return false;
    const cred = credential as Record<string, unknown>;
    return cred.status === 'ACTIVE' && new Date(String(cred.validUntil)).getTime() > Date.now();
  });
  const encodingInProgress = operations.some((operation) => {
    if (!operation || typeof operation !== 'object') return false;
    const op = operation as Record<string, unknown>;
    return op.operation === 'ENCODE_CARD'
      && ['QUEUED', 'DISPATCHING', 'WAITING_FOR_CARD', 'CARD_DETECTED', 'ENCODING'].includes(String(op.status));
  });
  const latestEncode = operations
    .filter((operation): operation is Record<string, unknown> => {
      if (!operation || typeof operation !== 'object') return false;
      return (operation as Record<string, unknown>).operation === 'ENCODE_CARD';
    })
    .sort((left, right) => new Date(String(right.requestedAt || 0)).getTime() - new Date(String(left.requestedAt || 0)).getTime())[0];
  const latestEncodeFailed = latestEncode && ['FAILED', 'ERROR'].includes(String(latestEncode.status));
  return (!hasActiveCredential || latestEncodeFailed) && !encodingInProgress;
}

function CredentialCard({ cred, reservation }: { cred: any; reservation: any }) {
  const config = getCredentialStatusConfig(cred);
  const TypeIcon = getCredentialTypeIcon(cred.credentialType);
  const StatusIcon = config.icon;

  const validUntil = new Date(cred.validUntil);
  const validFrom = new Date(cred.validFrom);
  const daysLeft = differenceInDays(validUntil, new Date());
  const isActive = config.label === 'Active';
  const isExpiringSoon = isActive && daysLeft <= 1;
  const isExpired = config.label === 'Expired';

  return (
    <>
      <div className={cn(
        'border rounded-2xl p-5 space-y-4 transition-all duration-300 relative overflow-hidden',
        isActive ? 'border-emerald-400/30 bg-emerald-500/[0.07]' : isExpired ? 'border-white/[0.08] opacity-75 bg-[#060b16]' : cred.status === 'REVOKED' ? 'border-rose-400/25 opacity-75 bg-rose-500/[0.05]' : 'border-white/[0.08] bg-[#060b16]'
      )}>
        {isActive && (
          <div className="absolute top-0 right-0 w-32 h-32 bg-emerald-500/10 rounded-bl-full -mr-16 -mt-16 pointer-events-none" />
        )}
        
        {/* Header row */}
        <div className="flex items-start justify-between gap-3 relative z-10">
          <div className="flex items-center gap-3">
            <div className={cn(
              'p-3 rounded-xl border',
              isActive ? 'bg-emerald-500/15 border-emerald-400/25 text-emerald-300' : 'bg-white/[0.05] border-white/[0.08] text-slate-400'
            )}>
              <TypeIcon className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <p className="font-bold text-white capitalize text-base sm:text-lg tracking-tight">{cred.credentialType?.toUpperCase() || 'KEY'} Card</p>
                <Badge variant="outline" className={cn('px-2.5 py-0.5 rounded-full font-semibold border', config.color)}>
                  <span className={cn('w-1.5 h-1.5 rounded-full mr-1.5', config.dot)} />
                  {config.label}
                </Badge>
              </div>
              <p className="text-xs font-medium text-slate-400 mt-0.5">ID: <span className="font-mono text-slate-300">{cred.id.slice(0, 8).toUpperCase()}</span></p>
            </div>
          </div>
          <StatusIcon className={cn('w-5 h-5 shrink-0 mt-1', isActive ? 'text-emerald-400' : 'text-slate-500')} />
        </div>

        {/* Validity bar */}
        {isActive && (
          <div className="bg-[#060b16] rounded-xl p-3 border border-emerald-400/20 relative z-10 flex flex-wrap justify-between gap-2 text-xs sm:text-sm font-medium">
            <span className="text-slate-300">Valid from {format(validFrom, 'MMM d, yyyy')}</span>
            <span className={cn(isExpiringSoon ? 'text-amber-300 font-bold' : 'text-emerald-300')}>
              {isExpiringSoon ? `Expires in ${daysLeft === 0 ? 'less than a day' : `${daysLeft} day${daysLeft !== 1 ? 's' : ''}`}` : `Expires ${format(validUntil, 'MMM d, yyyy')}`}
            </span>
          </div>
        )}

        {/* Grid of details */}
        <div className="grid grid-cols-2 gap-4 text-sm relative z-10 bg-[#060b16]/90 p-4 rounded-xl border border-white/[0.06]">
          <div>
            <p className="text-[11px] font-bold text-slate-400 uppercase tracking-wider flex items-center gap-1.5 mb-1">
              <CalendarDays className="w-3.5 h-3.5 text-slate-500" /> Valid From
            </p>
            <p className="font-semibold text-slate-100">{format(validFrom, 'MMM d, yyyy p')}</p>
          </div>
          <div>
            <p className="text-[11px] font-bold text-slate-400 uppercase tracking-wider flex items-center gap-1.5 mb-1">
              <CalendarDays className="w-3.5 h-3.5 text-slate-500" /> Valid Until
            </p>
            <p className={cn('font-semibold', isExpiringSoon ? 'text-amber-300' : 'text-slate-100')}>{format(validUntil, 'MMM d, yyyy p')}</p>
          </div>
          {cred.issuedAt && (
            <div>
              <p className="text-[11px] font-bold text-slate-400 uppercase tracking-wider flex items-center gap-1.5 mb-1">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" /> Issued At
              </p>
              <p className="font-semibold text-slate-100">{format(new Date(cred.issuedAt), 'MMM d, yyyy p')}</p>
            </div>
          )}
          {cred.revokedAt && (
            <div>
              <p className="text-[11px] font-bold text-slate-400 uppercase tracking-wider flex items-center gap-1.5 mb-1">
                <ShieldOff className="w-3.5 h-3.5 text-rose-400" /> Revoked At
              </p>
              <p className="font-semibold text-rose-300">{format(new Date(cred.revokedAt), 'MMM d, yyyy p')}</p>
            </div>
          )}
          {cred.cardSerialNumber && (
            <div className="col-span-2 pt-2 border-t border-white/[0.06] mt-1">
              <p className="text-[11px] font-bold text-slate-400 uppercase tracking-wider flex items-center gap-1.5 mb-1">
                <Fingerprint className="w-3.5 h-3.5 text-indigo-300" /> Card Serial Number
              </p>
              <p className="font-mono text-xs sm:text-sm font-bold text-[#F3DDA8] tracking-wider bg-white/[0.05] border border-[#E5C17B]/25 px-2.5 py-1 rounded inline-block">{cred.cardSerialNumber}</p>
            </div>
          )}
        </div>

      </div>
    </>
  );
}

function OperationRow({ op }: { op: any }) {
  const statusColor = getOperationStatusColor(op.status);
  const responseData = op.command?.responseData as Record<string, any> | null;
  const dotBg = statusColor.includes('emerald') ? 'bg-emerald-400' : statusColor.includes('rose') ? 'bg-rose-400' : statusColor.includes('amber') ? 'bg-amber-400' : 'bg-slate-500';
  const badgeStyle = statusColor.includes('emerald')
    ? 'bg-emerald-500/15 text-emerald-300 border-emerald-400/25'
    : statusColor.includes('rose')
    ? 'bg-rose-500/15 text-rose-300 border-rose-400/25'
    : statusColor.includes('amber')
    ? 'bg-amber-500/15 text-amber-300 border-amber-400/25'
    : 'bg-white/[0.06] text-slate-300 border-white/[0.1]';

  return (
    <div className="flex items-start gap-4 py-3.5 border-b border-white/[0.06] last:border-0 hover:bg-white/[0.03] transition-colors px-3 rounded-xl">
      <div className={cn('w-2.5 h-2.5 rounded-full mt-1.5 shrink-0 shadow-sm', dotBg)} />
      <div className="flex-1 min-w-0">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <p className="text-sm font-semibold text-white tracking-tight">{getOperationLabel(op.operation)}</p>
          <p className="text-xs font-mono text-slate-400">{format(new Date(op.requestedAt), 'MMM d, HH:mm:ss')}</p>
        </div>
        <div className="flex items-center gap-2 mt-1.5 flex-wrap">
          <Badge variant="outline" className={cn('text-[10px] uppercase font-bold px-2 py-0.5', badgeStyle)}>
            {op.status}
          </Badge>
          {op.errorMessage && (
            <span className="text-xs font-medium text-rose-300 truncate bg-rose-500/10 border border-rose-400/20 px-2.5 py-0.5 rounded-full">— {op.errorMessage}</span>
          )}
        </div>
        {responseData && op.operation === 'READ_CARD' && (
          <div className="mt-2.5 flex flex-wrap gap-3 text-xs font-medium text-zinc-400 bg-[#14161D] border border-white/[0.08] rounded-xl p-2.5">
            {responseData.roomNo && <span className="flex items-center gap-1.5"><KeySquare className="w-3.5 h-3.5 text-slate-500" /> Room: <span className="font-bold text-white">{responseData.roomNo}</span></span>}
            {responseData.cardSnr && <span className="flex items-center gap-1.5"><Fingerprint className="w-3.5 h-3.5 text-slate-500" /> SNR: <span className="font-mono font-bold text-white">{responseData.cardSnr}</span></span>}
            {responseData.guestName && <span className="flex items-center gap-1.5"><CreditCard className="w-3.5 h-3.5 text-slate-500" /> Guest: <span className="font-bold text-white">{responseData.guestName}</span></span>}
          </div>
        )}
      </div>
    </div>
  );
}

export function FrontDeskCardInformationSection({ reservation }: { reservation: any }) {
  const [showAllOps, setShowAllOps] = useState(false);
  const { isManualKeyMode } = useGuestAccessMode(reservation.propertyId);

  const credentials = reservation.lockCredentials || [];
  const operations = reservation.lockOperations || [];
  const visibleOps = showAllOps ? operations : operations.slice(0, 5);
  const showCardRetry = shouldShowCardRetry(credentials, operations)
    && reservation.status === 'CHECKED_IN';

  if (credentials.length === 0 && operations.length === 0) {
    return (
      <Card className="rounded-2xl border border-white/[0.08] shadow-lg shadow-black/25 bg-[#111216] overflow-hidden mt-6 text-[#F8F6F0]">
        <div className="p-5 border-b border-white/[0.08] bg-white/[0.02] flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="bg-white/[0.05] border border-white/[0.08] p-2 rounded-xl">
              <KeySquare className="w-5 h-5 text-slate-300" />
            </div>
            <h3 className="text-lg font-bold text-white tracking-tight">{isManualKeyMode ? 'Room Access' : 'Key Cards'}</h3>
          </div>
        </div>
        <CardContent className="p-10">
          <div className="flex flex-col items-center text-center space-y-4">
            <div className="bg-white/[0.05] border border-white/[0.08] p-4 rounded-2xl">
              <CreditCard className="w-7 h-7 text-slate-400" />
            </div>
            <div>
              <p className="font-bold text-white text-base">{isManualKeyMode ? 'Manual room-key issuance' : 'No key cards issued'}</p>
              <p className="text-sm text-slate-400 mt-1">{isManualKeyMode ? 'This property uses physical keys. Issue or update the key at the front desk; no encoder record is required.' : 'Cards will appear here after check-in is processed.'}</p>
              {showCardRetry && (
                <RetryKeyCardButton reservation={reservation} className="mt-4 border-amber-400/30 bg-amber-500/15 text-amber-200 hover:bg-amber-500/25" />
              )}
            </div>
          </div>
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="space-y-6 mt-6">
      <Card className="rounded-2xl border border-white/[0.08] shadow-lg shadow-black/25 bg-[#111216] overflow-hidden text-[#F8F6F0]">
        <div className="p-5 border-b border-white/[0.08] bg-white/[0.02] flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="bg-cyan-500/15 border border-cyan-400/25 p-2 rounded-xl">
              <KeySquare className="w-5 h-5 text-cyan-300" />
            </div>
            <h3 className="text-lg font-bold text-white tracking-tight">{isManualKeyMode ? 'Room Access' : 'Key Cards'}</h3>
          </div>
          <Badge className="bg-cyan-500/15 border border-cyan-400/25 text-cyan-200 font-bold px-3 py-1 text-xs rounded-full">
            {isManualKeyMode ? 'Physical Key Procedure' : `${credentials.length} ${credentials.length === 1 ? 'Card' : 'Cards'} Active`}
          </Badge>
        </div>
        <CardContent className="p-5 space-y-4">
          {credentials.length > 0 ? (
            credentials.map((cred: any) => (
              <CredentialCard key={cred.id} cred={cred} reservation={reservation} />
            ))
          ) : (
            <p className="text-sm font-medium text-slate-400 text-center py-6">No credentials issued yet</p>
          )}
          {showCardRetry && (
            <div className="pt-3 border-t border-white/[0.08]">
              <RetryKeyCardButton reservation={reservation} className="w-full border-amber-400/30 bg-amber-500/15 text-amber-200 hover:bg-amber-500/25" />
            </div>
          )}
        </CardContent>
      </Card>

      {operations.length > 0 && (
        <Card className="rounded-2xl border border-white/[0.08] shadow-lg shadow-black/25 bg-[#111216] overflow-hidden text-[#F8F6F0]">
          <div className="p-5 border-b border-white/[0.08] bg-white/[0.02] flex items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="bg-white/[0.05] border border-white/[0.08] p-2 rounded-xl">
                <Clock className="w-5 h-5 text-[#E5C17B]" />
              </div>
              <h3 className="text-lg font-bold text-white tracking-tight">{isManualKeyMode ? 'Room Access Activity' : 'Hardware Activity Log'}</h3>
            </div>
            <Badge variant="outline" className="font-semibold text-slate-300 rounded-full bg-white/[0.04] border-white/[0.1]">
              {operations.length} events
            </Badge>
          </div>
          <CardContent className="p-5">
            <div className="bg-[#09090B] rounded-xl border border-white/[0.06] p-2">
              {visibleOps.map((op: any) => (
                <OperationRow key={op.id} op={op} />
              ))}
              {operations.length > 5 && (
                <Button
                  variant="ghost"
                  className="w-full mt-2 h-10 rounded-xl text-slate-300 font-semibold hover:bg-white/[0.06] hover:text-white"
                  onClick={() => setShowAllOps(!showAllOps)}
                >
                  {showAllOps ? (
                    <><ChevronUp className="w-4 h-4 mr-2" /> Show Less</>
                  ) : (
                    <><ChevronDown className="w-4 h-4 mr-2" /> Show {operations.length - 5} More Events</>
                  )}
                </Button>
              )}
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
