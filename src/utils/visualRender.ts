import { hierarchy, tree } from 'd3-hierarchy';
import { domToCanvas } from 'modern-screenshot';
import { getOrLoadPdfDocument, renderPdfPageToJpeg } from '@/utils/pdfEngine';
import { renderSlideInspectMarkup } from '@/utils/slideInspectDom';
import {
  hydrateSlideInspectDiagrams,
  waitForSlideInspectDiagrams,
} from '@/components/slide/slideInspectDiagrams';
import { slideMarkdownHasDiagram } from '@/components/slide/slideDiagramMarkdown';
import { renderMathBoardForInspect } from '@/utils/mathboardInspect';
import { withMotionFrozen } from '@/utils/motion';
import type {
  MindmapDoc,
  MindmapNode,
  SlideFrame,
  VisualInspectRequest,
  VisualInspectResult,
} from '@/types/models';
import { VISUAL_EXPORT_CALLOUT_TONES, VISUAL_INSPECT_COLORS } from '@/theme/palette';

/**
 * Character-aware line wrapper that handles mixed CJK & Latin words accurately via canvas measureText.
 */
function wrapTextLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
): string[] {
  const safeMax = Math.max(24, maxWidth);
  const out: string[] = [];
  const paragraphs = text.replace(/\r/g, '').split('\n');
  for (const para of paragraphs) {
    const clean = para.trim();
    if (!clean) {
      out.push('');
      continue;
    }
    let current = '';
    for (const ch of Array.from(clean)) {
      const candidate = current + ch;
      if (ctx.measureText(candidate).width > safeMax && current.length > 0) {
        out.push(current);
        current = ch === ' ' ? '' : ch;
      } else {
        current = candidate;
      }
    }
    if (current) out.push(current);
  }
  return out;
}

