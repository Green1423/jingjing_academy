import type { TelemetryStats } from '@/types/models';

/** Shared compact display formatters used by Hub, Study Concierge and composers. */

export function formatFileSize(bytes?: number | null, kbDecimals = 1): string {
  if (bytes == null || bytes < 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(kbDecimals)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function formatShortTime(iso: string): string {
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    const hh = String(d.getHours()).padStart(2, '0');
    const mm = String(d.getMinutes()).padStart(2, '0');
    return `${d.getMonth() + 1}/${d.getDate()} ${hh}:${mm}`;
  } catch {
    return '';
  }
}

export function formatTokens(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return String(n);
}

/** Counts belong to the session. Speed, tokens and cache refer to one model request. */
export function formatTelemetry(stats: TelemetryStats) {
  const { totalTokens, tokensPerSec, cacheHitPct, contextUsagePct, usageStep, stepCount } = stats;
  const measured = totalTokens > 0;
  const pct = Math.max(0, Math.min(100, contextUsagePct));
  const previous = usageStep != null && usageStep < stepCount;
  return {
    pct,
    speed: measured && tokensPerSec > 0 ? `${tokensPerSec < 1 ? '<1' : Math.round(tokensPerSec)} tok/s` : '— tok/s',
    tokens: measured ? `${previous ? '第 ' + usageStep + ' 步 ' : ''}${formatTokens(totalTokens)} tok` : stepCount ? '未返回用量' : '待统计',
    cache: measured ? `${Math.round(cacheHitPct)}%` : '—',
    context: !measured ? '—' : pct > 0 && pct < 1 ? '<1%' : `${Math.round(pct)}%`,
    title: measured ? `最近一次有用量记录的模型请求，输入和输出共 ${totalTokens} tok` : '等待模型提供用量数据',
  };
}
