/** Business timestamps use the Persian calendar and Tehran timezone in every client locale. */
export function formatBusinessTime(value?: string): string {
  if (!value) return 'ثبت نشده';
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return 'ثبت نشده';
  return new Intl.DateTimeFormat('fa-IR-u-ca-persian', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'Asia/Tehran',
  }).format(date);
}
