import React, {
  Fragment,
  useDeferredValue,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import {
  ChartColumn,
  ChartColumnBig,
  ChartLine,
  ChartPie,
  ChartScatter,
  Funnel,
  Gauge,
  Grid3X3,
  Plus,
  Radar,
  Trash2,
  TreePine,
  Waves,
  X,
} from 'lucide-react';
import { MarkdownNotePreview } from '@/components/MarkdownNotePreview';
import {
  CHART_CATEGORIES,
  CHART_TEMPLATES,
  findChartCategoryForSubtype,
  findChartSubtype,
  type ChartCategoryOption,
  type ChartSpec,
  type ChartSubtypeOption,
} from '@/utils/chartTemplates';

export interface ChartBuilderModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onInsert: (spec: ChartSpec) => void;
}

interface CategoryDraftSeries {
  id: string;
  name: string;
  values: string[];
}

interface ScatterDraftPoint {
  id: string;
  x: string;
  y: string;
}

interface ScatterDraftSeries {
  id: string;
  name: string;
  points: ScatterDraftPoint[];
}

interface CategoryDraft {
  subtypeId: string;
  title: string;
  labels: string[];
  series: CategoryDraftSeries[];
}

interface ScatterDraft {
  subtypeId: string;
  title: string;
  series: ScatterDraftSeries[];
}

type ChartDraft = CategoryDraft | ScatterDraft;

const CATEGORY_ICONS: Record<string, typeof ChartColumn> = {
  bar: ChartColumn,
  line: ChartLine,
  pie: ChartPie,
  scatter: ChartScatter,
  radar: Radar,
  gauge: Gauge,
  funnel: Funnel,
  heatmap: Grid3X3,
  hierarchy: TreePine,
  river: Waves,
};

/** Types that read only the first series; the extra series are kept for switching back. */
const FIRST_SERIES_ONLY = new Set(['pie', 'gauge', 'funnel', 'treemap', 'sunburst']);
const NON_NEGATIVE_TYPES = new Set(['pie', 'funnel', 'treemap', 'sunburst', 'themeRiver']);

const INPUT_CELL_CLASS =
  'w-full min-w-0 rounded-lg border bg-[var(--md-sys-color-surface-container)] px-2 py-1.5 text-jj-12 text-[var(--md-sys-color-on-surface)] outline-none transition-colors placeholder:text-[var(--md-sys-color-on-surface-variant)] focus:border-[var(--md-sys-color-primary)]';
const INPUT_VALID_BORDER = 'border-[var(--md-sys-color-outline-variant)]';
const INPUT_INVALID_BORDER =
  'border-[var(--md-sys-color-tertiary)] bg-[var(--md-sys-color-tertiary-container)]';
const TEXT_FIELD_CLASS =
  'w-full min-w-0 rounded-xl border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container)] px-3 py-2 text-jj-12 text-[var(--md-sys-color-on-surface)] outline-none transition-colors placeholder:text-[var(--md-sys-color-on-surface-variant)] focus:border-[var(--md-sys-color-primary)]';
const SERIES_NAME_CLASS =
  'w-full min-w-0 rounded-lg border border-transparent bg-transparent px-1.5 py-1 text-jj-11 font-medium text-[var(--md-sys-color-on-surface)] outline-none transition-colors placeholder:text-[var(--md-sys-color-on-surface-variant)] hover:border-[var(--md-sys-color-outline-variant)] focus:border-[var(--md-sys-color-primary)] focus:bg-[var(--md-sys-color-surface-container)]';
const ADD_BUTTON_CLASS =
  'inline-flex items-center gap-1 rounded-full border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container)] px-2.5 py-1 text-jj-11 font-medium text-[var(--md-sys-color-on-surface-variant)] transition-colors hover:bg-[var(--md-sys-color-surface-container-high)] hover:text-[var(--md-sys-color-on-surface)]';
const DELETE_BUTTON_CLASS =
  'flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[var(--md-sys-color-on-surface-variant)] transition-colors hover:bg-[var(--md-sys-color-surface-container-high)] hover:text-[var(--md-sys-color-tertiary)] disabled:cursor-not-allowed disabled:opacity-30 disabled:hover:bg-transparent disabled:hover:text-[var(--md-sys-color-on-surface-variant)]';

let draftIdCounter = 0;

function nextDraftId(prefix: string): string {
  draftIdCounter += 1;
  return `${prefix}-${draftIdCounter}`;
}

function emptyPoint(): ScatterDraftPoint {
  return { id: nextDraftId('point'), x: '', y: '' };
}

function subtypeForSpec(spec: ChartSpec): string {
  if (spec.type === 'area') return 'line-area';
  const normalizedVariant = spec.variant ?? 'basic';
  for (const category of CHART_CATEGORIES) {
    const found = category.subtypes.find(
      (subtype) => subtype.type === spec.type && (subtype.variant ?? 'basic') === normalizedVariant,
    );
    if (found) return found.id;
  }
  for (const category of CHART_CATEGORIES) {
    const found = category.subtypes.find((subtype) => subtype.type === spec.type);
    if (found) return found.id;
  }
  return 'bar-basic';
}

function isScatterDraft(draft: ChartDraft): draft is ScatterDraft {
  return findChartSubtype(draft.subtypeId).type === 'scatter';
}

