import { Fragment, useDeferredValue, useEffect, useId, useMemo, useRef, useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import {
  ChartArea,
  ChartColumn,
  ChartColumnBig,
  ChartLine,
  ChartPie,
  ChartScatter,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import { MarkdownNotePreview } from '@/components/MarkdownNotePreview';
import { CHART_TEMPLATES, type ChartSpec, type ChartType } from '@/utils/chartTemplates';

export interface ChartBuilderModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onInsert: (spec: ChartSpec) => void;
}

type CategoryChartType = Exclude<ChartType, 'scatter'>;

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
  type: CategoryChartType;
  title: string;
  labels: string[];
  series: CategoryDraftSeries[];
}

interface ScatterDraft {
  type: 'scatter';
  title: string;
  series: ScatterDraftSeries[];
}

type ChartDraft = CategoryDraft | ScatterDraft;

const CHART_TYPE_OPTIONS: Array<{
  type: ChartType;
  label: string;
  hint: string;
  Icon: typeof ChartColumn;
}> = [
  { type: 'bar', label: '柱状图', hint: '比较不同类别 / 阶段的数值', Icon: ChartColumn },
  { type: 'line', label: '折线图', hint: '展示数据随时间变化的趋势', Icon: ChartLine },
  { type: 'area', label: '面积图', hint: '展示总量变化与系列构成', Icon: ChartArea },
  { type: 'pie', label: '饼图', hint: '展示各类别占总量的比例', Icon: ChartPie },
  { type: 'scatter', label: '散点图', hint: '观察两个数值变量之间的关系', Icon: ChartScatter },
];

const TYPE_DESCRIPTIONS: Record<ChartType, string> = {
  bar: '每一行是一个类别，每一列是一个数据系列，适合比较各类别的数值。',
  line: '每一行是一个类别（如时间点），每一列是一个系列，适合展示变化趋势。',
  area: '每一行是一个类别；多个系列会堆叠展示总量与构成。',
  pie: '每一行是一个扇区：填写标签与数值；饼图只使用第一个系列。',
  scatter: '每一行是一组 X / Y 数值点，适合观察两个数值变量之间的关系。',
};

const CELL_INPUT_CLASS =
  'w-full min-w-0 rounded-lg border bg-[var(--md-sys-color-surface-container)] px-2 py-1.5 text-jj-12 text-[var(--md-sys-color-on-surface)] outline-none transition-colors placeholder:text-[var(--md-sys-color-on-surface-variant)] focus:border-[var(--md-sys-color-primary)]';
const CELL_INPUT_VALID_BORDER = 'border-[var(--md-sys-color-outline-variant)]';
const CELL_INPUT_INVALID =
  'border-[var(--md-sys-color-tertiary)] bg-[var(--md-sys-color-tertiary-container)]';
const TEXT_INPUT_CLASS =
  'w-full min-w-0 rounded-xl border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container)] px-3 py-2 text-jj-12 text-[var(--md-sys-color-on-surface)] outline-none transition-colors placeholder:text-[var(--md-sys-color-on-surface-variant)] focus:border-[var(--md-sys-color-primary)]';
const SERIES_NAME_INPUT_CLASS =
  'w-full min-w-0 rounded-lg border border-transparent bg-transparent px-1.5 py-1 text-jj-11 font-medium text-[var(--md-sys-color-on-surface)] outline-none transition-colors placeholder:text-[var(--md-sys-color-on-surface-variant)] hover:border-[var(--md-sys-color-outline-variant)] focus:border-[var(--md-sys-color-primary)] focus:bg-[var(--md-sys-color-surface-container)]';
const ADD_BUTTON_CLASS =
  'inline-flex items-center gap-1 rounded-full border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container)] px-2.5 py-1 text-jj-11 font-medium text-[var(--md-sys-color-on-surface-variant)] transition-colors hover:bg-[var(--md-sys-color-surface-container-high)] hover:text-[var(--md-sys-color-on-surface)]';
const ICON_BUTTON_CLASS =
  'shrink-0 rounded-full p-1 text-[var(--md-sys-color-on-surface-variant)] transition-colors hover:bg-[var(--md-sys-color-surface-container-high)] hover:text-[var(--md-sys-color-tertiary)] disabled:cursor-not-allowed disabled:opacity-30 disabled:hover:bg-transparent disabled:hover:text-[var(--md-sys-color-on-surface-variant)]';

