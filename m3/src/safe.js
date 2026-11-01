// Small pure helpers shared by blocks, seed and export. No DOM, no network.
export function safeHref(v) {
  const s = String(v ?? '').trim();
  if (/^#[\w-]*$/.test(s)) return s;
  if (/^https:\/\/[^\s"'<>]+$/i.test(s)) return s;
  if (/^mailto:[^\s"'<>]+$/i.test(s)) return s;
  return '#';
}
export function safeEmail(v) {
  const s = String(v ?? '').trim();
  return /^[^\s@"'<>]+@[^\s@"'<>]+\.[^\s@"'<>]+$/.test(s) ? s : '';
}
export function lines(v) {
  return String(v ?? '').split('\n').map(x => x.replace(/^[\s\-•*]+/, '').trim()).filter(Boolean);
}
export function clip(v, n) {
  const s = String(v ?? '').trim().replace(/\s+/g, ' ');
  return s.length > n ? s.slice(0, n - 1).trimEnd() + '…' : s;
}
