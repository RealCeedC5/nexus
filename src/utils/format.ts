import { formatMetric, METRICS, type MetricKey } from '../engine';

export const fmtInt = (n: number) => (Number.isFinite(n) ? Math.round(n).toLocaleString('en-US') : '—');
export const fmtMoney = (n: number) => formatMetric(n, 'money');
export const fmtPct = (n: number, digits = 0) => (Number.isFinite(n) ? `${(n * 100).toFixed(digits)}%` : '—');
export const fmtMetric = (key: MetricKey, v: number) => formatMetric(v, METRICS[key].format);
export const fmtMin = (n: number) => (Number.isFinite(n) ? `${n.toFixed(1)} min` : '—');
export function fmtSigned(n: number, digits = 1): string {
  if (!Number.isFinite(n)) return '—';
  if (Math.abs(n) < 0.5 * 10 ** -digits) n = 0;
  const s = n.toFixed(digits);
  return n > 0 ? `+${s}` : s.replace('-', '−');
}
