export type DateLikeInput =
  | string
  | number
  | Date
  | { seconds?: number; _seconds?: number; toDate?: () => Date }
  | null
  | undefined;

export function parseDateLike(raw: DateLikeInput): { date: Date; hasTime: boolean } | null {
  if (raw === null || raw === undefined || raw === '') return null;
  if (raw instanceof Date) {
    return Number.isNaN(raw.getTime()) ? null : { date: raw, hasTime: true };
  }
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    const ms = raw < 1e12 && raw > 0 ? raw * 1000 : raw;
    const d = new Date(ms);
    return Number.isNaN(d.getTime()) ? null : { date: d, hasTime: true };
  }
  if (typeof raw === 'object') {
    const obj = raw as { seconds?: number; _seconds?: number; toDate?: () => Date };
    if (typeof obj.toDate === 'function') {
      try {
        const d = obj.toDate();
        if (d instanceof Date && !Number.isNaN(d.getTime())) {
          return { date: d, hasTime: true };
        }
      } catch {
        // Fall through
      }
    }
    const secs = Number(obj.seconds ?? obj._seconds);
    if (Number.isFinite(secs) && secs > 0) {
      const d = new Date(secs * 1000);
      return Number.isNaN(d.getTime()) ? null : { date: d, hasTime: true };
    }
    return null;
  }
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return null;
    if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
      const [y, m, d] = trimmed.split('-').map(Number);
      const now = new Date();
      const dt = new Date(y, m - 1, d, 0, 0, 0, 0);
      if (Number.isNaN(dt.getTime())) return null;
      // If releaseDate matches today's local date and no timestamp exists, anchor slightly in the past of today
      if (
        dt.getFullYear() === now.getFullYear() &&
        dt.getMonth() === now.getMonth() &&
        dt.getDate() === now.getDate()
      ) {
        return { date: now, hasTime: false };
      }
      return { date: dt, hasTime: false };
    }
    const parsed = new Date(trimmed);
    if (!Number.isNaN(parsed.getTime())) {
      return { date: parsed, hasTime: true };
    }
  }
  return null;
}

/**
 * Picks the most accurate date: prefers exact timestamp (`primaryDate`, e.g. createdAt)
 * unless `fallbackDate` (e.g. a manually edited YYYY-MM-DD releaseDate) is on a different
 * calendar day from `primaryDate`.
 */
export function resolveBestReleaseDate(
  primaryDate?: DateLikeInput,
  fallbackDate?: DateLikeInput
): { date: Date; hasTime: boolean } | null {
  const primary = parseDateLike(primaryDate);
  const fallback = parseDateLike(fallbackDate);

  if (primary && fallback && !fallback.hasTime) {
    const pDay = `${primary.date.getFullYear()}-${primary.date.getMonth()}-${primary.date.getDate()}`;
    const fDay = `${fallback.date.getFullYear()}-${fallback.date.getMonth()}-${fallback.date.getDate()}`;
    if (pDay !== fDay) {
      return fallback;
    }
    return primary;
  }

  return primary || fallback || null;
}

export function formatTimeAgo(
  primaryDate?: DateLikeInput,
  fallbackDate?: DateLikeInput
): string {
  const resolved = resolveBestReleaseDate(primaryDate, fallbackDate);
  if (!resolved) return '';

  const nowMs = Date.now();
  const diffMs = Math.max(0, nowMs - resolved.date.getTime());
  const seconds = Math.floor(diffMs / 1000);

  if (seconds < 60) {
    return 'just now';
  }
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) {
    return minutes === 1 ? '1 minute ago' : `${minutes} minutes ago`;
  }
  const hours = Math.floor(minutes / 60);
  if (hours < 24) {
    return hours === 1 ? '1 hour ago' : `${hours} hours ago`;
  }
  const days = Math.floor(hours / 24);
  if (days < 30) {
    return days === 1 ? '1 day ago' : `${days} days ago`;
  }
  const months = Math.floor(days / 30);
  if (months < 12) {
    return months === 1 ? '1 month ago' : `${months} months ago`;
  }
  const years = Math.floor(days / 365);
  return years <= 1 ? '1 year ago' : `${years} years ago`;
}

export function formatReleasedAgo(
  primaryDate?: DateLikeInput,
  fallbackDate?: DateLikeInput
): string {
  const ago = formatTimeAgo(primaryDate, fallbackDate);
  if (!ago) return '';
  return `Released ${ago}`;
}
