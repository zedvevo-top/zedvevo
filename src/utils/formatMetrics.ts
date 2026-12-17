export function formatCompactMetric(value: number | undefined | null): string {
  const n = Math.max(0, Math.floor(Number(value) || 0));
  if (n >= 1_000_000) {
    return `${(n / 1_000_000).toFixed(1).replace(/\.0$/, '')}m`;
  }
  if (n >= 1_000) {
    return `${(n / 1_000).toFixed(1).replace(/\.0$/, '')}k`;
  }
  return String(n);
}

export function formatViewsMetric(value: number | undefined | null): string {
  const n = Math.max(0, Math.floor(Number(value) || 0));
  if (n >= 1_000_000) {
    return `${(n / 1_000_000).toFixed(1).replace(/\.0$/, '')}m`;
  }
  if (n >= 1_000) {
    return `${(n / 1_000).toFixed(1).replace(/\.0$/, '')}k`;
  }
  return `${n}views`;
}

export function formatFollowersMetric(value: number | undefined | null): string {
  return `${formatCompactMetric(value)} followers`;
}

export function formatLikesMetric(value: number | undefined | null): string {
  return `${formatCompactMetric(value)} likes`;
}
