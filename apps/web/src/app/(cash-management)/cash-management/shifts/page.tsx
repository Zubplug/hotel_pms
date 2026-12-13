import ShiftReportPage from '@/app/(dashboard)/reports/shift/page';

export default function CashManagementShiftsPage() {
  return <ShiftReportPage readOnly managementBasePath="/cash-management/shifts" />;
}
