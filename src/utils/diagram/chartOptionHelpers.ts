import { parseChartCalendarDate } from '@/utils/chartTemplates';

export function chartAxisStyle(textColor: string, borderColor: string) {
  return {
    axisLabel: { color: textColor, fontSize: 11 },
    axisLine: { lineStyle: { color: borderColor } },
    splitLine: { lineStyle: { color: borderColor, opacity: 0.55 } },
    axisTick: { show: false },
  };
}

export function finiteNumber(value: unknown, fallback = 0): number {
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : fallback;
}

export function numericSeriesData(data: unknown): number[] {
  if (!Array.isArray(data)) return [];
  return data.map((value) => (Array.isArray(value) ? finiteNumber(value[1]) : finiteNumber(value)));
}

/** Numeric tuple rows (candlestick OHLC / boxplot five-number summary). */
export function chartTupleData(data: unknown, tupleLength: number): number[][] {
  if (!Array.isArray(data)) return [];
  const rows: number[][] = [];
  for (const value of data) {
    if (!Array.isArray(value) || value.length < tupleLength) continue;
    const tuple = value.slice(0, tupleLength).map((cell) => Number(cell));
    if (tuple.every((cell) => Number.isFinite(cell))) rows.push(tuple);
  }
  return rows;
}

export interface NormalizedChartLink {
  source: string;
  target: string;
  value?: number;
}

export function normalizeChartLinks(raw: unknown, chartName: string): NormalizedChartLink[] {
  if (raw == null) return [];
  if (!Array.isArray(raw)) {
    throw new Error(`${chartName}的 links 必须是数组：[{ source, target, value? }]`);
  }
  return raw.map((item, index) => {
    if (!item || typeof item !== 'object') {
      throw new Error(`${chartName}的第 ${index + 1} 条链接格式无效，应为 { source, target, value? }`);
    }
    const row = item as { source?: unknown; target?: unknown; value?: unknown };
    const source = String(row.source ?? '').trim();
    const target = String(row.target ?? '').trim();
    if (!source || !target) {
      throw new Error(`${chartName}的第 ${index + 1} 条链接缺少 source 或 target`);
    }
    let value: number | undefined;
    if (row.value !== undefined && row.value !== null && row.value !== '') {
      value = Number(row.value);
      if (!Number.isFinite(value)) {
        throw new Error(`${chartName}的第 ${index + 1} 条链接 value 不是有效数字`);
      }
    }
    return value === undefined ? { source, target } : { source, target, value };
  });
}

export function assertSankeyAcyclic(links: NormalizedChartLink[]): void {
  const adjacency = new Map<string, string[]>();
  for (const link of links) {
    const next = adjacency.get(link.source);
    if (next) next.push(link.target);
    else adjacency.set(link.source, [link.target]);
  }
  const state = new Map<string, 1 | 2>();
  const hasCycle = (node: string): boolean => {
    const current = state.get(node);
    if (current === 1) return true;
    if (current === 2) return false;
    state.set(node, 1);
    for (const next of adjacency.get(node) ?? []) {
      if (hasCycle(next)) return true;
    }
    state.set(node, 2);
    return false;
  };
  for (const node of adjacency.keys()) {
    if (hasCycle(node)) {
      throw new Error('桑基图的 links 不能包含循环（需为有向无环图）');
    }
  }
}

export function formatCalendarIso(date: Date): string {
  const year = String(date.getFullYear()).padStart(4, '0');
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/**
 * Calendar heatmaps read best when the calendar covers whole months even if
 * the data only fills a few days. Expand the min/max data dates to the first
 * and last day of their months (multi-month and multi-year ranges work too).
 */
export function calendarMonthRange(firstIso: string, lastIso: string): [string, string] {
  const first = parseChartCalendarDate(firstIso);
  const last = parseChartCalendarDate(lastIso);
  if (!first || !last) return [firstIso, lastIso];
  const start = new Date(first.year, first.month - 1, 1);
  start.setFullYear(first.year, first.month - 1, 1);
  const end = new Date(last.year, last.month, 0);
  end.setFullYear(last.year, last.month, 0);
  return [formatCalendarIso(start), formatCalendarIso(end)];
}

export function movingAverage(values: number[], period: number): Array<number | null> {
  const result: Array<number | null> = [];
  let sum = 0;
  for (let index = 0; index < values.length; index += 1) {
    sum += values[index];
    if (index >= period) sum -= values[index - period];
    result.push(index >= period - 1 ? Number((sum / period).toFixed(4)) : null);
  }
  return result;
}