let draftIdCounter = 0;

function nextDraftId(prefix: string): string {
  draftIdCounter += 1;
  return `${prefix}-${draftIdCounter}`;
}

function emptyPoint(): ScatterDraftPoint {
  return { id: nextDraftId('point'), x: '', y: '' };
}

function draftFromSpec(spec: ChartSpec): ChartDraft {
  const title = spec.title ?? '';
  if (spec.type === 'scatter') {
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
          y: typeof value === 'number' ? String(value) : '',
        };
      });
      return {
        id: nextDraftId('series'),
        name: item.name,
        points: points.length > 0 ? points : [emptyPoint()],
      };
    });
    return {
      type: 'scatter',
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
    type: spec.type,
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

function categoryToScatter(draft: CategoryDraft): ScatterDraft {
  const rowCount = Math.max(1, draft.labels.length);
  return {
    type: 'scatter',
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

function scatterToCategory(draft: ScatterDraft, type: CategoryChartType): CategoryDraft {
  const rowCount = Math.max(1, ...draft.series.map((series) => series.points.length));
  const firstPoints = draft.series[0]?.points ?? [];
  const labels = Array.from({ length: rowCount }, (_, index) => {
    const x = firstPoints[index]?.x.trim() ?? '';
    return x || `点 ${index + 1}`;
  });
  return {
    type,
    title: draft.title,
    labels,
    series: draft.series.map((series) => ({
      id: nextDraftId('series'),
      name: series.name,
      values: Array.from({ length: rowCount }, (_, index) => series.points[index]?.y ?? ''),
    })),
  };
}

function switchDraftType(draft: ChartDraft, nextType: ChartType): ChartDraft {
  if (draft.type === nextType) return draft;
  if (nextType === 'scatter') {
    return draft.type === 'scatter' ? draft : categoryToScatter(draft);
  }
  if (draft.type === 'scatter') return scatterToCategory(draft, nextType);
  return { ...draft, type: nextType };
}

interface DraftValidation {
  spec: ChartSpec | null;
  invalidValueCount: number;
  incompleteCount: number;
}

/**
 * Converts the string-backed editing grid into a valid ChartSpec. Rows with a
 * non-numeric cell or a missing value are skipped (and counted for the inline
 * hint) so partially edited tables never produce NaN values in the chart.
 */
function validateDraft(draft: ChartDraft): DraftValidation {
  if (draft.type === 'scatter') {
    let invalidValueCount = 0;
    let incompleteCount = 0;
    const series: ChartSpec['series'] = [];
    draft.series.forEach((item, seriesIndex) => {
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
    const spec: ChartSpec = { type: 'scatter', series };
    const title = draft.title.trim();
    if (title) spec.title = title;
    return { spec, invalidValueCount, incompleteCount };
  }

  const visibleSeries = draft.type === 'pie' ? draft.series.slice(0, 1) : draft.series;
  let invalidValueCount = 0;
  let incompleteCount = 0;
  const labels: string[] = [];
  const seriesData: number[][] = visibleSeries.map(() => []);

  draft.labels.forEach((label, rowIndex) => {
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
      if (!Number.isFinite(numeric)) {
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
  const spec: ChartSpec = {
    type: draft.type,
    labels,
    series: visibleSeries.map((item, seriesIndex) => ({
      name: item.name.trim() || `系列 ${seriesIndex + 1}`,
      data: seriesData[seriesIndex],
    })),
  };
  const title = draft.title.trim();
  if (title) spec.title = title;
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

export function ChartBuilderModal({ open, onOpenChange, onInsert }: ChartBuilderModalProps) {
  const [draft, setDraft] = useState<ChartDraft>(() => draftFromSpec(CHART_TEMPLATES[0].spec));
  const titleInputId = useId();
  const templateSelectId = useId();
  const wasOpenRef = useRef(open);

  // Start over from a clean template every time the modal is re-opened.
  useEffect(() => {
    if (open && !wasOpenRef.current) setDraft(draftFromSpec(CHART_TEMPLATES[0].spec));
    wasOpenRef.current = open;
  }, [open]);

  const validation = useMemo(() => validateDraft(draft), [draft]);
  const deferredSpec = useDeferredValue(validation.spec);
  const previewSpec = useDebouncedValue(deferredSpec, 180);
  const previewMarkdown = useMemo(
    () => (previewSpec ? '```chart\n' + JSON.stringify(previewSpec, null, 2) + '\n```' : ''),
    [previewSpec],
  );
  const previewUpdating = previewSpec !== validation.spec;

  const hints: string[] = [];
  if (validation.invalidValueCount > 0) {
    hints.push(`有 ${validation.invalidValueCount} 个数值无法识别（已高亮标出），所在行会被跳过。`);
  }
  if (validation.incompleteCount > 0) {
    hints.push(`有 ${validation.incompleteCount} 行尚未填写完整，暂不进入预览。`);
  }
  if (!validation.spec) hints.push('请至少填写一行有效数据，才能插入图表。');

  const setTitle = (value: string) => setDraft((prev) => ({ ...prev, title: value }));

  const changeType = (nextType: ChartType) =>
    setDraft((prev) => switchDraftType(prev, nextType));

  const loadTemplate = (templateId: string) => {
    const template = CHART_TEMPLATES.find((item) => item.id === templateId);
    if (template) setDraft(draftFromSpec(template.spec));
  };

  const updateCategoryLabel = (rowIndex: number, value: string) => {
    setDraft((prev) => {
      if (prev.type === 'scatter') return prev;
      return {
        ...prev,
        labels: prev.labels.map((label, index) => (index === rowIndex ? value : label)),
      };
    });
  };

  const updateCategoryValue = (seriesIndex: number, rowIndex: number, value: string) => {
    setDraft((prev) => {
      if (prev.type === 'scatter') return prev;
      return {
        ...prev,
        series: prev.series.map((series, index) =>
          index === seriesIndex
            ? {
                ...series,
                values: series.values.map((cell, cellIndex) =>
                  cellIndex === rowIndex ? value : cell,
                ),
              }
            : series,
        ),
      };
    });
  };

  const updateSeriesName = (seriesIndex: number, value: string) => {
    setDraft((prev) => {
      if (prev.type === 'scatter') {
        return {
          ...prev,
          series: prev.series.map((series, index) =>
            index === seriesIndex ? { ...series, name: value } : series,
          ),
        };
      }
      return {
        ...prev,
        series: prev.series.map((series, index) =>
          index === seriesIndex ? { ...series, name: value } : series,
        ),
      };
    });
  };

  const addSeries = () => {
    setDraft((prev) => {
      if (prev.type === 'scatter') {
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
      if (prev.type === 'scatter') {
        return { ...prev, series: prev.series.filter((_, index) => index !== seriesIndex) };
      }
      return { ...prev, series: prev.series.filter((_, index) => index !== seriesIndex) };
    });
  };

  const addCategoryRow = () => {
    setDraft((prev) => {
      if (prev.type === 'scatter') return prev;
      return {
        ...prev,
        labels: [...prev.labels, ''],
        series: prev.series.map((series) => ({ ...series, values: [...series.values, ''] })),
      };
    });
  };

  const removeCategoryRow = (rowIndex: number) => {
    setDraft((prev) => {
      if (prev.type === 'scatter' || prev.labels.length <= 1) return prev;
      return {
        ...prev,
        labels: prev.labels.filter((_, index) => index !== rowIndex),
        series: prev.series.map((series) => ({
          ...series,
          values: series.values.filter((_, index) => index !== rowIndex),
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
      if (prev.type !== 'scatter') return prev;
      return {
        ...prev,
        series: prev.series.map((series, sIndex) =>
          sIndex === seriesIndex
            ? {
                ...series,
                points: series.points.map((point, pIndex) =>
                  pIndex === pointIndex
                    ? {
                        ...point,
                        x: axis === 'x' ? value : point.x,
                        y: axis === 'y' ? value : point.y,
                      }
                    : point,
                ),
              }
            : series,
        ),
      };
    });
  };

  const addScatterPoint = (seriesIndex: number) => {
    setDraft((prev) => {
      if (prev.type !== 'scatter') return prev;
      return {
        ...prev,
        series: prev.series.map((series, index) =>
          index === seriesIndex ? { ...series, points: [...series.points, emptyPoint()] } : series,
        ),
      };
    });
  };

  const removeScatterPoint = (seriesIndex: number, pointIndex: number) => {
    setDraft((prev) => {
      if (prev.type !== 'scatter') return prev;
      return {
        ...prev,
        series: prev.series.map((series, index) =>
          index === seriesIndex && series.points.length > 1
            ? { ...series, points: series.points.filter((_, pIndex) => pIndex !== pointIndex) }
            : series,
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
      ? '有效数据仍可插入，问题行会被跳过。'
      : '数据有效，可以插入图表。'
    : '请至少填写一行有效数据。';
  const dataDescription =
    draft.type === 'pie' && draft.series.length > 1
      ? '饼图只使用第一个系列的数据；切换回其他样式后其余系列仍会保留。'
      : TYPE_DESCRIPTIONS[draft.type];

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/55 backdrop-blur-xs" />
        <Dialog.Content className="fixed left-1/2 top-1/2 z-50 flex h-[min(720px,90dvh)] max-h-[90dvh] w-[min(980px,96vw)] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-3xl border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-low)] shadow-2xl focus:outline-none">
          <div className="flex shrink-0 items-start justify-between gap-3 border-b border-[var(--md-sys-color-outline-variant)] px-4 py-3.5 md:px-5">
            <div className="min-w-0">
              <Dialog.Title className="flex items-center gap-2 text-jj-15 font-semibold text-[var(--md-sys-color-on-surface)]">
                <ChartColumnBig className="h-4 w-4 text-[var(--md-sys-color-primary)]" />
                插入图表
              </Dialog.Title>
              <Dialog.Description className="mt-0.5 text-jj-11 leading-snug text-[var(--md-sys-color-on-surface-variant)]">
                选择样式、编辑数据，右侧实时预览。插入后会生成可继续编辑的图表卡片。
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

          <div className="grid min-h-0 flex-1 grid-cols-1 overflow-y-auto md:grid-cols-[minmax(0,1.05fr)_minmax(0,0.95fr)] md:grid-rows-[minmax(0,1fr)] md:overflow-hidden">
            <div className="min-h-0 space-y-4 p-4 md:overflow-y-auto md:p-5">
              <section className="space-y-1.5">
                <div className="text-jj-11 font-medium text-[var(--md-sys-color-on-surface-variant)]">
                  图表样式
                </div>
                <div className="grid grid-cols-5 gap-1.5" role="group" aria-label="图表样式">
                  {CHART_TYPE_OPTIONS.map((option) => {
                    const Icon = option.Icon;
                    const active = draft.type === option.type;
                    return (
                      <button
                        key={option.type}
                        type="button"
                        aria-pressed={active}
                        title={option.hint}
                        onClick={() => changeType(option.type)}
                        className={`flex flex-col items-center gap-1 rounded-xl border px-1 py-2 text-jj-11 transition-colors ${
                          active
                            ? 'border-[var(--md-sys-color-primary)] bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)]'
                            : 'border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container)] text-[var(--md-sys-color-on-surface-variant)] hover:bg-[var(--md-sys-color-surface-container-high)]'
                        }`}
                      >
                        <Icon className="h-4 w-4" />
                        <span>{option.label}</span>
                      </button>
                    );
                  })}
                </div>
                <p className="px-0.5 text-jj-10-5 leading-snug text-[var(--md-sys-color-on-surface-variant)]">
                  {TYPE_DESCRIPTIONS[draft.type]}
                </p>
              </section>

              <div className="flex flex-col gap-2.5 sm:flex-row sm:items-end">
                <div className="min-w-0 flex-1 space-y-1.5">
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
                    className={TEXT_INPUT_CLASS}
                  />
                </div>
                <div className="w-full space-y-1.5 sm:w-48">
                  <label
                    htmlFor={templateSelectId}
                    className="block text-jj-11 font-medium text-[var(--md-sys-color-on-surface-variant)]"
                  >
                    加载模板
                  </label>
                  <select
                    id={templateSelectId}
                    value=""
                    onChange={(event) => loadTemplate(event.target.value)}
                    className={TEXT_INPUT_CLASS}
                  >
                    <option value="" disabled>
                      选择示例模板…
                    </option>
                    {CHART_TEMPLATES.map((template) => (
                      <option key={template.id} value={template.id}>
                        {template.label} · {template.spec.title ?? template.hint}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <section className="space-y-2">
                <div>
                  <div className="text-jj-11 font-medium text-[var(--md-sys-color-on-surface-variant)]">
                    图表数据
                  </div>
                  <p className="mt-0.5 text-jj-10-5 leading-snug text-[var(--md-sys-color-on-surface-variant)]">
                    {dataDescription}
                  </p>
                </div>

                {draft.type === 'scatter' ? (
                  <>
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
                              onChange={(event) =>
                                updateSeriesName(seriesIndex, event.target.value)
                              }
                              className={SERIES_NAME_INPUT_CLASS}
                            />
                            {draft.series.length > 1 && (
                              <button
                                type="button"
                                onClick={() => removeSeries(seriesIndex)}
                                title={`删除系列 ${seriesIndex + 1}`}
                                aria-label={`删除系列 ${seriesIndex + 1}`}
                                className={ICON_BUTTON_CLASS}
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            )}
                          </div>
                          <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_1.75rem] items-center gap-1.5">
                            <span className="px-1 pb-0.5 text-jj-10-5 text-[var(--md-sys-color-on-surface-variant)]">
                              X 值
                            </span>
                            <span className="px-1 pb-0.5 text-jj-10-5 text-[var(--md-sys-color-on-surface-variant)]">
                              Y 值
                            </span>
                            <span className="sr-only">删除数据点</span>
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
                                      updateScatterPoint(
                                        seriesIndex,
                                        pointIndex,
                                        'x',
                                        event.target.value,
                                      )
                                    }
                                    className={`${CELL_INPUT_CLASS} ${
                                      xValid ? CELL_INPUT_VALID_BORDER : CELL_INPUT_INVALID
                                    }`}
                                  />
                                  <input
                                    type="text"
                                    inputMode="decimal"
                                    value={point.y}
                                    placeholder="Y"
                                    aria-label={`系列 ${seriesIndex + 1} 第 ${pointIndex + 1} 个点的 Y 值`}
                                    aria-invalid={yValid ? undefined : true}
                                    onChange={(event) =>
                                      updateScatterPoint(
                                        seriesIndex,
                                        pointIndex,
                                        'y',
                                        event.target.value,
                                      )
                                    }
                                    className={`${CELL_INPUT_CLASS} ${
                                      yValid ? CELL_INPUT_VALID_BORDER : CELL_INPUT_INVALID
                                    }`}
                                  />
                                  <button
                                    type="button"
                                    onClick={() => removeScatterPoint(seriesIndex, pointIndex)}
                                    disabled={series.points.length <= 1}
                                    title={
                                      series.points.length <= 1
                                        ? '至少保留一个数据点'
                                        : `删除第 ${pointIndex + 1} 个数据点`
                                    }
                                    aria-label={`删除第 ${pointIndex + 1} 个数据点`}
                                    className={ICON_BUTTON_CLASS}
                                  >
                                    <Trash2 className="h-3.5 w-3.5" />
                                  </button>
                                </Fragment>
                              );
                            })}
                          </div>
                          <button
                            type="button"
                            onClick={() => addScatterPoint(seriesIndex)}
                            className={`${ADD_BUTTON_CLASS} mt-2`}
                          >
                            <Plus className="h-3.5 w-3.5" />
                            添加数据点
                          </button>
                        </div>
                      ))}
                    </div>
                    <button type="button" onClick={addSeries} className={ADD_BUTTON_CLASS}>
                      <Plus className="h-3.5 w-3.5" />
                      添加系列
                    </button>
                  </>
                ) : (
                  <>
                    <div className="overflow-x-auto rounded-2xl border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-low)]/60 p-2">
                      <table className="w-full min-w-[320px] border-separate border-spacing-1 text-left">
                        <thead>
                          <tr>
                            <th
                              scope="col"
                              className="w-[32%] px-1 pb-1 align-bottom text-jj-10-5 font-medium text-[var(--md-sys-color-on-surface-variant)]"
                            >
                              {draft.type === 'pie' ? '标签' : '类别 / X 轴'}
                            </th>
                            {(draft.type === 'pie'
                              ? draft.series.slice(0, 1)
                              : draft.series
                            ).map((series, seriesIndex) => (
                              <th key={series.id} scope="col" className="px-0 pb-1 font-medium">
                                <div className="flex items-center gap-1">
                                  <input
                                    type="text"
                                    value={series.name}
                                    maxLength={30}
                                    placeholder={`系列 ${seriesIndex + 1}`}
                                    aria-label={`系列 ${seriesIndex + 1} 名称`}
                                    onChange={(event) =>
                                      updateSeriesName(seriesIndex, event.target.value)
                                    }
                                    className={SERIES_NAME_INPUT_CLASS}
                                  />
                                  {draft.type !== 'pie' && draft.series.length > 1 && (
                                    <button
                                      type="button"
                                      onClick={() => removeSeries(seriesIndex)}
                                      title={`删除系列 ${seriesIndex + 1}`}
                                      aria-label={`删除系列 ${seriesIndex + 1}`}
                                      className={ICON_BUTTON_CLASS}
                                    >
                                      <Trash2 className="h-3.5 w-3.5" />
                                    </button>
                                  )}
                                </div>
                              </th>
                            ))}
                            <th scope="col" className="w-7">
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
                                  onChange={(event) =>
                                    updateCategoryLabel(rowIndex, event.target.value)
                                  }
                                  className={`${CELL_INPUT_CLASS} ${CELL_INPUT_VALID_BORDER}`}
                                />
                              </td>
                              {(draft.type === 'pie'
                                ? draft.series.slice(0, 1)
                                : draft.series
                              ).map((series, seriesIndex) => {
                                const raw = series.values[rowIndex] ?? '';
                                const trimmed = raw.trim();
                                const invalid = trimmed !== '' && !Number.isFinite(Number(trimmed));
                                return (
                                  <td key={series.id}>
                                    <input
                                      type="text"
                                      inputMode="decimal"
                                      value={raw}
                                      placeholder="0"
                                      aria-label={`第 ${rowIndex + 1} 行 ${
                                        series.name.trim() || `系列 ${seriesIndex + 1}`
                                      } 数值`}
                                      aria-invalid={invalid ? true : undefined}
                                      onChange={(event) =>
                                        updateCategoryValue(
                                          seriesIndex,
                                          rowIndex,
                                          event.target.value,
                                        )
                                      }
                                      className={`${CELL_INPUT_CLASS} ${
                                        invalid ? CELL_INPUT_INVALID : CELL_INPUT_VALID_BORDER
                                      }`}
                                    />
                                  </td>
                                );
                              })}
                              <td>
                                <button
                                  type="button"
                                  onClick={() => removeCategoryRow(rowIndex)}
                                  disabled={draft.labels.length <= 1}
                                  title={
                                    draft.labels.length <= 1
                                      ? '至少保留一行数据'
                                      : `删除第 ${rowIndex + 1} 行`
                                  }
                                  aria-label={`删除第 ${rowIndex + 1} 行`}
                                  className={ICON_BUTTON_CLASS}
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
                      <button type="button" onClick={addCategoryRow} className={ADD_BUTTON_CLASS}>
                        <Plus className="h-3.5 w-3.5" />
                        添加一行
                      </button>
                      {draft.type !== 'pie' && (
                        <button type="button" onClick={addSeries} className={ADD_BUTTON_CLASS}>
                          <Plus className="h-3.5 w-3.5" />
                          添加系列
                        </button>
                      )}
                    </div>
                  </>
                )}

                {hints.length > 0 && (
                  <div className="space-y-1 rounded-xl border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container)] px-3 py-2">
                    {hints.map((hint, index) => (
                      <p
                        key={hint}
                        className={`text-jj-10-5 leading-relaxed ${
                          !validation.spec && index === hints.length - 1
                            ? 'text-[var(--md-sys-color-tertiary)]'
                            : 'text-[var(--md-sys-color-on-surface-variant)]'
                        }`}
                      >
                        {hint}
                      </p>
                    ))}
                  </div>
                )}
              </section>
            </div>

            <div className="flex min-h-0 flex-col gap-2 border-t border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface)]/55 p-4 md:overflow-y-auto md:border-l md:border-t-0 md:p-5">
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
              {previewSpec ? (
                <MarkdownNotePreview content={previewMarkdown} />
              ) : (
                <div className="flex min-h-[260px] flex-1 flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-[var(--md-sys-color-outline-variant)] px-5 py-8 text-center">
                  <ChartColumnBig className="h-7 w-7 text-[var(--md-sys-color-on-surface-variant)] opacity-60" />
                  <p className="text-jj-12 text-[var(--md-sys-color-on-surface-variant)]">
                    录入至少一行有效数据后，这里会实时显示图表预览
                  </p>
                </div>
              )}
              <p className="shrink-0 text-jj-10-5 leading-relaxed text-[var(--md-sys-color-on-surface-variant)]">
                插入后会生成一个可编辑的笔记卡片，图表以 chart 代码块保存，可在卡片中继续修改数据。
              </p>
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
