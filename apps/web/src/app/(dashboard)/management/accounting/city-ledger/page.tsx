import GeneralManagerAccountingDomain from '@/components/accounting/GeneralManagerAccountingDomain';
import { GeneralManagerAccountingShell } from '@/components/accounting/GeneralManagerAccountingShell';
import { auth } from '@/lib/auth';
import { requireModuleAccess } from '@/lib/auth/module-access';
import { redirect } from 'next/navigation';

export default async function GeneralManagerCityLedgerPage() {
  const session = await auth();
  if (!session?.user) redirect('/login');
  try {
    await requireModuleAccess(session.user.id, 'MODULE_CORPORATE', session.user.propertyId);
  } catch {
    redirect('/management');
  }
  return <GeneralManagerAccountingShell section="City ledger"><GeneralManagerAccountingDomain domain="city-ledger" /></GeneralManagerAccountingShell>;
}