function draftFromSpec(spec: ChartSpec): ChartDraft {
  const subtypeId = subtypeForSpec(spec);
  const subtype = findChartSubtype(subtypeId);
  const title = spec.title ?? '';
  if (subtype.type === 'scatter') {
    const series: ScatterDraftSeries[] = spec.series.map((item) => {
      const points = (Array.isArray(item.data) ? item.data : []).map((value) => {
        if (Array.isArray(value)) {
          return {
            id: nextDraftId('point'),
            x: String(value[0] ?? ''),
            y: String(value[1] ?? ''),
          };
        }
        return {
          id: nextDraftId('point'),
          x: '',
          y: String(value ?? ''),
        };
      });
      return {
        id: nextDraftId('series'),
        name: item.name,
        points: points.length > 0 ? points : [emptyPoint()],
      };
    });
    return {
      subtypeId,
      title,
      series:
        series.length > 0
          ? series
          : [{ id: nextDraftId('series'), name: '系列 1', points: [emptyPoint()] }],
    };
  }

  const rawLabels = Array.isArray(spec.labels) ? spec.labels.map((label) => String(label ?? '')) : [];
  const rawSeries = Array.isArray(spec.series) ? spec.series : [];
  const rowCount = Math.max(
    1,
    rawLabels.length,
    ...rawSeries.map((item) => (Array.isArray(item.data) ? item.data.length : 0)),
  );
  const labels = Array.from({ length: rowCount }, (_, index) => rawLabels[index] ?? '');
  const series: CategoryDraftSeries[] = rawSeries.map((item) => ({
    id: nextDraftId('series'),
    name: item.name ?? '',
    values: Array.from({ length: rowCount }, (_, index) => {
      const value = item.data[index];
      if (Array.isArray(value)) return String(value[1] ?? '');
      return typeof value === 'number' ? String(value) : '';
    }),
  }));
  return {
    subtypeId,
    title,
    labels,
    series:
      series.length > 0
        ? series
        : [
            {
              id: nextDraftId('series'),
              name: '系列 1',
              values: labels.map(() => ''),
            },
          ],
  };
}

function categoryToScatter(draft: CategoryDraft, nextSubtypeId: string): ScatterDraft {
  const rowCount = Math.max(1, draft.labels.length);
  return {
    subtypeId: nextSubtypeId,
    title: draft.title,
    series: draft.series.map((series) => ({
      id: nextDraftId('series'),
      name: series.name,
      points: Array.from({ length: rowCount }, (_, index) => ({
        id: nextDraftId('point'),
        x: String(index + 1),
        y: series.values[index] ?? '',
      })),
    })),
  };
}

function scatterToCategory(draft: ScatterDraft, nextSubtypeId: string): CategoryDraft {
  const rowCount = Math.max(1, ...draft.series.map((series) => series.points.length));
  const firstPoints = draft.series[0]?.points ?? [];
  const labels = Array.from({ length: rowCount }, (_, index) => {
    const x = firstPoints[index]?.x.trim() ?? '';
    return x || `点 ${index + 1}`;
  });
  return {
    subtypeId: nextSubtypeId,
    title: draft.title,
    labels,
    series: draft.series.map((series) => ({
      id: nextDraftId('series'),
      name: series.name,
      values: Array.from({ length: rowCount }, (_, index) => series.points[index]?.y ?? ''),
    })),
  };
}

function switchSubtype(draft: ChartDraft, nextSubtypeId: string): ChartDraft {
  if (draft.subtypeId === nextSubtypeId) return draft;
  const nextSubtype = findChartSubtype(nextSubtypeId);
  const nextIsScatter = nextSubtype.type === 'scatter';
  const currentIsScatter = isScatterDraft(draft);
  if (nextIsScatter && !currentIsScatter) return categoryToScatter(draft, nextSubtypeId);
  if (!nextIsScatter && currentIsScatter) return scatterToCategory(draft, nextSubtypeId);
  return { ...draft, subtypeId: nextSubtypeId };
}

interface DraftValidation {
  spec: ChartSpec | null;
  invalidValueCount: number;
  incompleteCount: number;
  message?: string;
}

function validateDraft(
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
      const data: Array<[number, number]> = [];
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
        data.push([Number(rawX), Number(rawY)]);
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
  const visibleSeries = FIRST_SERIES_ONLY.has(subtype.type)
    ? categoryDraft.series.slice(0, 1)
    : categoryDraft.series;
  const requiresNonNegative = NON_NEGATIVE_TYPES.has(subtype.type);
  let invalidValueCount = 0;
  let incompleteCount = 0;
  const labels: string[] = [];
  const seriesData: number[][] = visibleSeries.map(() => []);

  categoryDraft.labels.forEach((label, rowIndex) => {
    let hasInvalid = false;
    let hasMissing = label.trim() === '';
    const values: number[] = [];
    visibleSeries.forEach((item) => {
      const raw = (item.values[rowIndex] ?? '').trim();
      if (raw === '') {
        hasMissing = true;
        return;
      }
      const numeric = Number(raw);
      if (!Number.isFinite(numeric) || (requiresNonNegative && numeric < 0)) {
        hasInvalid = true;
        invalidValueCount += 1;
        return;
      }
      values.push(numeric);
    });
    if (hasInvalid) return;
    if (hasMissing || values.length !== visibleSeries.length) {
      incompleteCount += 1;
      return;
    }
    labels.push(label.trim());
    values.forEach((value, seriesIndex) => seriesData[seriesIndex].push(value));
  });

  if (labels.length === 0 || visibleSeries.length === 0) {
    return { spec: null, invalidValueCount, incompleteCount };
  }
  if (subtype.type === 'radar' && labels.length < 3) {
    return {
      spec: null,
      invalidValueCount,
      incompleteCount,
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
      message: '矩形树图 / 旭日图至少需要一个大于 0 的数值。',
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
  return { spec, invalidValueCount, incompleteCount };
}

function useDebouncedValue<T>(value: T, delayMs: number): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = window.setTimeout(() => setDebounced(value), delayMs);
    return () => window.clearTimeout(timer);
  }, [value, delayMs]);
  return debounced;
}

