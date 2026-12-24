import {
  findChartSubtype,
  parseChartCalendarDate,
  type ChartDatum,
  type ChartSpec,
  type ChartType,
} from '../../../utils/chartTemplates.ts';
import {
  isFirstSeriesOnly,
  matrixFieldsForType,
  shapeForType,
  type ChartDraft,
  type CategoryDraft,
  type MatrixDraft,
  type NetworkDraft,
  type ScatterDraft,
} from './draftModel.ts';

export const NON_NEGATIVE_TYPES = new Set([
  'pie',
  'funnel',
  'treemap',
  'sunburst',
  'themeRiver',
  'tree',
]);

export interface DraftValidation {
  spec: ChartSpec | null;
  invalidValueCount: number;
  incompleteCount: number;
  invalidDateCount?: number;
  message?: string;
}

function matrixRelationRule(type: ChartType): string {
  return type === 'candlestick'
    ? 'K线图每行需满足：最低 ≤ 开盘、收盘 ≤ 最高。'
    : '箱线图每行需满足：最小值 ≤ 下四分位 ≤ 中位数 ≤ 上四分位 ≤ 最大值。';
}

/** A complete numeric matrix row that breaks the tuple's ordering rules. */
export function matrixRelationInvalid(type: ChartType, rawCells: string[]): boolean {
  if (rawCells.some((cell) => cell.trim() === '' || !Number.isFinite(Number(cell.trim())))) {
    return false;
  }
  const nums = rawCells.map((cell) => Number(cell.trim()));
  if (type === 'candlestick') {
    const [open, close, low, high] = nums;
    return low > Math.min(open, close) || high < Math.max(open, close);
  }
  if (type !== 'boxplot') return false;
  for (let index = 1; index < nums.length; index += 1) {
    if (nums[index] < nums[index - 1]) return true;
  }
  return false;
}

function networkLinksHaveCycle(
  links: Array<{ source: string; target: string }>,
): boolean {
  const adjacency = new Map<string, string[]>();
  for (const link of links) {
    const next = adjacency.get(link.source);
    if (next) next.push(link.target);
    else adjacency.set(link.source, [link.target]);
  }
  const state = new Map<string, 1 | 2>();
  const visit = (node: string): boolean => {
    const current = state.get(node);
    if (current === 1) return true;
    if (current === 2) return false;
    state.set(node, 1);
    for (const next of adjacency.get(node) ?? []) {
      if (visit(next)) return true;
    }
    state.set(node, 2);
    return false;
  };
  for (const node of adjacency.keys()) {
    if (visit(node)) return true;
  }
  return false;
}

