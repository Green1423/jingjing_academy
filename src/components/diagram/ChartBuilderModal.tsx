import {
  useDeferredValue,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { ChartColumn, ChartColumnBig, X } from 'lucide-react';
import { serializeChartFence } from '@/utils/chartMarkdown';
import { MarkdownNotePreview } from '@/components/MarkdownNotePreview';
import {
  CHART_CATEGORIES,
  CHART_TEMPLATES,
  findChartCategoryForSubtype,
  findChartSubtype,
  type ChartCategoryOption,
  type ChartSpec,
} from '@/utils/chartTemplates';
import { CATEGORY_ICONS } from './chartBuilder/categoryIcons';
import {
  CategoryEditor,
  GaugeEditor,
  MatrixEditor,
  NetworkEditor,
  ScatterEditor,
} from './chartBuilder/ChartDataEditors';
import {
  categoryLabelPlaceholder,
  categoryLabelTitle,
  dataDescriptionFor,
} from './chartBuilder/descriptions';
import {
  draftFromSpec,
  emptyMatrixSeries,
  emptyPoint,
  isCategoryDraft,
  isFirstSeriesOnly,
  isMatrixDraft,
  isNetworkDraft,
  isScatterDraft,
  matrixFieldsForType,
  nextDraftId,
  shapeForType,
  switchSubtype,
  type CategoryDraft,
  type ChartDraft,
  type MatrixDraft,
  type NetworkDraft,
  type ScatterDraft,
} from './chartBuilder/draftModel';
import { NON_NEGATIVE_TYPES, validateDraft } from './chartBuilder/draftValidation';
import { TEXT_FIELD_CLASS } from './chartBuilder/styles';

export interface ChartBuilderModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onInsert: (spec: ChartSpec) => void;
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
    () => (previewSpec ? serializeChartFence(previewSpec) : ''),
    [previewSpec],
  );
  const previewUpdating = previewSpec !== validation.spec;
  const firstSeriesOnly = isFirstSeriesOnly(subtype);
  const shape = shapeForType(subtype.type);
  const isScatter = shape === 'scatter';
  const isGauge = subtype.type === 'gauge';
  const isMatrix = shape === 'matrix';
  const isNetwork = shape === 'network';

  const hints: string[] = [];
  if (validation.invalidValueCount > 0) {
    if (isMatrix) {
      hints.push(
        `有 ${validation.invalidValueCount} 行数值无效或大小关系不符合要求（已高亮标出），所在行会被跳过。`,
      );
    } else if (isNetwork) {
      hints.push(
        `有 ${validation.invalidValueCount} 个节点值或链接数值无效（已高亮标出），对应项会被跳过。`,
      );
    } else {
      hints.push(
        `有 ${validation.invalidValueCount} 个数值无法识别（已高亮标出），所在行会被跳过。${
          NON_NEGATIVE_TYPES.has(subtype.type) ? '此类图表不接受负数。' : ''
        }`,
      );
    }
  }
  if (validation.incompleteCount > 0) {
    hints.push(
      isNetwork
        ? `有 ${validation.incompleteCount} 条链接尚未选择起点和终点，或缺少必填的数值，暂不进入预览。`
        : `有 ${validation.incompleteCount} 行尚未填写完整，暂不进入预览。`,
    );
  }
  if ((validation.invalidDateCount ?? 0) > 0) {
    hints.push(
      `有 ${validation.invalidDateCount} 行日期无效（需为 YYYY-MM-DD 格式的真实日期，例如 2026-03-15），所在行会被跳过。`,
    );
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
      if (!isCategoryDraft(prev)) return prev;
      return {
        ...prev,
        labels: prev.labels.map((label, index) => (index === rowIndex ? value : label)),
      };
    });
  };

  const updateCategoryValue = (seriesIndex: number, rowIndex: number, value: string) => {
    setDraft((prev) => {
      if (!isCategoryDraft(prev)) return prev;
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
      if (isMatrixDraft(prev)) {
        return {
          ...prev,
          series: prev.series.map((item, index) =>
            index === seriesIndex ? { ...item, name: value } : item,
          ),
        };
      }
      if (!isCategoryDraft(prev)) return prev;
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
      if (isMatrixDraft(prev)) {
        return {
          ...prev,
          series: [
            ...prev.series,
            emptyMatrixSeries(
              prev.labels.length,
              matrixFieldsForType(findChartSubtype(prev.subtypeId).type).length,
              `系列 ${prev.series.length + 1}`,
            ),
          ],
        };
      }
      if (!isCategoryDraft(prev)) return prev;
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
      if (isScatterDraft(prev)) {
        if (prev.series.length <= 1) return prev;
        return { ...prev, series: prev.series.filter((_, index) => index !== seriesIndex) };
      }
      if (isMatrixDraft(prev)) {
        if (prev.series.length <= 1) return prev;
        return { ...prev, series: prev.series.filter((_, index) => index !== seriesIndex) };
      }
      if (!isCategoryDraft(prev) || prev.series.length <= 1) return prev;
      return { ...prev, series: prev.series.filter((_, index) => index !== seriesIndex) };
    });
  };

  const addCategoryRow = () => {
    setDraft((prev) => {
      if (isMatrixDraft(prev)) {
        const fieldCount = matrixFieldsForType(
          findChartSubtype(prev.subtypeId).type,
        ).length;
        return {
          ...prev,
          labels: [...prev.labels, ''],
          series: prev.series.map((item) => ({
            ...item,
            cells: [...item.cells, Array.from({ length: fieldCount }, () => '')],
          })),
        };
      }
      if (!isCategoryDraft(prev)) return prev;
      return {
        ...prev,
        labels: [...prev.labels, ''],
        series: prev.series.map((item) => ({ ...item, values: [...item.values, ''] })),
      };
    });
  };

  const removeCategoryRow = (rowIndex: number) => {
    setDraft((prev) => {
      if (isMatrixDraft(prev)) {
        if (prev.labels.length <= 1) return prev;
        return {
          ...prev,
          labels: prev.labels.filter((_, index) => index !== rowIndex),
          series: prev.series.map((item) => ({
            ...item,
            cells: item.cells.filter((_, index) => index !== rowIndex),
          })),
        };
      }
      if (!isCategoryDraft(prev) || prev.labels.length <= 1) return prev;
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

  const updateMatrixLabel = (rowIndex: number, value: string) => {
    setDraft((prev) => {
      if (!isMatrixDraft(prev)) return prev;
      return {
        ...prev,
        labels: prev.labels.map((label, index) => (index === rowIndex ? value : label)),
      };
    });
  };

  const updateMatrixCell = (
    seriesIndex: number,
    rowIndex: number,
    fieldIndex: number,
    value: string,
  ) => {
    setDraft((prev) => {
      if (!isMatrixDraft(prev)) return prev;
      return {
        ...prev,
        series: prev.series.map((item, sIndex) =>
          sIndex === seriesIndex
            ? {
                ...item,
                cells: item.cells.map((row, rIndex) =>
                  rIndex === rowIndex
                    ? row.map((cell, cIndex) => (cIndex === fieldIndex ? value : cell))
                    : row,
                ),
              }
            : item,
        ),
      };
    });
  };

  const addNetworkNode = () => {
    setDraft((prev) => {
      if (!isNetworkDraft(prev)) return prev;
      return {
        ...prev,
        nodes: [
          ...prev.nodes,
          { id: nextDraftId('node'), name: `节点 ${prev.nodes.length + 1}`, value: '' },
        ],
      };
    });
  };

  const updateNetworkNodeName = (nodeId: string, value: string) => {
    setDraft((prev) => {
      if (!isNetworkDraft(prev)) return prev;
      return {
        ...prev,
        nodes: prev.nodes.map((node) =>
          node.id === nodeId ? { ...node, name: value } : node,
        ),
      };
    });
  };

  const updateNetworkNodeValue = (nodeId: string, value: string) => {
    setDraft((prev) => {
      if (!isNetworkDraft(prev)) return prev;
      return {
        ...prev,
        nodes: prev.nodes.map((node) =>
          node.id === nodeId ? { ...node, value } : node,
        ),
      };
    });
  };

  const removeNetworkNode = (nodeId: string) => {
    setDraft((prev) => {
      if (!isNetworkDraft(prev) || prev.nodes.length <= 1) return prev;
      return {
        ...prev,
        nodes: prev.nodes.filter((node) => node.id !== nodeId),
        links: prev.links.filter(
          (link) => link.sourceId !== nodeId && link.targetId !== nodeId,
        ),
      };
    });
  };

  const addNetworkLink = () => {
    setDraft((prev) => {
      if (!isNetworkDraft(prev)) return prev;
      const isSankey = findChartSubtype(prev.subtypeId).type === 'sankey';
      return {
        ...prev,
        links: [
          ...prev.links,
          {
            id: nextDraftId('link'),
            sourceId: prev.nodes[0]?.id ?? '',
            targetId: prev.nodes[1]?.id ?? '',
            value: isSankey ? '1' : '',
          },
        ],
      };
    });
  };

  const updateNetworkLink = (
    linkId: string,
    field: 'sourceId' | 'targetId' | 'value',
    value: string,
  ) => {
    setDraft((prev) => {
      if (!isNetworkDraft(prev)) return prev;
      return {
        ...prev,
        links: prev.links.map((link) => {
          if (link.id !== linkId) return link;
          if (field === 'sourceId') return { ...link, sourceId: value };
          if (field === 'targetId') return { ...link, targetId: value };
          return { ...link, value };
        }),
      };
    });
  };

  const removeNetworkLink = (linkId: string) => {
    setDraft((prev) => {
      if (!isNetworkDraft(prev)) return prev;
      return { ...prev, links: prev.links.filter((link) => link.id !== linkId) };
    });
  };

  const handleInsert = () => {
    if (!validation.spec) return;
    onInsert(validation.spec);
  };

  const hasSkipped =
    validation.invalidValueCount > 0 ||
    validation.incompleteCount > 0 ||
    (validation.invalidDateCount ?? 0) > 0;
  const statusText = validation.spec
    ? hasSkipped
      ? '有效数据仍可插入，有问题的行会被跳过。'
      : '数据有效，可以插入图表。'
    : validation.message || '请至少填写一行有效数据。';

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-[var(--md-sys-color-scrim)]/55" />
        <Dialog.Content data-slot="dialog-content" className="fixed left-1/2 top-1/2 z-50 flex h-[min(780px,92dvh)] max-h-[92dvh] w-[min(1240px,96vw)] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-3xl border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-low)] shadow-2xl focus:outline-none">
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
                  ) : isMatrix ? (
                    <MatrixEditor
                      draft={draft as MatrixDraft}
                      onLabelChange={updateMatrixLabel}
                      onCellChange={updateMatrixCell}
                      onSeriesNameChange={updateSeriesName}
                      onAddRow={addCategoryRow}
                      onRemoveRow={removeCategoryRow}
                      onAddSeries={addSeries}
                      onRemoveSeries={removeSeries}
                    />
                  ) : isNetwork ? (
                    <NetworkEditor
                      draft={draft as NetworkDraft}
                      isSankey={subtype.type === 'sankey'}
                      onNodeNameChange={updateNetworkNodeName}
                      onNodeValueChange={updateNetworkNodeValue}
                      onAddNode={addNetworkNode}
                      onRemoveNode={removeNetworkNode}
                      onLinkChange={updateNetworkLink}
                      onAddLink={addNetworkLink}
                      onRemoveLink={removeNetworkLink}
                    />
                  ) : (
                    <CategoryEditor
                      draft={draft as CategoryDraft}
                      firstSeriesOnly={firstSeriesOnly}
                      dateLabels={subtype.type === 'calendar'}
                      labelTitle={categoryLabelTitle(subtype)}
                      labelPlaceholder={(index) => categoryLabelPlaceholder(subtype, index)}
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
                  className="jj-btn-sm rounded-full border border-[var(--md-sys-color-outline-variant)] px-4 text-jj-12 font-medium text-[var(--md-sys-color-on-surface-variant)] transition-colors hover:bg-[var(--md-sys-color-surface-container-high)]"
                >
                  取消
                </button>
              </Dialog.Close>
              <button
                type="button"
                disabled={!validation.spec}
                onClick={handleInsert}
                title={validation.spec ? '插入图表卡片' : '请先填写有效的图表数据'}
                className="jj-btn-sm inline-flex items-center gap-1.5 rounded-full bg-[var(--md-sys-color-primary)] px-4 text-jj-12 font-medium text-[var(--md-sys-color-on-primary)] transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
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