function dataDescriptionFor(subtype: ChartSubtypeOption): string {
  switch (subtype.type) {
    case 'scatter':
      return '每一行是一组独立的 X / Y 数值点；X 与 Y 分两列填写，可添加多个系列。';
    case 'radar':
      return '每一行是一个评价指标（标签），每一列是一个数据系列；雷达图至少需要 3 个指标。';
    case 'gauge':
      return '填写当前值以及最小值、最大值；仅使用当前值生成仪表盘。';
    case 'funnel':
      return '每一行是一个漏斗层级：填写层级名称与数值；只使用第一个系列。';
    case 'heatmap':
      return '每一行是一个横轴类别（标签），每一列是一个纵轴分类（系列名称）。';
    case 'treemap':
    case 'sunburst':
      return '每一行是一个分类：填写分类名称与大于 0 的数值；只使用第一个系列。';
    case 'themeRiver':
      return '每一行是一个横轴类别（如时间），每一列是一个主题系列；数值需为非负数。';
    case 'pie':
      return '每一行是一个扇区：填写标签与数值；饼图只使用第一个系列。';
    case 'bar':
    case 'line':
    case 'area':
    default:
      return '每一行是一个类别（如阶段或时间点），每一列是一个数据系列。';
  }
}

export function ChartBuilderModal({ open, onOpenChange, onInsert }: ChartBuilderModalProps) {
  const [draft, setDraft] = useState<ChartDraft>(() => draftFromSpec(CHART_TEMPLATES[0].spec));
  const [gaugeMin, setGaugeMin] = useState('0');
  const [gaugeMax, setGaugeMax] = useState('100');
  const titleInputId = useId();
  const wasOpenRef = useRef(open);

  // Start from the standard sample data whenever a new builder session opens.
  // The builder has no template dropdown; the type tree itself is the picker.
  useEffect(() => {
    if (open && !wasOpenRef.current) {
      setDraft(draftFromSpec(CHART_TEMPLATES[0].spec));
      setGaugeMin('0');
      setGaugeMax('100');
    }
    wasOpenRef.current = open;
  }, [open]);

  const subtype = findChartSubtype(draft.subtypeId);
  const category = findChartCategoryForSubtype(draft.subtypeId);
  const validation = useMemo(
    () => validateDraft(draft, gaugeMin, gaugeMax),
    [draft, gaugeMin, gaugeMax],
  );
  const deferredSpec = useDeferredValue(validation.spec);
  const previewSpec = useDebouncedValue(deferredSpec, 180);
  const previewMarkdown = useMemo(
    () => (previewSpec ? '```chart\n' + JSON.stringify(previewSpec, null, 2) + '\n```' : ''),
    [previewSpec],
  );
  const previewUpdating = previewSpec !== validation.spec;
  const firstSeriesOnly = FIRST_SERIES_ONLY.has(subtype.type);
  const isScatter = subtype.type === 'scatter';
  const isGauge = subtype.type === 'gauge';

  const hints: string[] = [];
  if (validation.invalidValueCount > 0) {
    hints.push(
      `有 ${validation.invalidValueCount} 个数值无法识别（已高亮标出），所在行会被跳过。${
        NON_NEGATIVE_TYPES.has(subtype.type) ? '此类图表不接受负数。' : ''
      }`,
    );
  }
  if (validation.incompleteCount > 0) {
    hints.push(`有 ${validation.incompleteCount} 行尚未填写完整，暂不进入预览。`);
  }
  if (validation.message) hints.push(validation.message);

  const setTitle = (value: string) => setDraft((prev) => ({ ...prev, title: value }));

  const selectCategory = (nextCategory: ChartCategoryOption) => {
    if (nextCategory.id === category.id) return;
    const firstSubtype = nextCategory.subtypes[0];
    if (firstSubtype) setDraft((prev) => switchSubtype(prev, firstSubtype.id));
  };

  const selectSubtype = (nextSubtypeId: string) => {
    setDraft((prev) => switchSubtype(prev, nextSubtypeId));
  };

  const updateCategoryLabel = (rowIndex: number, value: string) => {
    setDraft((prev) => {
      if (isScatterDraft(prev)) return prev;
      return {
        ...prev,
        labels: prev.labels.map((label, index) => (index === rowIndex ? value : label)),
      };
    });
  };

  const updateCategoryValue = (seriesIndex: number, rowIndex: number, value: string) => {
    setDraft((prev) => {
      if (isScatterDraft(prev)) return prev;
      return {
        ...prev,
        series: prev.series.map((item, index) =>
          index === seriesIndex
            ? {
                ...item,
                values: item.values.map((cell, cellIndex) =>
                  cellIndex === rowIndex ? value : cell,
                ),
              }
            : item,
        ),
      };
    });
  };

  const updateSeriesName = (seriesIndex: number, value: string) => {
    setDraft((prev) => {
      if (isScatterDraft(prev)) {
        return {
          ...prev,
          series: prev.series.map((item, index) =>
            index === seriesIndex ? { ...item, name: value } : item,
          ),
        };
      }
      return {
        ...prev,
        series: prev.series.map((item, index) =>
          index === seriesIndex ? { ...item, name: value } : item,
        ),
      };
    });
  };

  const addSeries = () => {
    setDraft((prev) => {
      if (isScatterDraft(prev)) {
        return {
          ...prev,
          series: [
            ...prev.series,
            {
              id: nextDraftId('series'),
              name: `系列 ${prev.series.length + 1}`,
              points: [emptyPoint()],
            },
          ],
        };
      }
      return {
        ...prev,
        series: [
          ...prev.series,
          {
            id: nextDraftId('series'),
            name: `系列 ${prev.series.length + 1}`,
            values: prev.labels.map(() => ''),
          },
        ],
      };
    });
  };

  const removeSeries = (seriesIndex: number) => {
    setDraft((prev) => {
      if (prev.series.length <= 1) return prev;
      if (isScatterDraft(prev)) {
        return { ...prev, series: prev.series.filter((_, index) => index !== seriesIndex) };
      }
      return { ...prev, series: prev.series.filter((_, index) => index !== seriesIndex) };
    });
  };

  const addCategoryRow = () => {
    setDraft((prev) => {
      if (isScatterDraft(prev)) return prev;
      return {
        ...prev,
        labels: [...prev.labels, ''],
        series: prev.series.map((item) => ({ ...item, values: [...item.values, ''] })),
      };
    });
  };

  const removeCategoryRow = (rowIndex: number) => {
    setDraft((prev) => {
      if (isScatterDraft(prev) || prev.labels.length <= 1) return prev;
      return {
        ...prev,
        labels: prev.labels.filter((_, index) => index !== rowIndex),
        series: prev.series.map((item) => ({
          ...item,
          values: item.values.filter((_, index) => index !== rowIndex),
        })),
      };
    });
  };

  const updateScatterPoint = (
    seriesIndex: number,
    pointIndex: number,
    axis: 'x' | 'y',
    value: string,
  ) => {
    setDraft((prev) => {
      if (!isScatterDraft(prev)) return prev;
      return {
        ...prev,
        series: prev.series.map((item, sIndex) =>
          sIndex === seriesIndex
            ? {
                ...item,
                points: item.points.map((point, pIndex) =>
                  pIndex === pointIndex
                    ? {
                        ...point,
                        x: axis === 'x' ? value : point.x,
                        y: axis === 'y' ? value : point.y,
                      }
                    : point,
                ),
              }
            : item,
        ),
      };
    });
  };

  const addScatterPoint = (seriesIndex: number) => {
    setDraft((prev) => {
      if (!isScatterDraft(prev)) return prev;
      return {
        ...prev,
        series: prev.series.map((item, index) =>
          index === seriesIndex ? { ...item, points: [...item.points, emptyPoint()] } : item,
        ),
      };
    });
  };

  const removeScatterPoint = (seriesIndex: number, pointIndex: number) => {
    setDraft((prev) => {
      if (!isScatterDraft(prev)) return prev;
      return {
        ...prev,
        series: prev.series.map((item, index) =>
          index === seriesIndex && item.points.length > 1
            ? { ...item, points: item.points.filter((_, pIndex) => pIndex !== pointIndex) }
            : item,
        ),
      };
    });
  };

  const handleInsert = () => {
    if (!validation.spec) return;
    onInsert(validation.spec);
  };

  const hasSkipped = validation.invalidValueCount > 0 || validation.incompleteCount > 0;
  const statusText = validation.spec
    ? hasSkipped
      ? '有效数据仍可插入，有问题的行会被跳过。'
      : '数据有效，可以插入图表。'
    : validation.message || '请至少填写一行有效数据。';

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/55 backdrop-blur-xs" />
        <Dialog.Content className="fixed left-1/2 top-1/2 z-50 flex h-[min(780px,92dvh)] max-h-[92dvh] w-[min(1240px,96vw)] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-3xl border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-low)] shadow-2xl focus:outline-none">
          <div className="flex shrink-0 items-start justify-between gap-3 border-b border-[var(--md-sys-color-outline-variant)] px-4 py-3.5 md:px-5">
            <div className="min-w-0">
              <Dialog.Title className="flex items-center gap-2 text-jj-15 font-semibold text-[var(--md-sys-color-on-surface)]">
                <ChartColumnBig className="h-4 w-4 text-[var(--md-sys-color-primary)]" />
                插入图表
              </Dialog.Title>
              <Dialog.Description className="mt-0.5 text-jj-11 leading-snug text-[var(--md-sys-color-on-surface-variant)]">
                左侧选大类，中间选小类，右侧填写数据并实时预览。插入后会生成可继续编辑的图表卡片。
              </Dialog.Description>
            </div>
            <Dialog.Close asChild>
              <button
                type="button"
                aria-label="关闭图表对话框"
                className="shrink-0 rounded-full p-1.5 text-[var(--md-sys-color-on-surface-variant)] transition-colors hover:bg-[var(--md-sys-color-surface-container-high)]"
              >
                <X className="h-4 w-4" />
              </button>
            </Dialog.Close>
          </div>

          <div className="grid min-h-0 flex-1 grid-cols-1 overflow-y-auto md:grid-cols-[136px_164px_minmax(0,1fr)] md:overflow-hidden">
            {/* Left: chart families */}
            <aside
              aria-label="图表大类"
              className="border-b border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container)]/45 p-2.5 md:min-h-0 md:overflow-y-auto md:border-b-0 md:border-r"
            >
              <div className="mb-1.5 px-1.5 text-jj-10 font-semibold uppercase tracking-wide text-[var(--md-sys-color-on-surface-variant)]">
                图表大类
              </div>
              <div className="flex gap-1 overflow-x-auto md:flex-col md:overflow-visible">
                {CHART_CATEGORIES.map((item) => {
                  const Icon = CATEGORY_ICONS[item.id] ?? ChartColumn;
                  const active = item.id === category.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      aria-pressed={active}
                      onClick={() => selectCategory(item)}
                      className={`flex shrink-0 items-center gap-2 rounded-xl px-2 py-2 text-left text-jj-11 transition-colors md:w-full ${
                        active
                          ? 'bg-[var(--md-sys-color-secondary-container)] font-medium text-[var(--md-sys-color-on-secondary-container)]'
                          : 'text-[var(--md-sys-color-on-surface-variant)] hover:bg-[var(--md-sys-color-surface-container-high)] hover:text-[var(--md-sys-color-on-surface)]'
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5 shrink-0" />
                      <span className="whitespace-nowrap">{item.label}</span>
                    </button>
                  );
                })}
              </div>
            </aside>

            {/* Middle: concrete subtypes in the selected family */}
            <aside
              aria-label="图表小类"
              className="border-b border-[var(--md-sys-color-outline-variant)] p-2.5 md:min-h-0 md:overflow-y-auto md:border-b-0 md:border-r"
            >
              <div className="mb-1.5 px-1.5 text-jj-10 font-semibold uppercase tracking-wide text-[var(--md-sys-color-on-surface-variant)]">
                {category.label} · 小类
              </div>
              <div className="flex gap-1 overflow-x-auto md:flex-col md:overflow-visible">
                {category.subtypes.map((item) => {
                  const active = item.id === subtype.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      aria-pressed={active}
                      title={item.hint}
                      onClick={() => selectSubtype(item.id)}
                      className={`shrink-0 rounded-xl border px-2.5 py-2 text-left transition-colors md:w-full ${
                        active
                          ? 'border-[var(--md-sys-color-primary)] bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)]'
                          : 'border-transparent text-[var(--md-sys-color-on-surface-variant)] hover:bg-[var(--md-sys-color-surface-container-high)] hover:text-[var(--md-sys-color-on-surface)]'
                      }`}
                    >
                      <span className="block whitespace-nowrap text-jj-11 font-medium md:whitespace-normal">
                        {item.label}
                      </span>
                      <span className="mt-0.5 hidden text-jj-10 leading-snug opacity-75 md:block">
                        {item.hint}
                      </span>
                    </button>
                  );
                })}
              </div>
            </aside>

            {/* Right: editable data + live preview */}
            <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-3 p-4 md:overflow-y-auto lg:flex-row lg:overflow-hidden">
              <div className="min-h-0 min-w-0 flex-1 space-y-3 lg:overflow-y-auto lg:pr-1">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-jj-11 font-semibold text-[var(--md-sys-color-on-surface)]">
                      {subtype.label}
                    </div>
                    <p className="mt-0.5 text-jj-10-5 leading-snug text-[var(--md-sys-color-on-surface-variant)]">
                      {subtype.hint}
                    </p>
                  </div>
                  <span className="shrink-0 rounded-full bg-[var(--md-sys-color-surface-container-high)] px-2 py-0.5 text-jj-10 text-[var(--md-sys-color-on-surface-variant)]">
                    {category.label} / {subtype.label}
                  </span>
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor={titleInputId}
                    className="block text-jj-11 font-medium text-[var(--md-sys-color-on-surface-variant)]"
                  >
                    图表标题
                  </label>
                  <input
                    id={titleInputId}
                    type="text"
                    value={draft.title}
                    maxLength={60}
                    placeholder="可选，例如：各阶段成绩"
                    onChange={(event) => setTitle(event.target.value)}
                    className={TEXT_FIELD_CLASS}
                  />
                </div>

                <section className="space-y-2">
                  <div>
                    <div className="text-jj-11 font-medium text-[var(--md-sys-color-on-surface-variant)]">
                      图表数据
                    </div>
                    <p className="mt-0.5 text-jj-10-5 leading-snug text-[var(--md-sys-color-on-surface-variant)]">
                      {dataDescriptionFor(subtype)}
                    </p>
                  </div>

                  {isScatter ? (
                    <ScatterEditor
                      draft={draft as ScatterDraft}
                      onUpdateName={updateSeriesName}
                      onUpdatePoint={updateScatterPoint}
                      onAddPoint={addScatterPoint}
                      onRemovePoint={removeScatterPoint}
                      onAddSeries={addSeries}
                      onRemoveSeries={removeSeries}
                    />
                  ) : isGauge ? (
                    <GaugeEditor
                      draft={draft as CategoryDraft}
                      min={gaugeMin}
                      max={gaugeMax}
                      onMinChange={setGaugeMin}
                      onMaxChange={setGaugeMax}
                      onUpdateName={(value) => updateSeriesName(0, value)}
                      onUpdateValue={(value) => updateCategoryValue(0, 0, value)}
                    />
                  ) : (
                    <CategoryEditor
                      draft={draft as CategoryDraft}
                      firstSeriesOnly={firstSeriesOnly}
                      onLabelChange={updateCategoryLabel}
                      onValueChange={updateCategoryValue}
                      onSeriesNameChange={updateSeriesName}
                      onAddRow={addCategoryRow}
                      onRemoveRow={removeCategoryRow}
                      onAddSeries={addSeries}
                      onRemoveSeries={removeSeries}
                    />
                  )}

                  {hints.length > 0 && (
                    <div className="space-y-1 rounded-xl border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container)] px-3 py-2">
                      {hints.map((hint) => (
                        <p
                          key={hint}
                          className="text-jj-10-5 leading-relaxed text-[var(--md-sys-color-on-surface-variant)]"
                        >
                          {hint}
                        </p>
                      ))}
                    </div>
                  )}
                </section>
              </div>

              <div className="flex min-h-[290px] min-w-0 flex-1 flex-col gap-2 lg:min-h-0 lg:w-[46%] lg:flex-none">
                <div className="flex shrink-0 items-center justify-between gap-2">
                  <div className="text-jj-11 font-medium text-[var(--md-sys-color-on-surface-variant)]">
                    实时预览
                  </div>
                  {previewUpdating && (
                    <span className="text-jj-10-5 text-[var(--md-sys-color-on-surface-variant)]">
                      正在更新…
                    </span>
                  )}
                </div>
                <div className="min-h-[240px] flex-1 overflow-y-auto rounded-2xl border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface)]/50">
                  {previewSpec ? (
                    <MarkdownNotePreview content={previewMarkdown} className="p-3" />
                  ) : (
                    <div className="flex h-full min-h-[240px] flex-col items-center justify-center gap-2 px-5 py-8 text-center">
                      <ChartColumnBig className="h-7 w-7 text-[var(--md-sys-color-on-surface-variant)] opacity-60" />
                      <p className="text-jj-12 text-[var(--md-sys-color-on-surface-variant)]">
                        录入至少一行有效数据后，这里会实时显示图表预览
                      </p>
                    </div>
                  )}
                </div>
                <p className="shrink-0 text-jj-10-5 leading-relaxed text-[var(--md-sys-color-on-surface-variant)]">
                  插入后会生成一个可编辑的笔记卡片，图表以 chart 代码块保存，可在卡片中继续修改数据。
                </p>
              </div>
            </div>
          </div>

          <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-[var(--md-sys-color-outline-variant)] px-4 py-3 md:px-5">
            <span
              aria-live="polite"
              className={`min-w-0 flex-1 text-jj-10-5 leading-snug ${
                validation.spec
                  ? 'text-[var(--md-sys-color-on-surface-variant)]'
                  : 'text-[var(--md-sys-color-tertiary)]'
              }`}
            >
              {statusText}
            </span>
            <div className="flex shrink-0 items-center gap-2">
              <Dialog.Close asChild>
                <button
                  type="button"
                  className="rounded-full border border-[var(--md-sys-color-outline-variant)] px-4 py-1.5 text-jj-12 font-medium text-[var(--md-sys-color-on-surface-variant)] transition-colors hover:bg-[var(--md-sys-color-surface-container-high)]"
                >
                  取消
                </button>
              </Dialog.Close>
              <button
                type="button"
                disabled={!validation.spec}
                onClick={handleInsert}
                title={validation.spec ? '插入图表卡片' : '请先填写有效的图表数据'}
                className="inline-flex items-center gap-1.5 rounded-full bg-[var(--md-sys-color-primary)] px-4 py-1.5 text-jj-12 font-medium text-[var(--md-sys-color-on-primary)] transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
              >
                <ChartColumnBig className="h-3.5 w-3.5" />
                插入图表
              </button>
            </div>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

interface ScatterEditorProps {
  draft: ScatterDraft;
  onUpdateName: (seriesIndex: number, value: string) => void;
  onUpdatePoint: (seriesIndex: number, pointIndex: number, axis: 'x' | 'y', value: string) => void;
  onAddPoint: (seriesIndex: number) => void;
  onRemovePoint: (seriesIndex: number, pointIndex: number) => void;
  onAddSeries: () => void;
  onRemoveSeries: (seriesIndex: number) => void;
}

/**
 * Scatter points use one grid for both the column captions and every row, so
 * X inputs, Y inputs and delete buttons stay in fixed columns. The old header
 * used an sr-only third cell, which took it out of grid flow and shifted the
 * X/Y inputs into the wrong columns.
 */
const ScatterEditor: React.FC<ScatterEditorProps> = ({
  draft,
  onUpdateName,
  onUpdatePoint,
  onAddPoint,
  onRemovePoint,
  onAddSeries,
  onRemoveSeries,
}) => {
  const GRID_COLS = 'grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_2rem] items-center gap-2';
  return (
    <div className="space-y-2.5">
      {draft.series.map((series, seriesIndex) => (
        <div
          key={series.id}
          className="rounded-2xl border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-low)]/60 p-2.5"
        >
          <div className="mb-1.5 flex items-center gap-1.5">
            <span className="shrink-0 rounded-full bg-[var(--md-sys-color-surface-container-high)] px-2 py-0.5 text-jj-10-5 text-[var(--md-sys-color-on-surface-variant)]">
              系列 {seriesIndex + 1}
            </span>
            <input
              type="text"
              value={series.name}
              maxLength={30}
              placeholder={`系列 ${seriesIndex + 1} 名称`}
              aria-label={`系列 ${seriesIndex + 1} 名称`}
              onChange={(event) => onUpdateName(seriesIndex, event.target.value)}
              className={SERIES_NAME_CLASS}
            />
            {draft.series.length > 1 && (
              <button
                type="button"
                onClick={() => onRemoveSeries(seriesIndex)}
                title={`删除系列 ${seriesIndex + 1}`}
                aria-label={`删除系列 ${seriesIndex + 1}`}
                className={DELETE_BUTTON_CLASS}
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
          <div className={GRID_COLS}>
            <span className="px-1 pb-0.5 text-jj-10-5 text-[var(--md-sys-color-on-surface-variant)]">
              X 值
            </span>
            <span className="px-1 pb-0.5 text-jj-10-5 text-[var(--md-sys-color-on-surface-variant)]">
              Y 值
            </span>
            <span aria-hidden="true" className="h-4" />
            {series.points.map((point, pointIndex) => {
              const xValid = point.x.trim() === '' || Number.isFinite(Number(point.x.trim()));
              const yValid = point.y.trim() === '' || Number.isFinite(Number(point.y.trim()));
              return (
                <Fragment key={point.id}>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={point.x}
                    placeholder="X"
                    aria-label={`系列 ${seriesIndex + 1} 第 ${pointIndex + 1} 个点的 X 值`}
                    aria-invalid={xValid ? undefined : true}
                    onChange={(event) =>
                      onUpdatePoint(seriesIndex, pointIndex, 'x', event.target.value)
                    }
                    className={`${INPUT_CELL_CLASS} ${xValid ? INPUT_VALID_BORDER : INPUT_INVALID_BORDER}`}
                  />
                  <input
                    type="text"
                    inputMode="decimal"
                    value={point.y}
                    placeholder="Y"
                    aria-label={`系列 ${seriesIndex + 1} 第 ${pointIndex + 1} 个点的 Y 值`}
                    aria-invalid={yValid ? undefined : true}
                    onChange={(event) =>
                      onUpdatePoint(seriesIndex, pointIndex, 'y', event.target.value)
                    }
                    className={`${INPUT_CELL_CLASS} ${yValid ? INPUT_VALID_BORDER : INPUT_INVALID_BORDER}`}
                  />
                  <button
                    type="button"
                    onClick={() => onRemovePoint(seriesIndex, pointIndex)}
                    disabled={series.points.length <= 1}
                    title={
                      series.points.length <= 1
                        ? '至少保留一个数据点'
                        : `删除第 ${pointIndex + 1} 个数据点`
                    }
                    aria-label={`删除第 ${pointIndex + 1} 个数据点`}
                    className={DELETE_BUTTON_CLASS}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </Fragment>
              );
            })}
          </div>
          <button
            type="button"
            onClick={() => onAddPoint(seriesIndex)}
            className={`${ADD_BUTTON_CLASS} mt-2`}
          >
            <Plus className="h-3.5 w-3.5" />
            添加数据点
          </button>
        </div>
      ))}
      <button type="button" onClick={onAddSeries} className={ADD_BUTTON_CLASS}>
        <Plus className="h-3.5 w-3.5" />
        添加系列
      </button>
    </div>
  );
};

interface CategoryEditorProps {
  draft: CategoryDraft;
  firstSeriesOnly: boolean;
  onLabelChange: (rowIndex: number, value: string) => void;
  onValueChange: (seriesIndex: number, rowIndex: number, value: string) => void;
  onSeriesNameChange: (seriesIndex: number, value: string) => void;
  onAddRow: () => void;
  onRemoveRow: (rowIndex: number) => void;
  onAddSeries: () => void;
  onRemoveSeries: (seriesIndex: number) => void;
}

const CategoryEditor: React.FC<CategoryEditorProps> = ({
  draft,
  firstSeriesOnly,
  onLabelChange,
  onValueChange,
  onSeriesNameChange,
  onAddRow,
  onRemoveRow,
  onAddSeries,
  onRemoveSeries,
}) => {
  const visibleSeries = firstSeriesOnly ? draft.series.slice(0, 1) : draft.series;
  return (
    <div className="space-y-2">
      <div className="overflow-x-auto rounded-2xl border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-low)]/60 p-2">
        <table className="w-full min-w-[300px] border-separate border-spacing-1 text-left">
          <thead>
            <tr>
              <th
                scope="col"
                className="w-[30%] px-1 pb-1 align-bottom text-jj-10-5 font-medium text-[var(--md-sys-color-on-surface-variant)]"
              >
                标签
              </th>
              {visibleSeries.map((item, seriesIndex) => (
                <th key={item.id} scope="col" className="px-0 pb-1 font-medium">
                  <div className="flex items-center gap-1">
                    <input
                      type="text"
                      value={item.name}
                      maxLength={30}
                      placeholder={`系列 ${seriesIndex + 1}`}
                      aria-label={`系列 ${seriesIndex + 1} 名称`}
                      onChange={(event) => onSeriesNameChange(seriesIndex, event.target.value)}
                      className={SERIES_NAME_CLASS}
                    />
                    {!firstSeriesOnly && draft.series.length > 1 && (
                      <button
                        type="button"
                        onClick={() => onRemoveSeries(seriesIndex)}
                        title={`删除系列 ${seriesIndex + 1}`}
                        aria-label={`删除系列 ${seriesIndex + 1}`}
                        className={DELETE_BUTTON_CLASS}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </th>
              ))}
              <th scope="col" className="w-8">
                <span className="sr-only">删除行</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {draft.labels.map((label, rowIndex) => (
              <tr key={rowIndex}>
                <td>
                  <input
                    type="text"
                    value={label}
                    placeholder={`类别 ${rowIndex + 1}`}
                    aria-label={`第 ${rowIndex + 1} 行标签`}
                    onChange={(event) => onLabelChange(rowIndex, event.target.value)}
                    className={`${INPUT_CELL_CLASS} ${INPUT_VALID_BORDER}`}
                  />
                </td>
                {visibleSeries.map((item, seriesIndex) => {
                  const raw = item.values[rowIndex] ?? '';
                  const trimmed = raw.trim();
                  const invalid = trimmed !== '' && !Number.isFinite(Number(trimmed));
                  return (
                    <td key={item.id}>
                      <input
                        type="text"
                        inputMode="decimal"
                        value={raw}
                        placeholder="0"
                        aria-label={`第 ${rowIndex + 1} 行 ${
                          item.name.trim() || `系列 ${seriesIndex + 1}`
                        } 数值`}
                        aria-invalid={invalid ? true : undefined}
                        onChange={(event) =>
                          onValueChange(seriesIndex, rowIndex, event.target.value)
                        }
                        className={`${INPUT_CELL_CLASS} ${
                          invalid ? INPUT_INVALID_BORDER : INPUT_VALID_BORDER
                        }`}
                      />
                    </td>
                  );
                })}
                <td>
                  <button
                    type="button"
                    onClick={() => onRemoveRow(rowIndex)}
                    disabled={draft.labels.length <= 1}
                    title={draft.labels.length <= 1 ? '至少保留一行数据' : `删除第 ${rowIndex + 1} 行`}
                    aria-label={`删除第 ${rowIndex + 1} 行`}
                    className={DELETE_BUTTON_CLASS}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" onClick={onAddRow} className={ADD_BUTTON_CLASS}>
          <Plus className="h-3.5 w-3.5" />
          添加一行
        </button>
        {!firstSeriesOnly && (
          <button type="button" onClick={onAddSeries} className={ADD_BUTTON_CLASS}>
            <Plus className="h-3.5 w-3.5" />
            添加系列
          </button>
        )}
      </div>
    </div>
  );
};

interface GaugeEditorProps {
  draft: CategoryDraft;
  min: string;
  max: string;
  onMinChange: (value: string) => void;
  onMaxChange: (value: string) => void;
  onUpdateName: (value: string) => void;
  onUpdateValue: (value: string) => void;
}

const GaugeEditor: React.FC<GaugeEditorProps> = ({
  draft,
  min,
  max,
  onMinChange,
  onMaxChange,
  onUpdateName,
  onUpdateValue,
}) => {
  const value = draft.series[0]?.values[0] ?? '';
  return (
    <div className="space-y-2 rounded-2xl border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-low)]/60 p-2.5">
      <div className="space-y-1.5">
        <label className="block text-jj-10-5 font-medium text-[var(--md-sys-color-on-surface-variant)]">
          指标名称
        </label>
        <input
          type="text"
          value={draft.series[0]?.name ?? ''}
          maxLength={30}
          placeholder="例如：本周完成率"
          aria-label="仪表盘指标名称"
          onChange={(event) => onUpdateName(event.target.value)}
          className={TEXT_FIELD_CLASS}
        />
      </div>
      <div className="grid grid-cols-3 gap-2">
        <label className="min-w-0 space-y-1.5">
          <span className="block text-jj-10-5 font-medium text-[var(--md-sys-color-on-surface-variant)]">
            当前值
          </span>
          <input
            type="text"
            inputMode="decimal"
            value={value}
            aria-label="仪表盘当前值"
            onChange={(event) => onUpdateValue(event.target.value)}
            className={`${INPUT_CELL_CLASS} ${INPUT_VALID_BORDER}`}
          />
        </label>
        <label className="min-w-0 space-y-1.5">
          <span className="block text-jj-10-5 font-medium text-[var(--md-sys-color-on-surface-variant)]">
            最小值
          </span>
          <input
            type="text"
            inputMode="decimal"
            value={min}
            aria-label="仪表盘最小值"
            onChange={(event) => onMinChange(event.target.value)}
            className={`${INPUT_CELL_CLASS} ${INPUT_VALID_BORDER}`}
          />
        </label>
        <label className="min-w-0 space-y-1.5">
          <span className="block text-jj-10-5 font-medium text-[var(--md-sys-color-on-surface-variant)]">
            最大值
          </span>
          <input
            type="text"
            inputMode="decimal"
            value={max}
            aria-label="仪表盘最大值"
            onChange={(event) => onMaxChange(event.target.value)}
            className={`${INPUT_CELL_CLASS} ${INPUT_VALID_BORDER}`}
          />
        </label>
      </div>
    </div>
  );
};
