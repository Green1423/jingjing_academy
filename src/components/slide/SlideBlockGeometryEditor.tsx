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
  isDiagram: boolean;
  onArrange: (order: import('@/utils/slideHome').Arrange) => void;
  selectedBlock: SlideBlock;
  updateActiveFrameBlocks: UpdateActiveFrameBlocks;
}

/**
 * Geometry and layout helpers for the selected block: text font scaling,
 * safe-margin alignment shortcuts and exact 1920×1080 coordinates.
 */
export const SlideBlockGeometryEditor: React.FC<SlideBlockGeometryEditorProps> = ({
  selectedBlock, onArrange, isDiagram,
  updateActiveFrameBlocks,
}) => {
  return (
    <div className="pt-2 border-t border-[var(--md-sys-color-outline-variant)]/60 space-y-2">
      {!isDiagram && (selectedBlock.content.kind === 'text' || selectedBlock.content.kind === 'callout') && (
        <div className="space-y-1">
          <div className="text-jj-11 text-[var(--md-sys-color-on-surface-variant)]">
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
                  className={`py-1 rounded-full text-jj-11 font-medium ${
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
        <div className="text-jj-11 text-[var(--md-sys-color-on-surface-variant)]">
          画布对齐辅助
        </div>
        <div className="grid grid-cols-5 gap-1">
          <button
            type="button"
            onClick={() => onArrange('left')}
            className="p-1.5 rounded-lg bg-[var(--md-sys-color-surface-container)] hover:bg-[var(--md-sys-color-surface-container-high)] flex justify-center"
            title="左对齐安全边距 (X=72)"
          >
            <AlignLeft className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => onArrange('center')}
            className="p-1.5 rounded-lg bg-[var(--md-sys-color-surface-container)] hover:bg-[var(--md-sys-color-surface-container-high)] flex justify-center"
            title="水平居中"
          >
            <AlignCenterHorizontal className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => onArrange('right')}
            className="p-1.5 rounded-lg bg-[var(--md-sys-color-surface-container)] hover:bg-[var(--md-sys-color-surface-container-high)] flex justify-center"
            title="右对齐安全边距"
          >
            <AlignRight className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => onArrange('top')}
            className="p-1.5 rounded-lg bg-[var(--md-sys-color-surface-container)] hover:bg-[var(--md-sys-color-surface-container-high)] flex justify-center"
            title="顶对齐安全边距 (Y=48)"
          >
            <AlignStartVertical className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => onArrange('middle')}
            className="p-1.5 rounded-lg bg-[var(--md-sys-color-surface-container)] hover:bg-[var(--md-sys-color-surface-container-high)] flex justify-center"
            title="垂直居中"
          >
            <AlignCenterVertical className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      <div className="text-jj-11 text-[var(--md-sys-color-on-surface-variant)]">
        精确位置与尺寸（1920 × 1080）
      </div>
      <div className="grid grid-cols-2 gap-2 text-jj-11">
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
              data-slide-position={field}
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
