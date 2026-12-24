import React, { useRef } from 'react';
import { DiagramEdits } from '../diagram/DiagramEdits';
import { ShapeIcon, shapes } from './SlideShape';
import { ImageSourceMenu } from '../MaterialImagePicker';
import { TableBuilder } from '../diagram/TableBuilder';
import { Upload } from 'lucide-react';
import type { SlideBlock } from '@/types/models';
import { withSlideText } from '@/utils/slideText';
import { asTextBlock } from '@/utils/slideHome';
import { TextBoxPresets } from './SlideHomeRibbon';
import type { SlideThemeId } from './slidePresets';
import type { SlideHome } from './useSlideHome';
import type { UpdateActiveFrameBlocks } from './slideEditorTypes';

interface SlideBlockContentEditorProps {
  home: SlideHome;
  slideTheme: SlideThemeId;
  selectedBlock: SlideBlock;
  updateActiveFrameBlocks: UpdateActiveFrameBlocks;
  onImageUpload: (file: File | null) => void;
}

/** Type-specific content editors for the selected block: text, callout, table or image. */
export const SlideBlockContentEditor: React.FC<SlideBlockContentEditorProps> = ({
  home, slideTheme, selectedBlock: rawBlock,
  updateActiveFrameBlocks,
  onImageUpload,
}) => {
  const selectedBlock = asTextBlock(rawBlock);
  const [editTable, setEditTable] = React.useState<string>();
  const fileInputRef = useRef<HTMLInputElement>(null);

  return (
    <>
      {selectedBlock.style?.shape && <div role="group" aria-label="更换形状" className="space-y-1 text-xs">
        <b>更换形状</b>
        <div className="grid grid-cols-4 gap-1">
          {(Object.keys(shapes) as (keyof typeof shapes)[]).map(shape =>
            <button type="button" key={shape} aria-label={'改为' + shapes[shape][0]} title={shapes[shape][0]}
              aria-pressed={selectedBlock.style?.shape === shape}
              className="flex justify-center rounded-lg p-2 aria-pressed:bg-[var(--md-sys-color-secondary-container)]"
              onClick={() => updateActiveFrameBlocks(bs => bs.map(b => b.id === selectedBlock.id
                ? { ...b, style: { ...b.style, shape } } : b))}>
              <ShapeIcon shape={shape} />
            </button>)}
        </div>
      </div>}
      {/* Text / Markdown Editor */}
      {selectedBlock.style?.pageNumber && <p className="text-xs">幻灯片编号随页面顺序自动更新</p>}
      {selectedBlock.content.kind === 'text' && !selectedBlock.style?.pageNumber && (
        <DiagramEdits markdown={selectedBlock.content.markdown} onChange={md =>
          updateActiveFrameBlocks(bs => bs.map(b => b.id === selectedBlock.id ? withSlideText(asTextBlock(b), md) : b))}>
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-jj-11 text-[var(--md-sys-color-on-surface-variant)]">
              {selectedBlock.style?.shape ? '形状内文字' : 'Markdown / LaTeX'}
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
                          ? withSlideText(asTextBlock(b), nextMd)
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
            key={selectedBlock.id}
            ref={home.editor}
            onFocus={home.clearTextRange}
            aria-label="文字内容"
            rows={6}
            value={selectedBlock.content.markdown}
            onChange={(e) => {
              const md = e.target.value;
              updateActiveFrameBlocks((bs) =>
                bs.map((b) =>
                  b.id === selectedBlock.id
                    ? withSlideText(asTextBlock(b), md)
                    : b,
                ),
              );
            }}
            className="w-full p-2.5 rounded-xl bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] font-mono text-xs outline-none focus:border-[var(--md-sys-color-primary)] resize-y"
          />
        </div>
        </DiagramEdits>
      )}

      {home.isText && <TextBoxPresets home={home} theme={slideTheme} />}

      {/* Table Editor */}
      {selectedBlock.content.kind === 'table' && (
        <>
          <button type="button" data-edit-table="" aria-haspopup="dialog" className="slide-command" onClick={() => setEditTable(selectedBlock.id)}>
            编辑表格
          </button>
          <span className="ml-2 text-xs">{selectedBlock.content.rows.length + 1} 行 × {selectedBlock.content.headers.length} 列</span>
          {editTable === selectedBlock.id && <TableBuilder initial={selectedBlock.content}
            onClose={() => setEditTable(undefined)} onSave={({ headers, rows }) => {
              updateActiveFrameBlocks(bs => bs.map(b => b.id === selectedBlock.id && b.content.kind === 'table'
                ? { ...b, content: { ...b.content, headers, rows } } : b));
              setEditTable(undefined);
            }} />}
        </>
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
              data-edit-image=""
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
          <input ref={fileInputRef} type="file" accept="image/*" hidden onChange={e => {
            onImageUpload(e.target.files?.[0] ?? null);
            e.target.value = '';
          }} />
          <ImageSourceMenu key={selectedBlock.id} onLocal={() => fileInputRef.current?.click()} onPick={onImageUpload}>
            <button type="button"
              className="w-full py-2 rounded-xl border border-dashed border-[var(--md-sys-color-outline-variant)] hover:border-[var(--md-sys-color-primary)] flex items-center justify-center gap-1.5 text-xs">
              <Upload className="size-3.5" />更换图片
            </button>
          </ImageSourceMenu>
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
