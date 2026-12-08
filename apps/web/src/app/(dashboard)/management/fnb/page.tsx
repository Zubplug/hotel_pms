import FnbDashboardClient from '@/app/(fnb)/fnb/dashboard/client';
import { auth } from '@/lib/auth';
import { requireModuleAccess } from '@/lib/auth/module-access';
import { redirect } from 'next/navigation';

export default async function GeneralManagerFnbPage() {
  const session = await auth();
  if (!session?.user) redirect('/login');
  try {
    await requireModuleAccess(session.user.id, 'MODULE_ADVANCED_FNB', session.user.propertyId);
  } catch {
    redirect('/management');
  }
  return <FnbDashboardClient />;
}
