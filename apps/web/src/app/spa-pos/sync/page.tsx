'use client';

import { useRouter } from 'next/navigation';
import { SyncCenterPanel } from '@/components/sync/SyncCenterPanel';

export default function SpaPosSyncCenterPage() {
  const router = useRouter();
  return <SyncCenterPanel allowPosStaff onClose={() => router.push('/spa-pos')} />;
}