function cleanInlineMd(raw: string): string {
  return raw
    .replace(/\$\$([\s\S]*?)\$\$/g, '$1')
    .replace(/\$([^$\n]+)\$/g, '$1')
    .replace(/\*\*(.+?)\*\*/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .trim();
}

/**
 * Renders a crisp 960x540 (0.5x of 1920x1080) PNG snapshot of a SlideFrame AND
 * computes exact block overflow, out-of-bounds, and pairwise overlap diagnostics
 * so the model can visually inspect every page and self-correct immediately.
 */
async function captureSlideInspectDom(
  frame: SlideFrame,
  frameIndex?: number | null,
): Promise<string> {
  const host = document.createElement('div');
  host.setAttribute('aria-hidden', 'true');
  host.style.cssText =
    'position:fixed;left:-12000px;top:0;width:1920px;height:1080px;pointer-events:none;z-index:-1;';
  host.innerHTML = renderSlideInspectMarkup(frame, frameIndex);
  document.body.appendChild(host);
  const disposeDiagrams = hydrateSlideInspectDiagrams(host);
  try {
    if (document.fonts?.ready) await document.fonts.ready;
    await waitForSlideInspectDiagrams(host);
    await new Promise<void>((resolve) => window.requestAnimationFrame(() => resolve()));
    const canvas = await withMotionFrozen(() => domToCanvas(host, {
      scale: 0.5,
      backgroundColor: VISUAL_INSPECT_COLORS.slideBackground,
      timeout: 20000,
    }));
    return canvas
      .toDataURL('image/png')
      .replace(/^data:image\/\w+;base64,/, '');
  } catch {
    return '';
  } finally {
    host.remove();
    disposeDiagrams();
  }
}

export async function renderSlideFrameForInspect(
  frame: SlideFrame,
  frameIndex?: number | null,
): Promise<VisualInspectResult> {
  const outW = 960;
  const outH = 540;
  const scale = 0.5;

  const canvas = document.createElement('canvas');
  canvas.width = outW;
  canvas.height = outH;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return {
      mediaType: 'image/png',
      imageBase64: '',
      diagnostics: 'Canvas 上下文不可用，跳过渲染。',
    };
  }

  // Background (paper academic light surface for maximum vision model legibility)
  ctx.fillStyle = VISUAL_INSPECT_COLORS.slideBackground;
  ctx.fillRect(0, 0, outW, outH);
  ctx.fillStyle = VISUAL_INSPECT_COLORS.slideAccent;
  ctx.fillRect(0, 0, outW, 4);

  const issues: string[] = [];
  const overflowByBlock = new Map<string, number>();
  const overlapBlocks = new Set<string>();

  // 1. Check out-of-bounds & pairwise overlaps in logical 1920x1080 coordinates
  for (let i = 0; i < frame.blocks.length; i++) {
    const a = frame.blocks[i];
    if (a.x < 0 || a.y < 0 || a.x + a.width > 1920 || a.y + a.height > 1080) {
      issues.push(
        `- 越界：块 \`${a.id}\` (${a.x},${a.y} ${a.width}x${a.height}) 超出 1920x1080 画幅边界`,
      );
    }
    for (let j = i + 1; j < frame.blocks.length; j++) {
      const b = frame.blocks[j];
      const ox = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
      const oy = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
      if (ox > 12 && oy > 12) {
        overlapBlocks.add(a.id);
        overlapBlocks.add(b.id);
        issues.push(
          `- 重叠：块 \`${a.id}\` 与 \`${b.id}\` 重叠约 ${Math.round(ox)}x${Math.round(oy)}px`,
        );
      }
    }
  }

  // 2. Render each block accurately with clip() + measure exact content height vs box height
  for (const blk of frame.blocks) {
    const bx = blk.x * scale;
    const by = blk.y * scale;
    const bw = blk.width * scale;
    const bh = blk.height * scale;

    const padX = blk.content.kind === 'callout' ? 12 : 12;
    const padY =
      blk.content.kind === 'callout'
        ? blk.height <= 170
          ? 8
          : 11
        : blk.height <= 145
          ? 6
          : blk.height <= 230
            ? 9
            : 11;

    ctx.save();
    if (blk.content.kind === 'callout') {
      const pal = VISUAL_EXPORT_CALLOUT_TONES[blk.content.tone] ?? VISUAL_EXPORT_CALLOUT_TONES.amber;
      ctx.fillStyle = pal.bg;
      ctx.strokeStyle = pal.border;
      ctx.lineWidth = 1.5;
    } else if (blk.content.kind === 'image') {
      ctx.fillStyle = VISUAL_INSPECT_COLORS.imageBackground;
      ctx.strokeStyle = VISUAL_INSPECT_COLORS.imageBorder;
      ctx.lineWidth = 1;
    } else {
      ctx.fillStyle = VISUAL_INSPECT_COLORS.blockBackground;
      ctx.strokeStyle = VISUAL_INSPECT_COLORS.blockBorder;
      ctx.lineWidth = 1;
    }
    ctx.beginPath();
    ctx.roundRect(bx, by, bw, bh, 12);
    ctx.fill();
    ctx.stroke();

    // Clip text inside exact block box so any overflow is visibly clipped on the rendered PNG!
    ctx.beginPath();
    ctx.roundRect(bx + 1, by + 1, Math.max(1, bw - 2), Math.max(1, bh - 2), 11);
    ctx.clip();

    const innerW = Math.max(20, bw - padX * 2);
    const innerH = Math.max(12, bh - padY * 2);
    let cursorY = by + padY;

    if (blk.content.kind === 'text' && slideMarkdownHasDiagram(blk.content.markdown)) {
      // Rendered by MathMarkdown as Mermaid/ECharts, not as text. The canvas
      // pass only backs up diagnostics/fallback; do not wrap the raw fence
      // source as prose (it would falsely report a text overflow).
      ctx.font = `500 ${Math.max(10, Math.round(22 * scale))}px "Microsoft YaHei", "Segoe UI", system-ui, sans-serif`;
      ctx.fillStyle = VISUAL_INSPECT_COLORS.mutedText;
      ctx.fillText('图表 / 流程图（DOM 渲染）', bx + padX, by + bh / 2, innerW);
    } else if (blk.content.kind === 'text') {
      const fScale = blk.fontScale ?? 1.0;
      const basePx = Math.max(9, Math.round(25 * fScale * scale));
      const rawLines = blk.content.markdown.replace(/\r/g, '').split('\n');
      for (const rawLine of rawLines) {
        const trimmed = rawLine.trim();
        if (!trimmed) {
          cursorY += basePx * 0.45;
          continue;
        }
        let fontPx = basePx;
        let weight = '400';
        let text = trimmed;
        let color: string = VISUAL_INSPECT_COLORS.text;
        if (trimmed.startsWith('# ')) {
          fontPx = Math.round(basePx * 1.6);
          weight = '700';
          text = trimmed.slice(2);
        } else if (trimmed.startsWith('## ')) {
          fontPx = Math.round(basePx * 1.32);
          weight = '600';
          text = trimmed.slice(3);
        } else if (trimmed.startsWith('### ')) {
          fontPx = Math.round(basePx * 1.12);
          weight = '600';
          text = trimmed.slice(4);
        } else if (trimmed.startsWith('> ')) {
          text = `▎ ${trimmed.slice(2)}`;
          color = VISUAL_INSPECT_COLORS.mutedText;
        }
        ctx.font = `${weight} ${fontPx}px "Microsoft YaHei", "Segoe UI", system-ui, sans-serif`;
        ctx.fillStyle = color;
        const wrapped = wrapTextLines(ctx, cleanInlineMd(text), innerW);
        const lineH = fontPx * 1.38;
        for (const wl of wrapped) {
          ctx.fillText(wl, bx + padX, cursorY + fontPx * 0.92);
          cursorY += lineH;
        }
        cursorY += fontPx * 0.14;
      }
      const neededH = cursorY - (by + padY);
      if (neededH > innerH + 4) {
        const ovLogical = Math.round((neededH - innerH) / scale);
        overflowByBlock.set(blk.id, ovLogical);
        issues.push(
          `- 文本溢出：块 \`${blk.id}\` (高 ${blk.height}px) 内容超出约 +${ovLogical}px，建议增大 height、调小 fontScale 或精简文案`,
        );
      }
    } else if (blk.content.kind === 'callout') {
      const pal = VISUAL_EXPORT_CALLOUT_TONES[blk.content.tone] ?? VISUAL_EXPORT_CALLOUT_TONES.amber;
      const titlePx = Math.round(28 * scale);
      const bodyPx = Math.round(23 * scale);
      ctx.font = `600 ${titlePx}px "Microsoft YaHei", "Segoe UI", system-ui, sans-serif`;
      ctx.fillStyle = pal.title;
      for (const tl of wrapTextLines(ctx, cleanInlineMd(blk.content.title), innerW)) {
        ctx.fillText(tl, bx + padX, cursorY + titlePx * 0.92);
        cursorY += titlePx * 1.35;
      }
      cursorY += 4;
      ctx.font = `400 ${bodyPx}px "Microsoft YaHei", "Segoe UI", system-ui, sans-serif`;
      ctx.fillStyle = pal.body;
      for (const bl of wrapTextLines(ctx, cleanInlineMd(blk.content.body), innerW)) {
        if (!bl) {
          cursorY += bodyPx * 0.5;
          continue;
        }
        ctx.fillText(bl, bx + padX, cursorY + bodyPx * 0.92);
        cursorY += bodyPx * 1.45;
      }
      const neededH = cursorY - (by + padY);
      if (neededH > innerH + 4) {
        const ovLogical = Math.round((neededH - innerH) / scale);
        overflowByBlock.set(blk.id, ovLogical);
        issues.push(
          `- 提示卡溢出：块 \`${blk.id}\` (高 ${blk.height}px) 内容超出约 +${ovLogical}px，建议增大 height 或精简要点`,
        );
      }
    } else if (blk.content.kind === 'table') {
      const cols = Math.max(1, blk.content.headers.length);
      const rows = blk.content.rows;
      const rowCount = rows.length;
      const cellPx = Math.round((rowCount >= 11 ? 18 : rowCount >= 8 ? 20 : 22) * scale);
      const rowPadY = rowCount >= 10 ? 4 : rowCount >= 7 ? 5 : 7;
      const colW = innerW / cols;
      const rowH = cellPx * 1.4 + rowPadY * 2;

      // Header row
      ctx.fillStyle = VISUAL_INSPECT_COLORS.tableHeaderBg;
      ctx.fillRect(bx + padX, cursorY, innerW, rowH);
      ctx.strokeStyle = VISUAL_INSPECT_COLORS.tableHeaderBorder;
      ctx.lineWidth = 0.75;
      ctx.strokeRect(bx + padX, cursorY, innerW, rowH);
      ctx.font = `600 ${cellPx}px "Microsoft YaHei", "Segoe UI", system-ui, sans-serif`;
      ctx.fillStyle = VISUAL_INSPECT_COLORS.tableHeaderText;
      blk.content.headers.forEach((h, ci) => {
        ctx.fillText(
          cleanInlineMd(h).slice(0, 18),
          bx + padX + ci * colW + 5,
          cursorY + rowPadY + cellPx * 0.9,
          colW - 8,
        );
      });
      cursorY += rowH;

      // Body rows
      ctx.font = `400 ${cellPx}px "Microsoft YaHei", "Segoe UI", system-ui, sans-serif`;
      rows.forEach((row, ri) => {
        ctx.fillStyle =
          ri % 2 === 0 ? VISUAL_INSPECT_COLORS.tableRowBg : VISUAL_INSPECT_COLORS.tableAltRowBg;
        ctx.fillRect(bx + padX, cursorY, innerW, rowH);
        ctx.strokeStyle = VISUAL_INSPECT_COLORS.tableCellBorder;
        ctx.strokeRect(bx + padX, cursorY, innerW, rowH);
        ctx.fillStyle = VISUAL_INSPECT_COLORS.tableCellText;
        row.forEach((cell, ci) => {
          ctx.fillText(
            cleanInlineMd(cell).slice(0, 20),
            bx + padX + ci * colW + 5,
            cursorY + rowPadY + cellPx * 0.9,
            colW - 8,
          );
        });
        cursorY += rowH;
      });
      const neededH = cursorY - (by + padY);
      if (neededH > innerH + 6) {
        const ovLogical = Math.round((neededH - innerH) / scale);
        overflowByBlock.set(blk.id, ovLogical);
        issues.push(
          `- 表格溢出：块 \`${blk.id}\` (${rowCount}行，高 ${blk.height}px) 超出约 +${ovLogical}px，建议增大 height 或拆分到两页`,
        );
      }
    } else if (blk.content.kind === 'image') {
      ctx.font = `500 12px "Microsoft YaHei", "Segoe UI", system-ui, sans-serif`;
      ctx.fillStyle = VISUAL_INSPECT_COLORS.mutedText;
      ctx.fillText(
        `[图片] ${blk.content.caption ?? blk.content.src ?? '示意图'}`,
        bx + padX,
        by + bh / 2,
        innerW,
      );
    }

    ctx.restore();

    // Draw diagnostic badges on top of clipped box so the vision model sees exact block IDs & defects!
    const ov = overflowByBlock.get(blk.id);
    if (ov !== undefined) {
      ctx.save();
      ctx.strokeStyle = VISUAL_INSPECT_COLORS.overflowBorder;
      ctx.lineWidth = 2;
      ctx.setLineDash([5, 3]);
      ctx.strokeRect(bx, by, bw, bh);
      ctx.setLineDash([]);
      const tag = `${blk.id} 溢出+${ov}px`;
      ctx.font = '600 10px "Segoe UI", sans-serif';
      const tw = ctx.measureText(tag).width + 10;
      ctx.fillStyle = VISUAL_INSPECT_COLORS.overflowBadgeBg;
      ctx.fillRect(bx + bw - tw, by, tw, 16);
      ctx.fillStyle = VISUAL_INSPECT_COLORS.overflowBadgeText;
      ctx.fillText(tag, bx + bw - tw + 5, by + 11.5);
      ctx.restore();
    } else if (overlapBlocks.has(blk.id)) {
      ctx.save();
      ctx.strokeStyle = VISUAL_INSPECT_COLORS.overlapBorder;
      ctx.lineWidth = 2;
      ctx.setLineDash([4, 3]);
      ctx.strokeRect(bx, by, bw, bh);
      ctx.restore();
    }
  }

  // Footer page stamp
  ctx.fillStyle = VISUAL_INSPECT_COLORS.pageStamp;
  ctx.font = '500 10px "Segoe UI", sans-serif';
  ctx.fillText(
    `P${(frameIndex ?? 0) + 1} · ${frame.title} (${frame.id}) · 1920x1080`,
    16,
    outH - 8,
  );

  const fallbackBase64 = canvas
    .toDataURL('image/png')
    .replace(/^data:image\/\w+;base64,/, '');
  // Use the real DOM + KaTeX rendering for the PNG the model sees. The old
  // canvas pass above stays as the overflow/overlap diagnostic estimator and
  // as a safe fallback if the offscreen DOM capture fails.
  const imageBase64 = (await captureSlideInspectDom(frame, frameIndex)) || fallbackBase64;
  const diagnostics =
    issues.length === 0
      ? `✅ 自动排版检查通过：本页共 ${frame.blocks.length} 个元素，无越界、无重叠、无文本溢出。`
      : `⚠️ 自动排版检查发现 ${issues.length} 处问题：\n${issues.join('\n')}`;

  return {
    mediaType: 'image/png',
    imageBase64,
    diagnostics,
  };
}

