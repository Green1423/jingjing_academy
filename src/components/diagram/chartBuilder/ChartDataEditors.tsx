import React, { Fragment } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { findChartSubtype, parseChartCalendarDate } from '@/utils/chartTemplates';
import {
  matrixFieldsForType,
  type CategoryDraft,
  type MatrixDraft,
  type NetworkDraft,
  type ScatterDraft,
} from './draftModel';
import { matrixRelationInvalid } from './draftValidation';
import {
  ADD_BUTTON_CLASS,
  DELETE_BUTTON_CLASS,
  INPUT_CELL_CLASS,
  INPUT_INVALID_BORDER,
  INPUT_VALID_BORDER,
  SERIES_NAME_CLASS,
  TEXT_FIELD_CLASS,
} from './styles';

interface ScatterEditorProps {
  draft: ScatterDraft;
  onUpdateName: (seriesIndex: number, value: string) => void;
  onUpdatePoint: (seriesIndex: number, pointIndex: number, axis: 'x' | 'y' | 'size', value: string) => void;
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
export const ScatterEditor: React.FC<ScatterEditorProps> = ({
  draft,
  onUpdateName,
  onUpdatePoint,
  onAddPoint,
  onRemovePoint,
  onAddSeries,
  onRemoveSeries,
}) => {
  const variant = findChartSubtype(draft.subtypeId).variant;
  const showSize = variant === 'bubble' || variant === 'bubbleGradient' ||
    draft.series.some(s => s.points.some(p => p.size !== undefined));
  const GRID_COLS = showSize ? 'grid grid-cols-[repeat(3,minmax(0,1fr))_2rem] items-center gap-1'
    : 'grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_2rem] items-center gap-2';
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
            {showSize && <span className="text-jj-10-5">大小</span>}
            <span aria-hidden="true" className="h-4" />
            {series.points.map((point, pointIndex) => {
              const sizeValid = !point.size?.trim() || Number.isFinite(Number(point.size));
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
                  {showSize && <input type="text" inputMode="decimal" value={point.size ?? ''}
                    placeholder="自动" aria-label={'系列 ' + (seriesIndex + 1) + ' 第 ' + (pointIndex + 1) + ' 个点大小'}
                    aria-invalid={sizeValid ? undefined : true}
                    onChange={e => onUpdatePoint(seriesIndex, pointIndex, 'size', e.target.value)}
                    className={INPUT_CELL_CLASS + ' ' + (sizeValid ? INPUT_VALID_BORDER : INPUT_INVALID_BORDER)} />}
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
  onPasteCells: (row: number, column: number, text: string) => void;
  draft: CategoryDraft;
  firstSeriesOnly: boolean;
  dateLabels: boolean;
  labelTitle: string;
  labelPlaceholder: (rowIndex: number) => string;
  onLabelChange: (rowIndex: number, value: string) => void;
  onValueChange: (seriesIndex: number, rowIndex: number, value: string) => void;
  onSeriesNameChange: (seriesIndex: number, value: string) => void;
  onAddRow: () => void;
  onRemoveRow: (rowIndex: number) => void;
  onAddSeries: () => void;
  onRemoveSeries: (seriesIndex: number) => void;
}

export const CategoryEditor: React.FC<CategoryEditorProps> = ({
  draft, onPasteCells,
  firstSeriesOnly,
  dateLabels,
  labelTitle,
  labelPlaceholder,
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
                {labelTitle}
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
          <tbody onPaste={e => {
            if (!(e.target instanceof HTMLInputElement)) return;
            const cell = e.target.closest('td');
            const row = cell?.closest('tr');
            const data = e.clipboardData.getData('text/plain');
            if (!row || !cell || !/[\t\r\n]/.test(data)) return;
            e.preventDefault();
            onPasteCells(row.sectionRowIndex, cell.cellIndex, data);
          }}>
            {draft.labels.map((label, rowIndex) => (
              <tr key={rowIndex}>
                <td>
                  <input
                    type="text"
                    value={label}
                    placeholder={labelPlaceholder(rowIndex)}
                    aria-label={`第 ${rowIndex + 1} 行标签`}
                    aria-invalid={
                      dateLabels &&
                      label.trim() !== '' &&
                      !parseChartCalendarDate(label.trim())
                        ? true
                        : undefined
                    }
                    onChange={(event) => onLabelChange(rowIndex, event.target.value)}
                    className={`${INPUT_CELL_CLASS} ${
                      dateLabels &&
                      label.trim() !== '' &&
                      !parseChartCalendarDate(label.trim())
                        ? INPUT_INVALID_BORDER
                        : INPUT_VALID_BORDER
                    }`}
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

export const GaugeEditor: React.FC<GaugeEditorProps> = ({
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

interface MatrixEditorProps {
  draft: MatrixDraft;
  onLabelChange: (rowIndex: number, value: string) => void;
  onCellChange: (
    seriesIndex: number,
    rowIndex: number,
    fieldIndex: number,
    value: string,
  ) => void;
  onSeriesNameChange: (seriesIndex: number, value: string) => void;
  onAddRow: () => void;
  onRemoveRow: (rowIndex: number) => void;
  onAddSeries: () => void;
  onRemoveSeries: (seriesIndex: number) => void;
}

/**
 * Candlestick / boxplot rows need several numeric columns per category. The
 * header cells, label cells and inputs share one explicit CSS grid so every
 * field (and the delete button) stays aligned, even when a series is added.
 * The column captions are real rendered cells, not screen-reader-only text.
 */
export const MatrixEditor: React.FC<MatrixEditorProps> = ({
  draft,
  onLabelChange,
  onCellChange,
  onSeriesNameChange,
  onAddRow,
  onRemoveRow,
  onAddSeries,
  onRemoveSeries,
}) => {
  const type = findChartSubtype(draft.subtypeId).type;
  const fields = matrixFieldsForType(type);
  const fieldCount = fields.length;
  const isCandlestick = type === 'candlestick';
  const isLines = type === 'lines';
  const numericColumnCount = draft.series.length * fieldCount;
  const deleteColumn = 2 + numericColumnCount;
  const gridTemplateColumns = `minmax(84px, 1.1fr) ${Array.from(
    { length: numericColumnCount },
    () => 'minmax(56px, 1fr)',
  ).join(' ')} 2rem`;
  const labelTitle = isCandlestick ? '日期 / 时段' : isLines ? '名称（可选）' : '类别';
  const labelPlaceholder = isCandlestick ? '日期或时段' : isLines ? '路径名称' : '类别名称';
  const sampleValues = isCandlestick
    ? ['68', '70', '67', '71']
    : isLines
      ? ['0', '0', '1', '1']
      : ['60', '64', '70', '73', '80'];

  return (
    <div className="space-y-2">
      <div className="overflow-x-auto rounded-2xl border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-low)]/60 p-2">
        <div
          role="group"
          aria-label={isCandlestick ? 'K线数据表' : isLines ? '路径数据表' : '箱线数据表'}
          className="grid min-w-[500px] items-center gap-x-2 gap-y-1"
          style={{ gridTemplateColumns }}
        >
          <div
            className="self-end px-1 pb-1 text-jj-10-5 font-medium text-[var(--md-sys-color-on-surface-variant)]"
            style={{ gridColumn: 1, gridRow: '1 / span 2' }}
          >
            {labelTitle}
          </div>
          {draft.series.map((series, seriesIndex) => {
            const startColumn = 2 + seriesIndex * fieldCount;
            return (
              <div
                key={series.id}
                className="flex min-w-0 items-center gap-1"
                style={{ gridColumn: `${startColumn} / span ${fieldCount}`, gridRow: 1 }}
              >
                <input
                  type="text"
                  value={series.name}
                  maxLength={30}
                  placeholder={`系列 ${seriesIndex + 1}`}
                  aria-label={`系列 ${seriesIndex + 1} 名称`}
                  onChange={(event) => onSeriesNameChange(seriesIndex, event.target.value)}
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
            );
          })}
          {draft.series.flatMap((series, seriesIndex) =>
            fields.map((field, fieldIndex) => (
              <div
                key={`${series.id}-header-${fieldIndex}`}
                title={field.hint}
                className="px-1 pb-0.5 text-jj-10-5 font-medium text-[var(--md-sys-color-on-surface-variant)]"
                style={{
                  gridColumn: 2 + seriesIndex * fieldCount + fieldIndex,
                  gridRow: 2,
                }}
              >
                {field.label}
              </div>
            )),
          )}
          <div
            aria-hidden="true"
            style={{ gridColumn: deleteColumn, gridRow: '1 / span 2' }}
          />
          {draft.labels.map((label, rowIndex) => (
            <Fragment key={`matrix-row-${rowIndex}`}>
              <input
                type="text"
                value={label}
                maxLength={24}
                placeholder={labelPlaceholder}
                aria-label={`第 ${rowIndex + 1} 行标签`}
                onChange={(event) => onLabelChange(rowIndex, event.target.value)}
                className={`${INPUT_CELL_CLASS} ${INPUT_VALID_BORDER}`}
                style={{ gridColumn: 1, gridRow: rowIndex + 3 }}
              />
              {draft.series.flatMap((series, seriesIndex) => {
                const rawCells = fields.map((_, fieldIndex) =>
                  String(series.cells[rowIndex]?.[fieldIndex] ?? ''),
                );
                const relationInvalid = matrixRelationInvalid(type, rawCells);
                return rawCells.map((raw, fieldIndex) => {
                  const trimmed = raw.trim();
                  const syntaxInvalid =
                    trimmed !== '' && !Number.isFinite(Number(trimmed));
                  const invalid = syntaxInvalid || relationInvalid;
                  return (
                    <input
                      key={`${series.id}-${rowIndex}-${fieldIndex}`}
                      type="text"
                      inputMode="decimal"
                      value={raw}
                      placeholder={sampleValues[fieldIndex]}
                      aria-label={`第 ${rowIndex + 1} 行 ${
                        series.name.trim() || `系列 ${seriesIndex + 1}`
                      } ${fields[fieldIndex].label}`}
                      aria-invalid={invalid ? true : undefined}
                      onChange={(event) =>
                        onCellChange(
                          seriesIndex,
                          rowIndex,
                          fieldIndex,
                          event.target.value,
                        )
                      }
                      className={`${INPUT_CELL_CLASS} ${
                        invalid ? INPUT_INVALID_BORDER : INPUT_VALID_BORDER
                      }`}
                      style={{
                        gridColumn: 2 + seriesIndex * fieldCount + fieldIndex,
                        gridRow: rowIndex + 3,
                      }}
                    />
                  );
                });
              })}
              <button
                type="button"
                onClick={() => onRemoveRow(rowIndex)}
                disabled={draft.labels.length <= 1}
                title={
                  draft.labels.length <= 1
                    ? '至少保留一行数据'
                    : `删除第 ${rowIndex + 1} 行`
                }
                aria-label={`删除第 ${rowIndex + 1} 行`}
                className={DELETE_BUTTON_CLASS}
                style={{ gridColumn: deleteColumn, gridRow: rowIndex + 3 }}
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </Fragment>
          ))}
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" onClick={onAddRow} className={ADD_BUTTON_CLASS}>
          <Plus className="h-3.5 w-3.5" />
          添加一行
        </button>
        <button type="button" onClick={onAddSeries} className={ADD_BUTTON_CLASS}>
          <Plus className="h-3.5 w-3.5" />
          添加系列
        </button>
      </div>
    </div>
  );
};

interface NetworkEditorProps {
  draft: NetworkDraft;
  isSankey: boolean;
  onNodeNameChange: (nodeId: string, value: string) => void;
  onNodeValueChange: (nodeId: string, value: string) => void;
  onAddNode: () => void;
  onRemoveNode: (nodeId: string) => void;
  onLinkChange: (linkId: string, field: 'sourceId' | 'targetId' | 'value', value: string) => void;
  onAddLink: () => void;
  onRemoveLink: (linkId: string) => void;
}

/**
 * Structured node / link editor shared by graph and sankey charts. Links
 * reference node ids (not names) so renaming a node keeps its edges, and the
 * source/target selects only offer nodes that actually exist.
 */
export const NetworkEditor: React.FC<NetworkEditorProps> = ({
  draft,
  isSankey,
  onNodeNameChange,
  onNodeValueChange,
  onAddNode,
  onRemoveNode,
  onLinkChange,
  onAddLink,
  onRemoveLink,
}) => {
  const nameCounts = new Map<string, number>();
  for (const node of draft.nodes) {
    const name = node.name.trim();
    if (name) nameCounts.set(name, (nameCounts.get(name) ?? 0) + 1);
  }
  const nodeIds = new Set(draft.nodes.map((node) => node.id));
  return (
    <div className="space-y-3">
      <section className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <div className="text-jj-10-5 font-medium text-[var(--md-sys-color-on-surface-variant)]">
            节点
          </div>
          <span className="text-jj-10 text-[var(--md-sys-color-on-surface-variant)]">
            共 {draft.nodes.length} 个
          </span>
        </div>
        <div className="rounded-2xl border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-low)]/60 p-2">
          <div
            role="group"
            aria-label="节点列表"
            className={`grid items-center gap-2 ${
              isSankey
                ? 'grid-cols-[minmax(0,1fr)_2rem]'
                : 'grid-cols-[minmax(0,1fr)_minmax(72px,0.6fr)_2rem]'
            }`}
          >
            <span className="px-1 pb-0.5 text-jj-10-5 text-[var(--md-sys-color-on-surface-variant)]">
              节点名称
            </span>
            {!isSankey && (
              <span className="px-1 pb-0.5 text-jj-10-5 text-[var(--md-sys-color-on-surface-variant)]">
                节点值（可选）
              </span>
            )}
            <span aria-hidden="true" className="h-4" />
            {draft.nodes.map((node, nodeIndex) => {
              const trimmedName = node.name.trim();
              const duplicateName =
                trimmedName !== '' && (nameCounts.get(trimmedName) ?? 0) > 1;
              const rawValue = node.value.trim();
              const valueInvalid =
                !isSankey && rawValue !== '' && !Number.isFinite(Number(rawValue));
              return (
                <Fragment key={node.id}>
                  <input
                    type="text"
                    value={node.name}
                    maxLength={30}
                    placeholder={`节点 ${nodeIndex + 1}`}
                    aria-label={`节点 ${nodeIndex + 1} 名称`}
                    aria-invalid={duplicateName ? true : undefined}
                    onChange={(event) => onNodeNameChange(node.id, event.target.value)}
                    className={`${INPUT_CELL_CLASS} ${
                      duplicateName ? INPUT_INVALID_BORDER : INPUT_VALID_BORDER
                    }`}
                  />
                  {!isSankey && (
                    <input
                      type="text"
                      inputMode="decimal"
                      value={node.value}
                      placeholder="可选"
                      aria-label={`节点 ${nodeIndex + 1} 数值（可选）`}
                      aria-invalid={valueInvalid ? true : undefined}
                      onChange={(event) => onNodeValueChange(node.id, event.target.value)}
                      className={`${INPUT_CELL_CLASS} ${
                        valueInvalid ? INPUT_INVALID_BORDER : INPUT_VALID_BORDER
                      }`}
                    />
                  )}
                  <button
                    type="button"
                    onClick={() => onRemoveNode(node.id)}
                    disabled={draft.nodes.length <= 1}
                    title={
                      draft.nodes.length <= 1
                        ? '至少保留一个节点'
                        : `删除节点 ${nodeIndex + 1}（同时删除它的链接）`
                    }
                    aria-label={`删除节点 ${nodeIndex + 1}`}
                    className={DELETE_BUTTON_CLASS}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </Fragment>
              );
            })}
          </div>
          <button type="button" onClick={onAddNode} className={`${ADD_BUTTON_CLASS} mt-2`}>
            <Plus className="h-3.5 w-3.5" />
            添加节点
          </button>
        </div>
      </section>

      <section className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <div className="text-jj-10-5 font-medium text-[var(--md-sys-color-on-surface-variant)]">
            链接（起点 → 终点 → 数值）
          </div>
          <span className="text-jj-10 text-[var(--md-sys-color-on-surface-variant)]">
            共 {draft.links.length} 条
          </span>
        </div>
        <div className="rounded-2xl border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-low)]/60 p-2">
          <div
            role="group"
            aria-label="链接列表"
            className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(64px,0.6fr)_2rem] items-center gap-2"
          >
            <span className="px-1 pb-0.5 text-jj-10-5 text-[var(--md-sys-color-on-surface-variant)]">
              起点
            </span>
            <span className="px-1 pb-0.5 text-jj-10-5 text-[var(--md-sys-color-on-surface-variant)]">
              终点
            </span>
            <span className="px-1 pb-0.5 text-jj-10-5 text-[var(--md-sys-color-on-surface-variant)]">
              {isSankey ? '流量（> 0）' : '权重（可选）'}
            </span>
            <span aria-hidden="true" className="h-4" />
            {draft.links.length === 0 && (
              <p className="col-span-4 px-1 py-1.5 text-jj-10-5 leading-snug text-[var(--md-sys-color-on-surface-variant)]">
                还没有链接，点击「添加链接」连接两个节点。
              </p>
            )}
            {draft.links.map((link, linkIndex) => {
              const raw = link.value.trim();
              const numeric = Number(raw);
              const valueInvalid =
                raw !== '' && (!Number.isFinite(numeric) || (isSankey && numeric <= 0));
              const sourceMissing = !nodeIds.has(link.sourceId);
              const targetMissing = !nodeIds.has(link.targetId);
              return (
                <Fragment key={link.id}>
                  <select
                    value={link.sourceId}
                    aria-label={`第 ${linkIndex + 1} 条链接的起点`}
                    aria-invalid={sourceMissing ? true : undefined}
                    onChange={(event) =>
                      onLinkChange(link.id, 'sourceId', event.target.value)
                    }
                    className={`${INPUT_CELL_CLASS} ${
                      sourceMissing ? INPUT_INVALID_BORDER : INPUT_VALID_BORDER
                    }`}
                  >
                    {sourceMissing && <option value={link.sourceId}>请选择节点</option>}
                    {draft.nodes.map((node, nodeIndex) => (
                      <option key={node.id} value={node.id}>
                        {node.name.trim() || `未命名节点 ${nodeIndex + 1}`}
                      </option>
                    ))}
                  </select>
                  <select
                    value={link.targetId}
                    aria-label={`第 ${linkIndex + 1} 条链接的终点`}
                    aria-invalid={targetMissing ? true : undefined}
                    onChange={(event) =>
                      onLinkChange(link.id, 'targetId', event.target.value)
                    }
                    className={`${INPUT_CELL_CLASS} ${
                      targetMissing ? INPUT_INVALID_BORDER : INPUT_VALID_BORDER
                    }`}
                  >
                    {targetMissing && <option value={link.targetId}>请选择节点</option>}
                    {draft.nodes.map((node, nodeIndex) => (
                      <option key={node.id} value={node.id}>
                        {node.name.trim() || `未命名节点 ${nodeIndex + 1}`}
                      </option>
                    ))}
                  </select>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={link.value}
                    placeholder={isSankey ? '流量' : '可选'}
                    aria-label={`第 ${linkIndex + 1} 条链接的${isSankey ? '流量' : '权重'}`}
                    aria-invalid={valueInvalid ? true : undefined}
                    onChange={(event) => onLinkChange(link.id, 'value', event.target.value)}
                    className={`${INPUT_CELL_CLASS} ${
                      valueInvalid ? INPUT_INVALID_BORDER : INPUT_VALID_BORDER
                    }`}
                  />
                  <button
                    type="button"
                    onClick={() => onRemoveLink(link.id)}
                    title={`删除第 ${linkIndex + 1} 条链接`}
                    aria-label={`删除第 ${linkIndex + 1} 条链接`}
                    className={DELETE_BUTTON_CLASS}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </Fragment>
              );
            })}
          </div>
          <button type="button" onClick={onAddLink} className={`${ADD_BUTTON_CLASS} mt-2`}>
            <Plus className="h-3.5 w-3.5" />
            添加链接
          </button>
        </div>
      </section>
    </div>
  );
};
