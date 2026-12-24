import { useState, type ReactNode } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { Plus, Table2, Trash2, X } from 'lucide-react';
import { InlineMath } from '../MathMarkdown';
import { rectangular, pasteCells, type TableData } from '@/utils/diagram/tableEditing';

interface Props {
  initial?: TableData;
  onSave: (data: TableData) => void;
  onClose: () => void;
  headerSlot?: ReactNode;
}

export function TableBuilder({ initial, onSave, onClose, headerSlot }: Props) {
  const [cells, set] = useState(() => initial ? rectangular([initial.headers, ...initial.rows])
    : [['列 1', '列 2', '列 3'], ['', '', ''], ['', '', '']]);
  const [separators, setSeparators] = useState(initial?.separators);
  const headers = cells[0];
  const removeColumn = (c: number) => {
    set(cells.map(row => row.filter((_, j) => j !== c)));
    setSeparators(separators?.filter((_, j) => j !== c));
  };
  const edit = (r: number, c: number, value: string) =>
    set(cells.map((row, i) => i === r ? row.map((v, j) => j === c ? value : v) : row));
  return <Dialog.Root open onOpenChange={open => { if (!open) onClose(); }}>
    <Dialog.Portal>
      <Dialog.Overlay className="fixed inset-0 z-50 bg-[var(--md-sys-color-scrim)]/55" />
      <Dialog.Content data-slot="dialog-content" data-testid="table-builder" className="flow-builder table-builder">
        <header>
          <Dialog.Title className="flex items-center gap-2 text-sm font-semibold"><Table2 size={18} />{initial ? '编辑表格' : '插入表格'}</Dialog.Title>
          {headerSlot}
          <Dialog.Close aria-label="关闭表格编辑器"><X size={16} /></Dialog.Close>
        </header>
        <div className="min-h-0 flex-1 overflow-auto overscroll-contain p-3 space-y-3 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" onClick={() => set([...cells, headers.map(() => '')])}><Plus size={14} />添加行</button>
            <button type="button" onClick={() => set(cells.map(row => [...row, '']))}><Plus size={14} />添加列</button>
            <span>{cells.length} 行 × {headers.length} 列</span>
          </div>
          <Dialog.Description>首行为表头。可粘贴多行多列，支持 Markdown 和 $LaTeX$。</Dialog.Description>
          <div className="overflow-x-auto">
            <table aria-label="表格数据" className="w-full">
              <thead><tr><th />{headers.map((_, c) => <th key={c}>
                <button type="button" aria-label={'删除第 ' + (c+1) + ' 列'} disabled={headers.length === 1}
                  onClick={() => removeColumn(c)}>第 {c+1} 列 <Trash2 size={13} /></button>
              </th>)}</tr></thead>
              <tbody>{cells.map((row, r) => <tr key={r}>
                <th className="whitespace-nowrap">{r === 0 ? '表头' :
                  <button type="button" aria-label={'删除数据行 ' + r} onClick={() => set(cells.filter((_, i) => i !== r))}>
                    {r} <Trash2 size={13} /></button>}</th>
                {row.map((cell, c) => <td key={c} className="min-w-32 p-0.5"><input value={cell}
                  className="w-full" aria-label={(r ? '数据行 ' + r : '表头') + ' 第 ' + (c+1) + ' 列'}
                  onChange={e => edit(r, c, e.target.value)}
                  onPaste={e => {
                    const text = e.clipboardData.getData('text/plain');
                    if (!/[\t\n\r]/.test(text)) return;
                    e.preventDefault();
                    set(pasteCells(cells, r, c, text));
                  }} /></td>)}
              </tr>)}</tbody>
            </table>
          </div>
          <div className="overflow-x-auto"><table className="w-full text-left" aria-label="表格预览">
            <tbody>{cells.map((row, r) => <tr key={r} className={r ? '' : 'bg-[var(--md-sys-color-secondary-container)] font-semibold'}>
              {row.map((value, c) => <td key={c} className="p-2 border border-[var(--md-sys-color-outline-variant)]"><InlineMath text={value} /></td>)}
            </tr>)}</tbody>
          </table></div>
        </div>
        <footer><Dialog.Close>取消</Dialog.Close>
          <button type="button" className="flow-save" onClick={() => onSave({headers, rows: cells.slice(1), separators})}>
            {initial ? '保存表格' : '插入表格'}
          </button>
        </footer>
      </Dialog.Content>
    </Dialog.Portal>
  </Dialog.Root>;
}