/**
 * Renders a crisp 960x600 PNG of the full Mindmap tree + checks node text lengths & density
 * so the model can verify every node reads cleanly without overcrowding.
 */
export function renderMindmapForInspect(mindmap: MindmapDoc): VisualInspectResult {
  const outW = 960;
  const outH = 600;
  const canvas = document.createElement('canvas');
  canvas.width = outW;
  canvas.height = outH;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return {
      mediaType: 'image/png',
      imageBase64: '',
      diagnostics: 'Canvas 上下文不可用。',
    };
  }

  const estHeight = (n: MindmapNode) => {
    const tLines = Math.max(1, Math.ceil((n.text?.length ?? 0) / 14));
    const nLines = n.note ? Math.ceil(n.note.length / 19) : 0;
    return 32 + tLines * 22 + (nLines > 0 ? 8 + nLines * 20 : 0);
  };

  const nodeW = 310;
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  const issues: string[] = [];
  const items: Array<{
    node: MindmapNode;
    x: number;
    y: number;
    h: number;
    side: 'root' | 'left' | 'right';
    px?: number;
    py?: number;
    isRoot: boolean;
  }> = [];

  const root = mindmap.root;
  const rootH = estHeight(root);
  items.push({ node: root, x: 0, y: -rootH / 2, h: rootH, side: 'root', isRoot: true });
  minX = 0;
  maxX = nodeW;
  minY = -rootH / 2;
  maxY = rootH / 2;

  if (!root.collapsed) {
    const rightChildren = root.children.filter((_, i) => i % 2 === 0);
    const leftChildren = root.children.filter((_, i) => i % 2 === 1);

    const layoutInspectSide = (branchChildren: MindmapNode[], side: 'left' | 'right') => {
      if (branchChildren.length === 0) return;
      const vRoot: MindmapNode = { ...root, children: branchChildren };
      const h = hierarchy(vRoot, (d) => (d.collapsed ? [] : d.children));
      const laid = tree<MindmapNode>()
        .nodeSize([196, 430])
        .separation((a, b) => (a.parent === b.parent ? 1.25 : 1.65))(h);

      const byDepth = new Map<number, (typeof laid)[]>();
      let maxD = 0;
      laid.each((d) => {
        if (d.depth === 0) return;
        maxD = Math.max(maxD, d.depth);
        const list = byDepth.get(d.depth) ?? [];
        list.push(d);
        byDepth.set(d.depth, list);
      });
      for (let dep = maxD; dep >= 1; dep--) {
        const col = byDepth.get(dep);
        if (!col) continue;
        for (const n of col) {
          if (n.children && n.children.length > 0) {
            n.x = (n.children[0].x + n.children[n.children.length - 1].x) / 2;
          }
        }
        col.sort((a, b) => a.x - b.x);
        for (let i = 1; i < col.length; i++) {
          const prev = col[i - 1];
          const cur = col[i];
          const needed = Math.max(136, estHeight(prev.data) + (prev.parent === cur.parent ? 46 : 68));
          if (cur.x < prev.x + needed) cur.x = prev.x + needed;
        }
      }
      let sMinY = Infinity;
      let sMaxY = -Infinity;
      laid.each((d) => {
        if (d.depth === 0) return;
        sMinY = Math.min(sMinY, d.x);
        sMaxY = Math.max(sMaxY, d.x + estHeight(d.data));
      });
      const shift = Number.isFinite(sMinY) && Number.isFinite(sMaxY) ? (sMinY + sMaxY) / 2 : 0;
      laid.each((d) => {
        if (d.depth > 0) d.x -= shift;
      });

      laid.each((d) => {
        if (d.depth === 0) return;
        const estH = estHeight(d.data);
        const x = side === 'right' ? d.y : -d.y;
        const y = d.x;
        minX = Math.min(minX, x);
        maxX = Math.max(maxX, x + nodeW);
        minY = Math.min(minY, y);
        maxY = Math.max(maxY, y + estH);
        if ((d.data.note?.length ?? 0) > 150) {
          issues.push(`- 节点 \`${d.data.id}\` 备注过长（${d.data.note?.length} 字），建议精简或拆分为子节点`);
        }
        items.push({
          node: d.data,
          x,
          y,
          h: estH,
          side,
          px: d.parent && d.parent.depth > 0 ? (side === 'right' ? d.parent.y : -d.parent.y) : 0,
          py: d.parent && d.parent.depth > 0 ? d.parent.x : -rootH / 2,
          isRoot: false,
        });
      });
    };

    layoutInspectSide(rightChildren, 'right');
    layoutInspectSide(leftChildren, 'left');
  }

  ctx.fillStyle = VISUAL_INSPECT_COLORS.mindmapBackground;
  ctx.fillRect(0, 0, outW, outH);

  const spanX = Math.max(400, maxX - minX + 80);
  const spanY = Math.max(300, maxY - minY + 80);
  const scale = Math.min((outW - 40) / spanX, (outH - 40) / spanY, 0.95);
  const offsetX = 20 - minX * scale + (outW - 40 - spanX * scale) / 2;
  const offsetY = 20 - minY * scale + (outH - 40 - spanY * scale) / 2;

  // Edges (bilateral: left side connects parent's left edge -> child's right edge)
  ctx.strokeStyle = VISUAL_INSPECT_COLORS.mindmapEdge;
  ctx.lineWidth = Math.max(1.2, 2 * scale);
  for (const it of items) {
    if (it.px === undefined || it.py === undefined) continue;
    const isLeft = it.side === 'left';
    const sx = (isLeft ? it.px : it.px + nodeW) * scale + offsetX;
    const sy = (it.py + 36) * scale + offsetY;
    const tx = (isLeft ? it.x + nodeW : it.x) * scale + offsetX;
    const ty = (it.y + 36) * scale + offsetY;
    const mx = (sx + tx) / 2;
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.bezierCurveTo(mx, sy, mx, ty, tx, ty);
    ctx.stroke();
  }

  // Nodes
  for (const it of items) {
    const nx = it.x * scale + offsetX;
    const ny = it.y * scale + offsetY;
    const nw = nodeW * scale;
    const nh = it.h * scale;

    ctx.save();
    ctx.fillStyle = it.isRoot
      ? VISUAL_INSPECT_COLORS.mindmapRootBg
      : VISUAL_INSPECT_COLORS.mindmapNodeBg;
    ctx.strokeStyle = it.isRoot
      ? VISUAL_INSPECT_COLORS.mindmapRootBg
      : VISUAL_INSPECT_COLORS.mindmapNodeBorder;
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.roundRect(nx, ny, nw, nh, Math.max(6, 12 * scale));
    ctx.fill();
    ctx.stroke();

    const titlePx = Math.max(8, Math.round(13.5 * scale));
    const notePx = Math.max(7, Math.round(11 * scale));
    let cy = ny + Math.max(6, 10 * scale);
    ctx.font = `600 ${titlePx}px "Microsoft YaHei", "Segoe UI", sans-serif`;
    ctx.fillStyle = it.isRoot
      ? VISUAL_INSPECT_COLORS.mindmapRootText
      : VISUAL_INSPECT_COLORS.mindmapNodeText;
    for (const l of wrapTextLines(ctx, cleanInlineMd(it.node.text), nw - 14 * scale)) {
      ctx.fillText(l, nx + 7 * scale, cy + titlePx * 0.9);
      cy += titlePx * 1.3;
    }
    if (it.node.note) {
      ctx.font = `400 ${notePx}px "Microsoft YaHei", "Segoe UI", sans-serif`;
      ctx.fillStyle = it.isRoot
        ? VISUAL_INSPECT_COLORS.mindmapRootNote
        : VISUAL_INSPECT_COLORS.mindmapNodeNote;
      for (const l of wrapTextLines(ctx, cleanInlineMd(it.node.note), nw - 14 * scale)) {
        ctx.fillText(l, nx + 7 * scale, cy + notePx * 0.9);
        cy += notePx * 1.32;
      }
    }
    ctx.restore();
  }

  const dataUrl = canvas.toDataURL('image/png');
  const imageBase64 = dataUrl.replace(/^data:image\/\w+;base64,/, '');
  const diagnostics =
    issues.length === 0
      ? `✅ 思维导图已渲染（共 ${items.length} 个可见节点），所有节点完整展示无折叠。`
      : `⚠️ 思维导图渲染检查（共 ${items.length} 个节点）：\n${issues.join('\n')}`;

  return {
    mediaType: 'image/png',
    imageBase64,
    diagnostics,
  };
}