export function validateDraft(
  draft: ChartDraft,
  gaugeMinRaw: string,
  gaugeMaxRaw: string,
): DraftValidation {
  const subtype = findChartSubtype(draft.subtypeId);
  const title = draft.title.trim();

  if (subtype.type === 'scatter') {
    const scatterDraft = draft as ScatterDraft;
    let invalidValueCount = 0;
    let incompleteCount = 0;
    const series: ChartSpec['series'] = [];
    scatterDraft.series.forEach((item, seriesIndex) => {
      const data: ChartDatum[] = [];
      item.points.forEach((point) => {
        const rawX = point.x.trim();
        const rawY = point.y.trim();
        const xInvalid = rawX !== '' && !Number.isFinite(Number(rawX));
        const yInvalid = rawY !== '' && !Number.isFinite(Number(rawY));
        if (xInvalid) invalidValueCount += 1;
        if (yInvalid) invalidValueCount += 1;
        if (xInvalid || yInvalid) return;
        if (rawX === '' || rawY === '') {
          incompleteCount += 1;
          return;
        }
        // Retain existing third coordinates when switching between scatter styles.
        const size = point.size?.trim();
        if (size && !Number.isFinite(Number(size))) {
          invalidValueCount++;
          return;
        }
        data.push(size ? [Number(rawX), Number(rawY), Number(size)] : [Number(rawX), Number(rawY)]);
      });
      if (data.length > 0) {
        series.push({
          name: item.name.trim() || `系列 ${seriesIndex + 1}`,
          data,
        });
      }
    });
    if (series.length === 0) {
      return { spec: null, invalidValueCount, incompleteCount };
    }
    const spec: ChartSpec = {
      type: 'scatter',
      series,
      ...(subtype.variant ? { variant: subtype.variant } : {}),
    };
    if (title) spec.title = title;
    return { spec, invalidValueCount, incompleteCount };
  }

  if (shapeForType(subtype.type) === 'matrix') {
    const matrixDraft = draft as MatrixDraft;
    const fields = matrixFieldsForType(subtype.type);
    const isLines = subtype.type === 'lines';
    let invalidValueCount = 0;
    let incompleteCount = 0;
    let relationIssue = false;
    const labels: string[] = [];
    const rowsBySeries: number[][][] = matrixDraft.series.map(() => []);
    matrixDraft.labels.forEach((label, rowIndex) => {
      if (!isLines && label.trim() === '') {
        incompleteCount += 1;
        return;
      }
      let hasInvalid = false;
      let hasMissing = false;
      const rowVectors: number[][] = [];
      matrixDraft.series.forEach((item) => {
        const rawCells = fields.map((_, fieldIndex) =>
          String(item.cells[rowIndex]?.[fieldIndex] ?? '').trim(),
        );
        if (rawCells.some((cell) => cell !== '' && !Number.isFinite(Number(cell)))) {
          hasInvalid = true;
          invalidValueCount += 1;
          return;
        }
        if (rawCells.some((cell) => cell === '')) {
          hasMissing = true;
          return;
        }
        if (matrixRelationInvalid(subtype.type, rawCells)) {
          hasInvalid = true;
          invalidValueCount += 1;
          relationIssue = true;
          return;
        }
        rowVectors.push(rawCells.map(Number));
      });
      if (hasInvalid) return;
      if (hasMissing || rowVectors.length !== matrixDraft.series.length) {
        incompleteCount += 1;
        return;
      }
      labels.push(label.trim());
      rowVectors.forEach((vector, seriesIndex) => rowsBySeries[seriesIndex].push(vector));
    });
    const relationMessage = relationIssue ? matrixRelationRule(subtype.type) : undefined;
    if (labels.length === 0 || matrixDraft.series.length === 0) {
      return {
        spec: null,
        invalidValueCount,
        incompleteCount,
        ...(relationMessage ? { message: relationMessage } : {}),
      };
    }
    const spec: ChartSpec = {
      type: subtype.type,
      labels,
      series: matrixDraft.series.map((item, seriesIndex) => ({
        name: item.name.trim() || `系列 ${seriesIndex + 1}`,
        data: rowsBySeries[seriesIndex].map((vector) => vector as unknown as ChartDatum),
      })),
    };
    if (title) spec.title = title;
    if (subtype.variant) spec.variant = subtype.variant;
    return {
      spec,
      invalidValueCount,
      incompleteCount,
      ...(relationMessage ? { message: relationMessage } : {}),
    };
  }

  if (shapeForType(subtype.type) === 'network') {
    const networkDraft = draft as NetworkDraft;
    const isSankey = subtype.type === 'sankey';
    let invalidValueCount = 0;
    let incompleteCount = 0;
    const uniqueNodes: Array<{ id: string; name: string; value: string }> = [];
    const nameById = new Map<string, string>();
    const seenNames = new Map<string, number>();
    networkDraft.nodes.forEach((node) => {
      const name = node.name.trim();
      if (!name) return;
      const count = seenNames.get(name) ?? 0;
      seenNames.set(name, count + 1);
      if (count === 0) {
        uniqueNodes.push({ id: node.id, name, value: node.value });
        nameById.set(node.id, name);
      }
    });
    const duplicateNames = [...seenNames.entries()]
      .filter(([, count]) => count > 1)
      .map(([name]) => name);
    if (duplicateNames.length > 0) {
      return {
        spec: null,
        invalidValueCount,
        incompleteCount,
        message: `节点名称不能重复：${duplicateNames.slice(0, 3).join('、')}`,
      };
    }
    if (uniqueNodes.length === 0) {
      return {
        spec: null,
        invalidValueCount,
        incompleteCount,
        message: '请至少填写一个节点名称。',
      };
    }
    const nodeValueByName = new Map<string, number>();
    if (!isSankey) {
      uniqueNodes.forEach((node) => {
        const raw = node.value.trim();
        if (raw === '') return;
        const numeric = Number(raw);
        if (!Number.isFinite(numeric)) {
          invalidValueCount += 1;
          return;
        }
        nodeValueByName.set(node.name, numeric);
      });
    }
    const validLinks: Array<{ source: string; target: string; value?: number }> = [];
    networkDraft.links.forEach((link) => {
      const source = nameById.get(link.sourceId) ?? '';
      const target = nameById.get(link.targetId) ?? '';
      if (!source || !target) {
        incompleteCount += 1;
        return;
      }
      const raw = link.value.trim();
      if (raw === '') {
        if (isSankey) {
          incompleteCount += 1;
          return;
        }
        validLinks.push({ source, target });
        return;
      }
      const numeric = Number(raw);
      if (!Number.isFinite(numeric) || (isSankey && numeric <= 0)) {
        invalidValueCount += 1;
        return;
      }
      validLinks.push({ source, target, value: numeric });
    });
    if (isSankey) {
      if (validLinks.length === 0) {
        return {
          spec: null,
          invalidValueCount,
          incompleteCount,
          message: '桑基图至少需要一条有效的链接（起点 → 终点，流量需大于 0）。',
        };
      }
      if (networkLinksHaveCycle(validLinks)) {
        return {
          spec: null,
          invalidValueCount,
          incompleteCount,
          message: '桑基图的链接不能形成循环（需为有向无环图）。',
        };
      }
    }
    const spec: ChartSpec = {
      type: subtype.type,
      labels: uniqueNodes.map((node) => node.name),
      series: [
        {
          name: isSankey ? '流量' : '节点数值',
          data: isSankey
            ? uniqueNodes.map(() => 0)
            : uniqueNodes.map((node) => nodeValueByName.get(node.name) ?? 0),
        },
      ],
      links: validLinks,
    };
    if (title) spec.title = title;
    if (subtype.variant) spec.variant = subtype.variant;
    return { spec, invalidValueCount, incompleteCount };
  }

  if (subtype.type === 'gauge') {
    const gaugeDraft = draft as CategoryDraft;
    let invalidValueCount = 0;
    let incompleteCount = 0;
    const rawValue = gaugeDraft.series[0]?.values[0]?.trim() ?? '';
    const minTrimmed = gaugeMinRaw.trim();
    const maxTrimmed = gaugeMaxRaw.trim();
    const checkValue = (raw: string) => {
      if (raw === '') {
        incompleteCount += 1;
        return null;
      }
      const numeric = Number(raw);
      if (!Number.isFinite(numeric)) {
        invalidValueCount += 1;
        return null;
      }
      return numeric;
    };
    const value = checkValue(rawValue);
    const min = checkValue(minTrimmed);
    const max = checkValue(maxTrimmed);
    if (value === null || min === null || max === null) {
      return {
        spec: null,
        invalidValueCount,
        incompleteCount,
        message: '请填写有效的当前值、最小值与最大值。',
      };
    }
    if (max <= min) {
      return { spec: null, invalidValueCount, incompleteCount, message: '仪表盘最大值必须大于最小值。' };
    }
    if (value < min || value > max) {
      return {
        spec: null,
        invalidValueCount,
        incompleteCount,
        message: '仪表盘当前值需在最小值与最大值之间。',
      };
    }
    const spec: ChartSpec = {
      type: 'gauge',
      min,
      max,
      series: [
        {
          name: gaugeDraft.series[0]?.name.trim() || '当前值',
          data: [value],
        },
      ],
    };
    if (title) spec.title = title;
    if (subtype.variant) spec.variant = subtype.variant;
    return { spec, invalidValueCount, incompleteCount };
  }

  const categoryDraft = draft as CategoryDraft;
  const visibleSeries = isFirstSeriesOnly(subtype)
    ? categoryDraft.series.slice(0, 1)
    : categoryDraft.series;
  const requiresNonNegative = NON_NEGATIVE_TYPES.has(subtype.type);
  const isCalendar = subtype.type === 'calendar';
  const isLogLine = subtype.type === 'line' && subtype.variant === 'log';
  const isGantt = subtype.type === 'custom' && subtype.variant === 'gantt';
  let hasNonPositiveLog = false;
  let hasNegativeGantt = false;
  let invalidValueCount = 0;
  let incompleteCount = 0;
  let invalidDateCount = 0;
  const labels: string[] = [];
  const seriesData: number[][] = visibleSeries.map(() => []);

  categoryDraft.labels.forEach((label, rowIndex) => {
    const trimmedLabel = label.trim();
    let hasInvalid = false;
    let hasMissing = trimmedLabel === '';
    if (isCalendar && !hasMissing && !parseChartCalendarDate(trimmedLabel)) {
      invalidDateCount += 1;
      return;
    }
    const values: number[] = [];
    visibleSeries.forEach((item, seriesIndex) => {
      const raw = (item.values[rowIndex] ?? '').trim();
      if (raw === '') {
        hasMissing = true;
        return;
      }
      const numeric = Number(raw);
      if (
        !Number.isFinite(numeric) ||
        (requiresNonNegative && numeric < 0) ||
        (isLogLine && numeric <= 0) ||
        (isGantt && seriesIndex === 1 && numeric < 0)
      ) {
        hasInvalid = true;
        invalidValueCount += 1;
        if (isLogLine && numeric <= 0) hasNonPositiveLog = true;
        if (isGantt && seriesIndex === 1 && numeric < 0) hasNegativeGantt = true;
        return;
      }
      values.push(numeric);
    });
    if (hasInvalid) return;
    if (hasMissing || values.length !== visibleSeries.length) {
      incompleteCount += 1;
      return;
    }
    labels.push(trimmedLabel);
    values.forEach((value, seriesIndex) => seriesData[seriesIndex].push(value));
  });

  const logMessage = hasNonPositiveLog
    ? '对数轴折线图的所有数值必须大于 0，不符合的行已被跳过。'
    : undefined;
  const ganttMessage = hasNegativeGantt
    ? '甘特图的持续时长（第 2 个系列）不能为负数，不符合的行已被跳过。'
    : undefined;
  const valueMessage = ganttMessage ?? logMessage;
  if (labels.length === 0 || visibleSeries.length === 0) {
    return {
      spec: null,
      invalidValueCount,
      incompleteCount,
      invalidDateCount,
      ...(isCalendar && invalidDateCount > 0
        ? { message: '日期需为 YYYY-MM-DD 格式的真实日期（例如 2026-03-15）。' }
        : valueMessage
          ? { message: valueMessage }
          : {}),
    };
  }
  if (subtype.type === 'radar' && labels.length < 3) {
    return {
      spec: null,
      invalidValueCount,
      incompleteCount,
      invalidDateCount,
      message: '雷达图至少需要 3 个指标（标签），请添加至少 3 行数据。',
    };
  }
  if (
    (subtype.type === 'treemap' || subtype.type === 'sunburst') &&
    !seriesData[0].some((value) => value > 0)
  ) {
    return {
      spec: null,
      invalidValueCount,
      incompleteCount,
      invalidDateCount,
      message: '矩形树图 / 旭日图至少需要一个大于 0 的数值。',
    };
  }
  if (subtype.type === 'parallel' && labels.length < 2) {
    return {
      spec: null,
      invalidValueCount,
      incompleteCount,
      invalidDateCount,
      message: '平行坐标图至少需要 2 个维度（标签），请添加至少 2 行数据。',
    };
  }
  const multiSeriesMessages: Record<string, string> = {
    'line:dualAxis': '双轴折线图至少需要 2 个系列（分别用于左、右纵轴），请点击「添加系列」。',
    'line:bump': '凹凸排名图至少需要 2 个系列才能比较名次，请点击「添加系列」。',
    'bar:mixedLineBar': '折柱混合图至少需要 2 个系列（第 1 个为柱状，其余为折线），请点击「添加系列」。',
    'bar:multipleYAxes': '多纵轴柱状图至少需要 2 个系列（分别使用独立纵轴），请点击「添加系列」。',
    'pie:nested': '嵌套环形图至少需要 2 个系列（内环与外环），请点击「添加系列」。',
    'funnel:compare': '对比漏斗图至少需要 2 个系列（左右对比），请点击「添加系列」。',
    'radar:multiple': '多雷达图至少需要 2 个系列（每个系列一个雷达），请点击「添加系列」。',
    'custom:gantt': '甘特图至少需要 2 个系列（第 1 个为开始时间，第 2 个为持续时长），请点击「添加系列」。',
  };
  const multiSeriesMessage =
    visibleSeries.length < 2
      ? multiSeriesMessages[`${subtype.type}:${subtype.variant ?? ''}`]
      : undefined;
  if (multiSeriesMessage) {
    return {
      spec: null,
      invalidValueCount,
      incompleteCount,
      invalidDateCount,
      message: multiSeriesMessage,
    };
  }

  const spec: ChartSpec = {
    type: subtype.type,
    labels,
    series: visibleSeries.map((item, seriesIndex) => ({
      name: item.name.trim() || `系列 ${seriesIndex + 1}`,
      data: seriesData[seriesIndex],
    })),
  };
  if (title) spec.title = title;
  if (subtype.variant) spec.variant = subtype.variant;
  return {
    spec,
    invalidValueCount,
    incompleteCount,
    invalidDateCount,
    ...(valueMessage ? { message: valueMessage } : {}),
  };
}
