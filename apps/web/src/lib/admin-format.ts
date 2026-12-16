export type BadgeTone =
  | 'success'
  | 'warning'
  | 'destructive'
  | 'secondary'
  | 'outline';

const STATUS_VARIANT: Record<string, BadgeTone> = {
  active: 'success',
  approved: 'success',
  connected: 'success',
  completed: 'success',
  pending: 'warning',
  trial: 'warning',
  syncing: 'warning',
  under_review: 'warning',
  in_progress: 'warning',
  waiting_for_merchant: 'warning',
  waiting_for_response: 'warning',
  open: 'warning',
  new: 'warning',
  resolved: 'success',
  closed: 'secondary',
  suspended: 'destructive',
  rejected: 'destructive',
  error: 'destructive',
  past_due: 'destructive',
  expired: 'destructive',
  cancelled: 'destructive',
  disconnected: 'destructive',
  deactivated: 'destructive',
};

export function statusVariant(status: string): BadgeTone {
  return STATUS_VARIANT[status] ?? 'outline';
}

export function announcementCategoryVariant(category: string): BadgeTone {
  if (category === 'maintenance') return 'warning';
  if (category === 'feature') return 'success';
  return 'secondary';
}

export function prettyLabel(value: string): string {
  return value.replace(/_/g, ' ');
}

export function formatDateTime(iso: string | null): string {
  if (!iso) return '—';
  return new Date(iso).toLocaleString();
}

export function formatDate(iso: string | null): string {
  if (!iso) return '—';
  return new Date(iso).toLocaleDateString();
}

export function formatMoney(cents: number): string {
  return `$${(cents / 100).toFixed(0)}`;
}
