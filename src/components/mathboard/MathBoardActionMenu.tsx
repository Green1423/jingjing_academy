import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import {
  Check, Copy, Download, LayoutGrid, Loader2, NotebookPen, Presentation,
  Settings2, Trash2, ZoomIn, ZoomOut,
} from 'lucide-react';
import { SafeDropdownContent } from '@/components/ui/SafeMenuContent';
import { SNAP_KINDS, SNAP_LABELS, type SnapKind } from '@/utils/mathboard/snap';

export type MathBoardInsertTarget = 'canvas' | 'note' | 'slide';

interface MathBoardActionMenuProps {
  is3D: boolean;
  exportingPng: boolean;
  copied: string | null;
  snapEnabled: boolean;
  snapKinds: SnapKind[];
  canClear: boolean;
  onInsert: (target: MathBoardInsertTarget) => void;
  onCopy: () => void;
  onExportSvg: () => void;
  onExportPng: () => void;
  onZoomOut: () => void;
  onZoomIn: () => void;
  onClear: () => void;
  onToggleSnap: () => void;
  onToggleSnapKind: (kind: SnapKind) => void;
}

/** Insert, export, zoom and 2D-snap menu in the math-board header. */
export function MathBoardActionMenu({
  is3D, exportingPng, copied, snapEnabled, snapKinds, canClear,
  onInsert, onCopy, onExportSvg, onExportPng, onZoomOut, onZoomIn, onClear,
  onToggleSnap, onToggleSnapKind,
}: MathBoardActionMenuProps) {
  return (
                <DropdownMenu.Root>

                <DropdownMenu.Trigger asChild>

                  <button

                    type="button"

                    data-testid="mb-more-trigger"

                    title="画板菜单：插入与导出"

                    aria-label="画板菜单：插入与导出"

                    className="p-2 rounded-full border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-low)] hover:bg-[var(--md-sys-color-surface-container-high)] transition-colors text-[var(--md-sys-color-on-surface-variant)]"

                  >

                    <Settings2 className="w-3.5 h-3.5" />

                  </button>

                </DropdownMenu.Trigger>

                <DropdownMenu.Portal>

                  <SafeDropdownContent data-slot="menu-content"

                    align="end"

                    sideOffset={8}

                    className="z-[60] w-64 p-1.5 rounded-2xl bg-[var(--md-sys-color-surface-container-high)] border border-[var(--md-sys-color-outline-variant)] shadow-2xl text-xs"

                  >

                    <DropdownMenu.Label className="px-3 py-1.5 text-jj-10 text-[var(--md-sys-color-on-surface-variant)]">插入</DropdownMenu.Label>

                    <DropdownMenu.Item data-testid="mb-insert-canvas" onSelect={() => onInsert('canvas')} className="px-3 py-2 rounded-xl outline-none cursor-pointer hover:bg-[var(--md-sys-color-surface-container-highest)] focus:bg-[var(--md-sys-color-surface-container-highest)] flex items-center gap-2">

                      <LayoutGrid className="w-3.5 h-3.5 text-[var(--md-sys-color-primary)]" />

                      <span>插入到画布</span>

                    </DropdownMenu.Item>

                    <DropdownMenu.Item data-testid="mb-insert-note" onSelect={() => onInsert('note')} className="px-3 py-2 rounded-xl outline-none cursor-pointer hover:bg-[var(--md-sys-color-surface-container-highest)] focus:bg-[var(--md-sys-color-surface-container-highest)] flex items-center gap-2">

                      <NotebookPen className="w-3.5 h-3.5 text-[var(--md-sys-color-tertiary)]" />

                      <span>插入到笔记</span>

                    </DropdownMenu.Item>

                    <DropdownMenu.Item data-testid="mb-insert-slide" onSelect={() => onInsert('slide')} className="px-3 py-2 rounded-xl outline-none cursor-pointer hover:bg-[var(--md-sys-color-surface-container-highest)] focus:bg-[var(--md-sys-color-surface-container-highest)] flex items-center gap-2">

                      <Presentation className="w-3.5 h-3.5 text-jj-amber" />

                      <span>插入到 Slide</span>

                    </DropdownMenu.Item>

                    <DropdownMenu.Item data-testid="mb-copy-fence" onSelect={() => onCopy()} className="px-3 py-2 rounded-xl outline-none cursor-pointer hover:bg-[var(--md-sys-color-surface-container-highest)] focus:bg-[var(--md-sys-color-surface-container-highest)] flex items-center gap-2">

                      {copied ? <Check className="w-3.5 h-3.5 text-[var(--md-sys-color-mastery)]" /> : <Copy className="w-3.5 h-3.5" />}

                      <span>{copied ? '已复制' : '复制为 Markdown'}</span>

                    </DropdownMenu.Item>

                    <DropdownMenu.Separator className="my-1 h-px bg-[var(--md-sys-color-outline-variant)]" />

                    <DropdownMenu.Label className="px-3 py-1.5 text-jj-10 text-[var(--md-sys-color-on-surface-variant)]">导出</DropdownMenu.Label>

                    <DropdownMenu.Item

                      data-testid="mb-export-svg"

                      onSelect={onExportSvg}

                      className="px-3 py-2 rounded-xl outline-none cursor-pointer hover:bg-[var(--md-sys-color-surface-container-highest)] focus:bg-[var(--md-sys-color-surface-container-highest)] flex items-center gap-2"

                    >

                      <Download className="w-3.5 h-3.5" />

                      <span>导出 SVG</span>

                    </DropdownMenu.Item>

                    <DropdownMenu.Item

                      data-testid="mb-export-png"

                      disabled={exportingPng}

                      onSelect={() => onExportPng()}

                      className="px-3 py-2 rounded-xl outline-none cursor-pointer hover:bg-[var(--md-sys-color-surface-container-highest)] focus:bg-[var(--md-sys-color-surface-container-highest)] flex items-center gap-2 disabled:opacity-45"

                    >

                      {exportingPng ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />}

                      <span>{exportingPng ? '正在导出 PNG…' : '导出 PNG'}</span>

                    </DropdownMenu.Item>

                    <DropdownMenu.Separator className="my-1 h-px bg-[var(--md-sys-color-outline-variant)] sm:hidden" />

                    <DropdownMenu.Item

                      onSelect={() => onZoomOut()}

                      className="sm:hidden px-3 py-2 rounded-xl outline-none cursor-pointer hover:bg-[var(--md-sys-color-surface-container-highest)] focus:bg-[var(--md-sys-color-surface-container-highest)] flex items-center gap-2"

                    >

                      <ZoomOut className="w-3.5 h-3.5" />

                      <span>缩小视图</span>

                    </DropdownMenu.Item>

                    <DropdownMenu.Item

                      onSelect={() => onZoomIn()}

                      className="sm:hidden px-3 py-2 rounded-xl outline-none cursor-pointer hover:bg-[var(--md-sys-color-surface-container-highest)] focus:bg-[var(--md-sys-color-surface-container-highest)] flex items-center gap-2"

                    >

                      <ZoomIn className="w-3.5 h-3.5" />

                      <span>放大视图</span>

                    </DropdownMenu.Item>

                    <DropdownMenu.Separator className="my-1 h-px bg-[var(--md-sys-color-outline-variant)]" />

                    <DropdownMenu.Item

                      data-testid="mb-clear"

                      disabled={!canClear}

                      onSelect={onClear}

                      className="px-3 py-2 rounded-xl outline-none cursor-pointer hover:bg-[var(--md-sys-color-surface-container-highest)] focus:bg-[var(--md-sys-color-surface-container-highest)] flex items-center gap-2 disabled:opacity-40 disabled:cursor-not-allowed"

                    >

                      <Trash2 className="w-3.5 h-3.5" />

                      <span>{is3D ? '清空 3D 场景对象' : '清空画板对象'}</span>

                    </DropdownMenu.Item>

                    {!is3D && (

                      <>

                      <DropdownMenu.CheckboxItem checked={snapEnabled}

                        data-testid="mb-toggle-snap"

                        onSelect={onToggleSnap}

                        className="px-3 py-2 rounded-xl outline-none cursor-pointer hover:bg-[var(--md-sys-color-surface-container-highest)] focus:bg-[var(--md-sys-color-surface-container-highest)] flex items-center gap-2"

                      >

                        <Check className={`w-3.5 h-3.5 ${snapEnabled ? 'text-[var(--md-sys-color-primary)]' : 'opacity-35'}`} />

                        <span>自动吸附：{snapEnabled ? '开' : '关'}</span>

                        <kbd className="ml-auto text-jj-10">S</kbd>

                      </DropdownMenu.CheckboxItem>

                      <DropdownMenu.Group aria-label="吸附类型" className="grid grid-cols-2 gap-1 px-1 pb-1">

                        {SNAP_KINDS.map(kind => (

                          <DropdownMenu.CheckboxItem key={kind} data-testid={'mb-snap-'+kind}

                            checked={snapKinds.includes(kind)}

                            onSelect={event => { event.preventDefault(); onToggleSnapKind(kind); }}

                            className="flex items-center gap-1.5 min-h-9 px-2 rounded-xl cursor-pointer outline-none focus:bg-[var(--md-sys-color-surface-container-highest)] data-[state=checked]:bg-[var(--md-sys-color-secondary-container)] data-[state=checked]:text-[var(--md-sys-color-on-secondary-container)]">

                            <Check aria-hidden className={snapKinds.includes(kind) ? 'size-3.5' : 'size-3.5 invisible'} />

                            {SNAP_LABELS[kind]}

                          </DropdownMenu.CheckboxItem>

                        ))}

                      </DropdownMenu.Group>

                      </>

                    )}

                  </SafeDropdownContent>

                </DropdownMenu.Portal>

              </DropdownMenu.Root>

  );
}
