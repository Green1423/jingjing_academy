import React, { useRef } from 'react';
import { Upload, X } from 'lucide-react';
import type { SlideBlock } from '@/types/models';
import { CALLOUT_TONES } from './slidePresets';
import type { UpdateActiveFrameBlocks } from './slideEditorTypes';

interface SlideBlockContentEditorProps {
  selectedBlock: SlideBlock;
  updateActiveFrameBlocks: UpdateActiveFrameBlocks;
  onImageUpload: (file: File | null) => void;
}

/** Type-specific content editors for the selected block: text, callout, table or image. */
export const SlideBlockContentEditor: React.FC<SlideBlockContentEditorProps> = ({
  selectedBlock,
  updateActiveFrameBlocks,
  onImageUpload,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);

  return (
    <>
      {/* Text / Markdown Editor */}
      {selectedBlock.content.kind === 'text' && (
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-jj-11 text-[var(--md-sys-color-on-surface-variant)]">
              Markdown / LaTeX
            </span>
            <div className="flex items-center gap-1">
              {[
                { label: '+公式', snippet: '\n\n$$a^2 + b^2 = c^2$$' },
                { label: '+列表', snippet: '\n- 要点 1\n- 要点 2' },
              ].map((chip) => (
                <button
                  key={chip.label}
                  type="button"
                  onClick={() => {
                    if (selectedBlock.content.kind !== 'text') return;
                    const nextMd = `${selectedBlock.content.markdown}${chip.snippet}`;
                    updateActiveFrameBlocks((bs) =>
                      bs.map((b) =>
                        b.id === selectedBlock.id
                          ? { ...b, content: { kind: 'text', markdown: nextMd } }
                          : b,
                      ),
                    );
                  }}
                  className="px-2 py-0.5 rounded-full text-jj-10-5 bg-[var(--md-sys-color-surface-container-high)] hover:bg-[var(--md-sys-color-surface-container-highest)]"
                >
                  {chip.label}
                </button>
              ))}
            </div>
          </div>
          <textarea
            rows={9}
            value={selectedBlock.content.markdown}
            onChange={(e) => {
              const md = e.target.value;
              updateActiveFrameBlocks((bs) =>
                bs.map((b) =>
                  b.id === selectedBlock.id
                    ? { ...b, content: { kind: 'text', markdown: md } }
                    : b,
                ),
              );
            }}
            className="w-full p-2.5 rounded-xl bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] font-mono text-xs outline-none focus:border-[var(--md-sys-color-primary)] resize-y"
          />
        </div>
      )}

      {/* Callout Editor */}
      {selectedBlock.content.kind === 'callout' && (
        <div className="space-y-2.5 text-xs">
          <div className="space-y-1">
            <span className="text-jj-11 text-[var(--md-sys-color-on-surface-variant)]">
              标注主题色
            </span>
            <div className="grid grid-cols-2 gap-1.5">
              {Object.entries(CALLOUT_TONES).map(([toneKey, spec]) => (
                <button
                  key={toneKey}
                  type="button"
                  onClick={() =>
                    updateActiveFrameBlocks((bs) =>
                      bs.map((b) =>
                        b.id === selectedBlock.id && b.content.kind === 'callout'
                          ? { ...b, content: { ...b.content, tone: toneKey } }
                          : b,
                      ),
                    )
                  }
                  className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border text-jj-11 ${
                    selectedBlock.content.kind === 'callout' &&
                    selectedBlock.content.tone === toneKey
                      ? 'border-[var(--md-sys-color-primary)] bg-[var(--md-sys-color-primary-container)]/40 font-medium'
                      : 'border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container)]'
                  }`}
                >
                  <span
                    style={{ backgroundColor: spec.swatch }}
                    className="w-2.5 h-2.5 rounded-full shrink-0"
                  />
                  <span>{spec.label}</span>
                </button>
              ))}
            </div>
          </div>
          <label className="block space-y-1">
            <span className="text-jj-11 text-[var(--md-sys-color-on-surface-variant)]">
              标注标题
            </span>
            <input
              type="text"
              value={selectedBlock.content.title}
              onChange={(e) => {
                const title = e.target.value;
                updateActiveFrameBlocks((bs) =>
                  bs.map((b) =>
                    b.id === selectedBlock.id && b.content.kind === 'callout'
                      ? { ...b, content: { ...b.content, title } }
                      : b,
                  ),
                );
              }}
              className="w-full px-3 py-1.5 rounded-xl bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] outline-none focus:border-[var(--md-sys-color-primary)]"
            />
          </label>
          <label className="block space-y-1">
            <span className="text-jj-11 text-[var(--md-sys-color-on-surface-variant)]">
              标注正文（支持 Markdown / LaTeX）
            </span>
            <textarea
              rows={6}
              value={selectedBlock.content.body}
              onChange={(e) => {
                const body = e.target.value;
                updateActiveFrameBlocks((bs) =>
                  bs.map((b) =>
                    b.id === selectedBlock.id && b.content.kind === 'callout'
                      ? { ...b, content: { ...b.content, body } }
                      : b,
                  ),
                );
              }}
              className="w-full p-2.5 rounded-xl bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] font-mono text-xs outline-none focus:border-[var(--md-sys-color-primary)] resize-y"
            />
          </label>
        </div>
      )}

      {/* Table Editor */}
      {selectedBlock.content.kind === 'table' && (
        <div className="space-y-2.5 text-xs">
          <div className="flex items-center justify-between">
            <span className="text-jj-11 text-[var(--md-sys-color-on-surface-variant)]">
              表格数据（支持 $LaTeX$）
            </span>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() =>
                  updateActiveFrameBlocks((bs) =>
                    bs.map((b) => {
                      if (b.id !== selectedBlock.id || b.content.kind !== 'table') return b;
                      const cols = Math.max(1, b.content.headers.length);
                      return {
                        ...b,
                        content: {
                          ...b.content,
                          rows: [...b.content.rows, Array(cols).fill('新单元格')],
                        },
                      };
                    }),
                  )
                }
                className="px-2 py-0.5 rounded-full text-jj-10-5 bg-[var(--md-sys-color-surface-container-high)]"
              >
                + 行
              </button>
              <button
                type="button"
                onClick={() =>
                  updateActiveFrameBlocks((bs) =>
                    bs.map((b) => {
                      if (b.id !== selectedBlock.id || b.content.kind !== 'table') return b;
                      return {
                        ...b,
                        content: {
                          kind: 'table',
                          headers: [
                            ...b.content.headers,
                            `列 ${b.content.headers.length + 1}`,
                          ],
                          rows: b.content.rows.map((r) => [...r, '-']),
                        },
                      };
                    }),
                  )
                }
                className="px-2 py-0.5 rounded-full text-jj-10-5 bg-[var(--md-sys-color-surface-container-high)]"
              >
                + 列
              </button>
            </div>
          </div>

          {/* Headers */}
          <div className="space-y-1">
            <div className="text-jj-10-5 text-[var(--md-sys-color-on-surface-variant)]">
              表头
            </div>
            <div className="space-y-1">
              {selectedBlock.content.headers.map((h, ci) => (
                <div key={ci} className="flex items-center gap-1">
                  <input
                    type="text"
                    value={h}
                    onChange={(e) => {
                      const val = e.target.value;
                      updateActiveFrameBlocks((bs) =>
                        bs.map((b) => {
                          if (b.id !== selectedBlock.id || b.content.kind !== 'table')
                            return b;
                          const nextH = [...b.content.headers];
                          nextH[ci] = val;
                          return { ...b, content: { ...b.content, headers: nextH } };
                        }),
                      );
                    }}
                    className="flex-1 min-w-0 px-2 py-1 rounded-lg bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] outline-none"
                  />
                  {selectedBlock.content.kind === 'table' &&
                    selectedBlock.content.headers.length > 1 && (
                      <button
                        type="button"
                        onClick={() =>
                          updateActiveFrameBlocks((bs) =>
                            bs.map((b) => {
                              if (b.id !== selectedBlock.id || b.content.kind !== 'table')
                                return b;
                              return {
                                ...b,
                                content: {
                                  kind: 'table',
                                  headers: b.content.headers.filter((_, i) => i !== ci),
                                  rows: b.content.rows.map((r) =>
                                    r.filter((_, i) => i !== ci),
                                  ),
                                },
                              };
                            }),
                          )
                        }
                        className="p-1 text-[var(--md-sys-color-error)] hover:bg-[var(--md-sys-color-error-container)] rounded"
                        title="删除此列"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    )}
                </div>
              ))}
            </div>
          </div>

          {/* Rows */}
          <div className="space-y-1.5">
            <div className="text-jj-10-5 text-[var(--md-sys-color-on-surface-variant)]">
              数据行（{selectedBlock.content.rows.length} 行）
            </div>
            {selectedBlock.content.rows.map((row, ri) => (
              <div
                key={ri}
                className="p-2 rounded-xl bg-[var(--md-sys-color-surface-container)]/70 border border-[var(--md-sys-color-outline-variant)]/60 space-y-1"
              >
                <div className="flex items-center justify-between text-jj-10 text-[var(--md-sys-color-on-surface-variant)]">
                  <span>第 {ri + 1} 行</span>
                  <button
                    type="button"
                    onClick={() =>
                      updateActiveFrameBlocks((bs) =>
                        bs.map((b) => {
                          if (b.id !== selectedBlock.id || b.content.kind !== 'table')
                            return b;
                          return {
                            ...b,
                            content: {
                              ...b.content,
                              rows: b.content.rows.filter((_, idx) => idx !== ri),
                            },
                          };
                        }),
                      )
                    }
                    className="text-[var(--md-sys-color-error)] hover:underline"
                  >
                    删除
                  </button>
                </div>
                {selectedBlock.content.kind === 'table' &&
                  selectedBlock.content.headers.map((headerName, ci) => (
                    <input
                      key={ci}
                      type="text"
                      value={row[ci] ?? ''}
                      placeholder={headerName}
                      onChange={(e) => {
                        const val = e.target.value;
                        updateActiveFrameBlocks((bs) =>
                          bs.map((b) => {
                            if (b.id !== selectedBlock.id || b.content.kind !== 'table')
                              return b;
                            const tblContent = b.content;
                            const nextRows = tblContent.rows.map((r, rIdx) => {
                              if (rIdx !== ri) return r;
                              const copy = [...r];
                              while (copy.length < tblContent.headers.length) copy.push('');
                              copy[ci] = val;
                              return copy;
                            });
                            return { ...b, content: { ...tblContent, rows: nextRows } };
                          }),
                        );
                      }}
                      className="w-full px-2 py-1 rounded-lg bg-[var(--md-sys-color-surface-container-low)] border border-[var(--md-sys-color-outline-variant)] outline-none"
                    />
                  ))}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Image Editor */}
      {selectedBlock.content.kind === 'image' && (
        <div className="space-y-2.5 text-xs">
          <label className="block space-y-1">
            <span className="text-jj-11 text-[var(--md-sys-color-on-surface-variant)]">
              图片 URL 或 Data URL
            </span>
            <input
              type="text"
              value={selectedBlock.content.src}
              onChange={(e) => {
                const src = e.target.value;
                updateActiveFrameBlocks((bs) =>
                  bs.map((b) =>
                    b.id === selectedBlock.id && b.content.kind === 'image'
                      ? { ...b, content: { ...b.content, src } }
                      : b,
                  ),
                );
              }}
              placeholder="https://... 或点击下方上传"
              className="w-full px-2.5 py-1.5 rounded-xl font-mono bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] outline-none focus:border-[var(--md-sys-color-primary)]"
            />
          </label>
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={(e) => onImageUpload(e.target.files?.[0] ?? null)}
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="w-full py-2 rounded-xl border border-dashed border-[var(--md-sys-color-outline-variant)] hover:border-[var(--md-sys-color-primary)] flex items-center justify-center gap-1.5 text-xs"
          >
            <Upload className="w-3.5 h-3.5" />
            <span>上传本地图片</span>
          </button>
          <label className="block space-y-1">
            <span className="text-jj-11 text-[var(--md-sys-color-on-surface-variant)]">
              图注说明
            </span>
            <input
              type="text"
              value={selectedBlock.content.caption ?? ''}
              onChange={(e) => {
                const caption = e.target.value;
                updateActiveFrameBlocks((bs) =>
                  bs.map((b) =>
                    b.id === selectedBlock.id && b.content.kind === 'image'
                      ? { ...b, content: { ...b.content, caption } }
                      : b,
                  ),
                );
              }}
              placeholder="图 1：结构示意图"
              className="w-full px-2.5 py-1.5 rounded-xl bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] outline-none focus:border-[var(--md-sys-color-primary)]"
            />
          </label>
        </div>
      )}
    </>
  );
};
