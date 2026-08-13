/**
 * Display formatting. Pure functions, no React.
 *
 * Everything here returns a string an em-dash for absent values rather than "0" or
 * "null", because the domain model deliberately distinguishes "zero" from "did not
 * run" and the UI must not flatten that distinction back out.
 */

export const ABSENT = '—';

/** `1234567` → `"1.23 MB"`. Binary units, because these are file sizes. */
export function formatBytes(bytes: number | null | undefined): string {
  if (bytes == null || !Number.isFinite(bytes)) return ABSENT;
  if (bytes === 0) return '0 B';

  const units = ['B', 'KB', 'MB', 'GB'];
  const exponent = Math.min(
    Math.floor(Math.log(Math.abs(bytes)) / Math.log(1024)),
    units.length - 1,
  );
  const value = bytes / 1024 ** exponent;
  const decimals = exponent === 0 ? 0 : value < 10 ? 2 : 1;
  return `${value.toFixed(decimals)} ${units[exponent]}`;
}

/** `1871000` → `"31m 11s"`. Compact, largest-unit-first, at most two units. */
export function formatDuration(ms: number | null | undefined): string {
  if (ms == null || !Number.isFinite(ms) || ms < 0) return ABSENT;
  if (ms < 1000) return `${Math.round(ms)}ms`;

  const totalSeconds = Math.floor(ms / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  if (hours > 0) return `${hours}h ${minutes}m`;
  if (minutes > 0) return `${minutes}m ${seconds}s`;
  return `${seconds}s`;
}

/**
 * `8.401952` → `"$8.40"`. Sub-cent costs keep more precision so a $0.0043 trial does
 * not read as free.
 */
export function formatCost(usd: number | null | undefined): string {
  if (usd == null || !Number.isFinite(usd)) return ABSENT;
  if (usd === 0) return '$0.00';
  if (Math.abs(usd) < 0.01) return `$${usd.toFixed(4)}`;
  return `$${usd.toFixed(2)}`;
}

/** `10759110` → `"10.76M"`. Token counts get abbreviated; exact values go in a title. */
export function formatCompactNumber(n: number | null | undefined): string {
  if (n == null || !Number.isFinite(n)) return ABSENT;
  const abs = Math.abs(n);
  if (abs < 1000) return String(n);
  if (abs < 1_000_000) return `${(n / 1000).toFixed(abs < 10_000 ? 1 : 0)}K`;
  return `${(n / 1_000_000).toFixed(2)}M`;
}

/** Full-precision grouped number, for tooltips. */
export function formatExactNumber(n: number | null | undefined): string {
  if (n == null || !Number.isFinite(n)) return ABSENT;
  return n.toLocaleString('en-US');
}

/** `0.875` → `"87.5%"`. */
export function formatPercent(
  ratio: number | null | undefined,
  decimals = 1,
): string {
  if (ratio == null || !Number.isFinite(ratio)) return ABSENT;
  return `${(ratio * 100).toFixed(decimals)}%`;
}

/** ISO-ish absolute timestamp, second precision, no timezone noise. */
export function formatTimestamp(date: Date | null | undefined): string {
  if (!date || Number.isNaN(date.getTime())) return ABSENT;
  return date.toISOString().replace('T', ' ').replace(/\.\d+Z$/, 'Z');
}

/** Elapsed time between two instants, or `null` if either is missing. */
export function durationBetween(
  start: Date | null | undefined,
  end: Date | null | undefined,
): number | null {
  if (!start || !end) return null;
  const ms = end.getTime() - start.getTime();
  return Number.isFinite(ms) ? ms : null;
}

/** `"some_new_axis"` → `"Some new axis"`. Used for labels we have no registry entry for. */
export function humanizeSlug(slug: string): string {
  const spaced = slug.replace(/[_-]+/g, ' ').trim();
  if (spaced.length === 0) return slug;
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

/** Middle-ellipsis, so both the directory and the filename stay readable. */
export function truncateMiddle(text: string, max = 48): string {
  if (text.length <= max) return text;
  const head = Math.ceil((max - 1) / 2);
  const tail = Math.floor((max - 1) / 2);
  return `${text.slice(0, head)}…${text.slice(text.length - tail)}`;
}

/** `1` → `"1 trial"`, `3` → `"3 trials"`. */
export function pluralize(count: number, singular: string, plural?: string): string {
  return `${count} ${count === 1 ? singular : (plural ?? `${singular}s`)}`;
}
