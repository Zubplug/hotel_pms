export const SPA_EXPENSE_CATEGORIES = [
  { value: 'POWER_DIESEL', label: 'Power, Diesel & Generator' },
  { value: 'RENT', label: 'Rent & Service Charge' },
  { value: 'MARKETING_ADS', label: 'Marketing & Social Ads' },
  { value: 'LAUNDRY_LINEN', label: 'Laundry & Linen' },
  { value: 'REPAIRS_MAINTENANCE', label: 'Repairs & Maintenance' },
  { value: 'CLEANING_SUPPLIES', label: 'Cleaning & Hygiene Supplies' },
  { value: 'GUEST_REFRESHMENTS', label: 'Guest Refreshments' },
  { value: 'SOFTWARE_INTERNET', label: 'Software & Internet' },
  { value: 'BANK_POS_CHARGES', label: 'Bank & POS Charges' },
  { value: 'TRANSPORT_LOGISTICS', label: 'Transport & Logistics' },
  { value: 'OTHER', label: 'Other Operating Expense' },
] as const;

export type SpaExpenseCategory = (typeof SPA_EXPENSE_CATEGORIES)[number]['value'];

export const SPA_EXPENSE_STATUSES = [
  { value: 'PENDING_APPROVAL', label: 'Pending Approval' },
  { value: 'APPROVED_FOR_PAYMENT', label: 'Approved' },
  { value: 'REIMBURSED', label: 'Paid' },
  { value: 'REJECTED', label: 'Rejected' },
] as const;

export type SpaExpenseStatus = (typeof SPA_EXPENSE_STATUSES)[number]['value'];

export const SPA_EXPENSE_APPROVER_ROLES = new Set([
  'SUPER_ADMIN',
  'ORG_ADMIN',
  'GENERAL_MANAGER',
  'PROPERTY_ADMIN',
  'SPA_MANAGER',
  'ACCOUNTANT',
  'FINANCE_MANAGER',
]);

export function formatSpaExpenseCategory(category?: string | null): string {
  const key = (category || 'OTHER').toUpperCase();
  const match = SPA_EXPENSE_CATEGORIES.find((c) => c.value === key);
  return match ? match.label : key.replace(/_/g, ' ');
}

export function formatSpaExpenseStatus(status?: string | null): string {
  const key = (status || 'PENDING_APPROVAL').toUpperCase();
  const match = SPA_EXPENSE_STATUSES.find((s) => s.value === key);
  if (match) return match.label;
  if (key === 'HR_REVIEW' || key === 'ACCOUNTANT_REVIEW' || key === 'GENERAL_MANAGER_REVIEW' || key === 'SUBMITTED') {
    return 'Pending Approval';
  }
  return key.replace(/_/g, ' ');
}

export function isSpaExpensePendingStatus(status?: string | null): boolean {
  const key = (status || '').toUpperCase();
  return (
    key === 'PENDING_APPROVAL' ||
    key === 'SUBMITTED' ||
    key === 'HR_REVIEW' ||
    key === 'ACCOUNTANT_REVIEW' ||
    key === 'GENERAL_MANAGER_REVIEW'
  );
}