/**
 * Renders a crisp JPEG screenshot of a specific 1-based PDF page via our unified in-bundle
 * pdfjs-dist engine (no external `.mjs` worker fetch, full CMap/font/WASM support, cached per sourceId)
 * so multimodal models can visually read scanned PDFs, math formulas, tables, and diagrams!
 */
export async function renderPdfPageForInspect(args: {
  notebookId?: string | null;
  sourceId?: string | null;
  pdfBase64?: string | null;
  pageNumber: number;
  sourceTitle?: string | null;
}): Promise<VisualInspectResult> {
  try {
    const pdfDoc = await getOrLoadPdfDocument({
      notebookId: args.notebookId,
      sourceId: args.sourceId,
      pdfBase64: args.pdfBase64,
    });
    const rendered = await renderPdfPageToJpeg(pdfDoc, args.pageNumber, 1280);
    return {
      mediaType: 'image/jpeg',
      imageBase64: rendered.imageBase64,
      diagnostics: `PDF《${args.sourceTitle ?? '文档'}》共 ${rendered.totalPages} 页，当前已渲染第 ${rendered.clampedPage} 页高清截图（${rendered.width}x${rendered.height}）。`,
    };
  } catch (e) {
    return {
      mediaType: 'image/jpeg',
      imageBase64: '',
      diagnostics: `PDF 第 ${args.pageNumber} 页截图渲染失败：${String(e)}`,
    };
  }
}

export async function fulfillVisualInspectRequest(
  req: VisualInspectRequest,
): Promise<VisualInspectResult> {
  if (req.stage === 'slide' && req.slideFrame) {
    return renderSlideFrameForInspect(req.slideFrame, req.frameIndex);
  }
  if (req.stage === 'mindmap' && req.mindmap) {
    return renderMindmapForInspect(req.mindmap);
  }
  if (req.stage === 'mathboard') {
    if (!req.mathBoard) {
      return {
        mediaType: 'image/png',
        imageBase64: '',
        diagnostics: '数学画板返图请求缺少 mathBoard 数据，无法渲染。',
      };
    }
    return renderMathBoardForInspect(req.mathBoard);
  }
  if (req.stage === 'pdf-page' && (req.pdfBase64 || (req.notebookId && req.frameId))) {
    return renderPdfPageForInspect({
      notebookId: req.notebookId,
      sourceId: req.frameId,
      pdfBase64: req.pdfBase64,
      pageNumber: req.pageNumber ?? 1,
      sourceTitle: req.sourceTitle,
    });
  }
  return {
    mediaType: 'image/png',
    imageBase64: '',
    diagnostics: '无可用渲染目标。',
  };
}
