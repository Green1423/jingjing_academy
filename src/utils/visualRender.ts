import { slideMarkdownHasDiagram } from '@/components/slide/slideDiagramMarkdown';
import { withMotionFrozen } from '@/utils/motion';
import { cleanInlineMd, wrapTextLines } from './visualInspectText';
import type {
  MindmapDoc,
  SlideFrame,
  VisualInspectRequest,
  VisualInspectResult,
} from '@/types/models';
import { VISUAL_EXPORT_CALLOUT_TONES, VISUAL_INSPECT_COLORS } from '@/theme/palette';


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
    'position:fixed;left:-12000px;top:0;width:1920px;height:1080px;overflow:hidden;pointer-events:none;z-index:-1;';
  const [
    { domToCanvas },
    { renderSlideInspectMarkup },
    { hydrateSlideInspectDiagrams, waitForSlideInspectDiagrams },
  ] = await Promise.all([
    import('modern-screenshot'),
    import('@/utils/slideInspectDom'),
    import('@/components/slide/slideInspectDiagrams'),
  ]);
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
    }), host);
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
// Loaded on demand so d3-hierarchy is not part of the visual-inspect facade.
export async function renderMindmapForInspect(mindmap: MindmapDoc): Promise<VisualInspectResult> {
  const { renderMindmapForInspect: render } = await import('./mindmapInspectRender');
  return render(mindmap);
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
    const { acquirePdfDocument, renderPdfPageToJpeg } = await import('@/utils/pdfEngine');
    const { doc: pdfDoc, release } = await acquirePdfDocument({
      notebookId: args.notebookId,
      sourceId: args.sourceId,
      pdfBase64: args.pdfBase64,
    });
    const rendered = await renderPdfPageToJpeg(pdfDoc, args.pageNumber, 1280).finally(release);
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
    const { renderMathBoardForInspect } = await import('@/utils/mathboardInspect');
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
