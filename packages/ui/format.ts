/**
 * Display formatting.
 *
 * CLAUDE.md §6.1: all money is integer micros, and formatting happens ONCE, in
 * this package. A `toFixed(2)` anywhere else is a bug — it is how a currency
 * ends up rendered three different ways on one screen.
 */

export function formatMicros(micros: number, currency = "USD", locale = "en-US"): string {
  return new Intl.NumberFormat(locale, {
    style: "currency",
    currency,
    // Cents matter on a $3.40 run and are noise on a $6,300 month.
    minimumFractionDigits: Math.abs(micros) < 100_000_000 ? 2 : 0,
    maximumFractionDigits: Math.abs(micros) < 100_000_000 ? 2 : 0,
  }).format(micros / 1_000_000);
}

/** Whole-unit money for headline prices and axis ticks. */
export function formatMicrosShort(micros: number, currency = "USD", locale = "en-US"): string {
  return new Intl.NumberFormat(locale, { style: "currency", currency, maximumFractionDigits: 0 }).format(micros / 1_000_000);
}

export function formatCents(cents: number, currency = "USD", locale = "en-US"): string {
  return new Intl.NumberFormat(locale, { style: "currency", currency }).format(cents / 100);
}

export function formatCount(n: number, locale = "en-GB"): string {
  return new Intl.NumberFormat(locale).format(n);
}

export function formatRatio(ratio: number): string {
  return `${(ratio * 100).toFixed(ratio < 0.1 ? 2 : 1)}%`;
}

/** `1 Aug 2026, 09:42 UTC`. Named zone, because a bare time invites the reader to assume theirs. */
export function formatInstant(iso: string): string {
  const text = new Date(iso).toLocaleString("en-GB", {
    day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "UTC",
  });
  return `${text} UTC`;
}

/** Relative time that degrades honestly rather than claiming freshness. */
export function formatAge(iso: string, now: Date = new Date()): string {
  const seconds = Math.max(0, Math.floor((now.getTime() - new Date(iso).getTime()) / 1000));
  if (seconds < 45) return "just now";
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m ago`;
  if (seconds < 86_400) return `${Math.floor(seconds / 3600)}h ago`;
  return `${Math.floor(seconds / 86_400)}d ago`;
}

export function formatDuration(ms: number): string {
  if (ms < 1000) return `${Math.round(ms)}ms`;
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)}s`;
  return `${Math.floor(ms / 60_000)}m ${Math.round((ms % 60_000) / 1000)}s`;
}
