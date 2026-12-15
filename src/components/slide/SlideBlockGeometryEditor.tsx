import React from 'react';
import {
  AlignCenterHorizontal,
  AlignCenterVertical,
  AlignLeft,
  AlignRight,
  AlignStartVertical,
} from 'lucide-react';
import type { SlideBlock } from '@/types/models';
import type { UpdateActiveFrameBlocks } from './slideEditorTypes';

interface SlideBlockGeometryEditorProps {
  selectedBlock: SlideBlock;
  updateActiveFrameBlocks: UpdateActiveFrameBlocks;
}

/**
 * Geometry and layout helpers for the selected block: text font scaling,
 * safe-margin alignment shortcuts and exact 1920×1080 coordinates.
 */
export const SlideBlockGeometryEditor: React.FC<SlideBlockGeometryEditorProps> = ({
  selectedBlock,
  updateActiveFrameBlocks,
}) => {
  return (
    <div className="pt-2 border-t border-[var(--md-sys-color-outline-variant)]/60 space-y-2">
      {selectedBlock.content.kind === 'text' && (
        <div className="space-y-1">
          <div className="text-[11px] text-[var(--md-sys-color-on-surface-variant)]">
            文字字号缩放
          </div>
          <div className="grid grid-cols-3 gap-1 p-1 rounded-full bg-[var(--md-sys-color-surface-container)]">
            {(
              [
                { scale: 0.85, label: '紧凑' },
                { scale: 1.0, label: '标准' },
                { scale: 1.2, label: '放大' },
              ] as const
            ).map((opt) => {
              const active = Math.abs((selectedBlock.fontScale ?? 1.0) - opt.scale) < 0.05;
              return (
                <button
                  key={opt.label}
                  type="button"
                  onClick={() =>
                    updateActiveFrameBlocks((bs) =>
                      bs.map((b) =>
                        b.id === selectedBlock.id ? { ...b, fontScale: opt.scale } : b,
                      ),
                    )
                  }
                  className={`py-1 rounded-full text-[11px] font-medium ${
                    active
                      ? 'bg-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-primary)]'
                      : 'text-[var(--md-sys-color-on-surface-variant)]'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>
      )}

      <div className="space-y-1">
        <div className="text-[11px] text-[var(--md-sys-color-on-surface-variant)]">
          画布对齐辅助
        </div>
        <div className="grid grid-cols-5 gap-1">
          <button
            type="button"
            onClick={() =>
              updateActiveFrameBlocks((bs) =>
                bs.map((b) => (b.id === selectedBlock.id ? { ...b, x: 72 } : b)),
              )
            }
            className="p-1.5 rounded-lg bg-[var(--md-sys-color-surface-container)] hover:bg-[var(--md-sys-color-surface-container-high)] flex justify-center"
            title="左对齐安全边距 (X=72)"
          >
            <AlignLeft className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() =>
              updateActiveFrameBlocks((bs) =>
                bs.map((b) =>
                  b.id === selectedBlock.id
                    ? { ...b, x: Math.round((1920 - b.width) / 2) }
                    : b,
                ),
              )
            }
            className="p-1.5 rounded-lg bg-[var(--md-sys-color-surface-container)] hover:bg-[var(--md-sys-color-surface-container-high)] flex justify-center"
            title="水平居中"
          >
            <AlignCenterHorizontal className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() =>
              updateActiveFrameBlocks((bs) =>
                bs.map((b) =>
                  b.id === selectedBlock.id
                    ? { ...b, x: Math.max(0, Math.round(1848 - b.width)) }
                    : b,
                ),
              )
            }
            className="p-1.5 rounded-lg bg-[var(--md-sys-color-surface-container)] hover:bg-[var(--md-sys-color-surface-container-high)] flex justify-center"
            title="右对齐安全边距"
          >
            <AlignRight className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() =>
              updateActiveFrameBlocks((bs) =>
                bs.map((b) => (b.id === selectedBlock.id ? { ...b, y: 48 } : b)),
              )
            }
            className="p-1.5 rounded-lg bg-[var(--md-sys-color-surface-container)] hover:bg-[var(--md-sys-color-surface-container-high)] flex justify-center"
            title="顶对齐安全边距 (Y=48)"
          >
            <AlignStartVertical className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() =>
              updateActiveFrameBlocks((bs) =>
                bs.map((b) =>
                  b.id === selectedBlock.id
                    ? { ...b, y: Math.round((1080 - b.height) / 2) }
                    : b,
                ),
              )
            }
            className="p-1.5 rounded-lg bg-[var(--md-sys-color-surface-container)] hover:bg-[var(--md-sys-color-surface-container-high)] flex justify-center"
            title="垂直居中"
          >
            <AlignCenterVertical className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      <div className="text-[11px] text-[var(--md-sys-color-on-surface-variant)]">
        精确位置与尺寸（1920 × 1080）
      </div>
      <div className="grid grid-cols-2 gap-2 text-[11px]">
        {(
          [
            { field: 'x', label: 'X' },
            { field: 'y', label: 'Y' },
            { field: 'width', label: '宽度 W' },
            { field: 'height', label: '高度 H' },
          ] as const
        ).map(({ field, label }) => (
          <label key={field} className="space-y-1">
            <span className="text-[var(--md-sys-color-on-surface-variant)]">{label}</span>
            <input
              type="number"
              step={10}
              value={Math.round(selectedBlock[field])}
              onChange={(e) => {
                const v = Number(e.target.value) || 0;
                updateActiveFrameBlocks((bs) =>
                  bs.map((b) => (b.id === selectedBlock.id ? { ...b, [field]: v } : b)),
                );
              }}
              className="w-full px-2.5 py-1 rounded-lg bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] font-mono outline-none focus:border-[var(--md-sys-color-primary)]"
            />
          </label>
        ))}
      </div>
    </div>
  );
};
