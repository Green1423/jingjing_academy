import type { CanvasCard, MindmapNode, PaperTheme, SlideBlock, SlideFrame } from '@/types/models';
import { STAGE_CAPTURE_COLORS as C } from '@/theme/palette';

export interface MindmapCaptureNode {
  node: MindmapNode;
  x: number;
  y: number;
  parentX?: number;
  parentY?: number;
}

function createOffscreenCanvas(
  boxW: number,
  boxH: number,
  paperTheme: PaperTheme,
): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D; outW: number; outH: number; scale: number } | null {
  const maxW = 720;
  const aspect = Math.max(0.35, Math.min(2.2, boxH / Math.max(boxW, 1)));
  const outW = Math.max(300, Math.min(maxW, Math.round(boxW)));
  const outH = Math.max(170, Math.min(520, Math.round(outW * aspect)));

  const canvas = document.createElement('canvas');
  canvas.width = outW;
  canvas.height = outH;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const isLight = paperTheme === 'light';
  ctx.fillStyle = isLight ? C.paperBackground : C.darkBackground;
  ctx.fillRect(0, 0, outW, outH);

  ctx.fillStyle = isLight ? C.paperDots : C.darkDots;
  for (let gx = 16; gx < outW; gx += 24) {
    for (let gy = 16; gy < outH; gy += 24) {
      ctx.beginPath();
      ctx.arc(gx, gy, 1, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  const scale = Math.min(outW / Math.max(boxW, 1), outH / Math.max(boxH, 1));
  return { canvas, ctx, outW, outH, scale };
}

function finalizePng(canvas: HTMLCanvasElement, ctx: CanvasRenderingContext2D, outW: number, outH: number): string {
  ctx.strokeStyle = C.frameBorder;
  ctx.lineWidth = 2;
  ctx.strokeRect(1, 1, outW - 2, outH - 2);
  try {
    return canvas.toDataURL('image/png');
  } catch {
    return '';
  }
}

export function captureCanvasRegionPng(
  flowBox: { x: number; y: number; w: number; h: number },
  cards: CanvasCard[],
  paperTheme: PaperTheme,
): string {
  const created = createOffscreenCanvas(flowBox.w, flowBox.h, paperTheme);
  if (!created) return '';
  const { canvas, ctx, outW, outH, scale } = created;
  const isLight = paperTheme === 'light';

  for (const card of cards) {
    const cx = (card.x - flowBox.x) * scale;
    const cy = (card.y - flowBox.y) * scale;
    const cw = card.width * scale;
    const ch = Math.max(card.height, 140) * scale;

    ctx.save();
    ctx.fillStyle = isLight ? C.cardBackgroundLight : C.cardBackgroundDark;
    ctx.strokeStyle = isLight ? C.cardBorderLight : C.cardBorderDark;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.roundRect(cx, cy, cw, ch, 12 * scale);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = card.digestion === 'internalized' ? C.masteredAccent : C.draftAccent;
    ctx.fillRect(cx, cy + 10 * scale, Math.max(3, 3.5 * scale), Math.max(12, ch - 20 * scale));

    const titleSize = Math.max(11, Math.min(18, Math.round(14 * scale)));
    ctx.fillStyle = isLight ? C.cardTitleLight : C.cardTitleDark;
    ctx.font = `600 ${titleSize}px "Segoe UI", system-ui, sans-serif`;
    ctx.fillText(card.title.slice(0, 38), cx + 12 * scale, cy + (14 + titleSize) * scale);

    const bodySize = Math.max(9.5, Math.min(14, Math.round(11.5 * scale)));
    ctx.fillStyle = isLight ? C.cardBodyLight : C.cardBodyDark;
    ctx.font = `400 ${bodySize}px "Segoe UI", system-ui, sans-serif`;
    const cleanBody = card.markdown
      .replace(/\$\$/g, '')
      .replace(/\$/g, '')
      .replace(/[#>*`]/g, '')
      .split(/\r?\n/)
      .filter((l) => l.trim().length > 0);

    let lineY = cy + (26 + titleSize) * scale;
    const maxLines = Math.max(2, Math.floor((ch - 44 * scale) / (bodySize * 1.45)));
    for (const rawLine of cleanBody.slice(0, maxLines)) {
      ctx.fillText(rawLine.trim().slice(0, 46), cx + 12 * scale, lineY);
      lineY += bodySize * 1.45;
    }
    ctx.restore();
  }

  if (cards.length === 0) {
    ctx.fillStyle = isLight ? C.emptyLight : C.emptyDark;
    ctx.font = '500 13px "Segoe UI", system-ui, sans-serif';
    ctx.fillText('空白画布框选区域', 18, outH / 2);
  }

  return finalizePng(canvas, ctx, outW, outH);
}

export function captureMindmapRegionPng(
  flowBox: { x: number; y: number; w: number; h: number },
  nodes: MindmapCaptureNode[],
  paperTheme: PaperTheme,
): string {
  const created = createOffscreenCanvas(flowBox.w, flowBox.h, paperTheme);
  if (!created) return '';
  const { canvas, ctx, outW, outH, scale } = created;
  const isLight = paperTheme === 'light';

  const nodeW = 240;
  const nodeH = 74;

  // Draw edges first
  ctx.strokeStyle = C.mindmapEdge;
  ctx.lineWidth = Math.max(1.5, 2 * scale);
  for (const item of nodes) {
    if (item.parentX === undefined || item.parentY === undefined) continue;
    const sx = (item.parentX + nodeW - flowBox.x) * scale;
    const sy = (item.parentY + nodeH / 2 - flowBox.y) * scale;
    const tx = (item.x - flowBox.x) * scale;
    const ty = (item.y + nodeH / 2 - flowBox.y) * scale;
    const mx = (sx + tx) / 2;
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.bezierCurveTo(mx, sy, mx, ty, tx, ty);
    ctx.stroke();
  }

  for (const item of nodes) {
    const nx = (item.x - flowBox.x) * scale;
    const ny = (item.y - flowBox.y) * scale;
    const nw = nodeW * scale;
    const nh = nodeH * scale;

    ctx.save();
    ctx.fillStyle = isLight ? C.mindmapNodeBgLight : C.mindmapNodeBgDark;
    ctx.strokeStyle = isLight ? C.mindmapNodeBorderLight : C.mindmapNodeBorderDark;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.roundRect(nx, ny, nw, nh, 12 * scale);
    ctx.fill();
    ctx.stroke();

    const titleSize = Math.max(10.5, Math.min(16, Math.round(13 * scale)));
    ctx.fillStyle = isLight ? C.mindmapTitleLight : C.mindmapTitleDark;
    ctx.font = `600 ${titleSize}px "Segoe UI", system-ui, sans-serif`;
    ctx.fillText(item.node.text.slice(0, 26), nx + 12 * scale, ny + (14 + titleSize) * scale);

    if (item.node.note) {
      const noteSize = Math.max(9.5, Math.min(13, Math.round(11 * scale)));
      ctx.fillStyle = isLight ? C.mindmapNoteLight : C.mindmapNoteDark;
      ctx.font = `400 ${noteSize}px "Segoe UI", system-ui, sans-serif`;
      ctx.fillText(item.node.note.slice(0, 32), nx + 12 * scale, ny + (26 + titleSize + noteSize) * scale);
    }
    ctx.restore();
  }

  if (nodes.length === 0) {
    ctx.fillStyle = isLight ? C.emptyLight : C.emptyDark;
    ctx.font = '500 13px "Segoe UI", system-ui, sans-serif';
    ctx.fillText('思维导图框选区域', 18, outH / 2);
  }

  return finalizePng(canvas, ctx, outW, outH);
}

export function captureSlideRegionPng(
  slideBox: { x: number; y: number; w: number; h: number },
  frame: SlideFrame | undefined,
): string {
  const created = createOffscreenCanvas(slideBox.w, slideBox.h, 'light');
  if (!created) return '';
  const { canvas, ctx, outW, outH, scale } = created;

  const blocks: SlideBlock[] = (frame?.blocks ?? []).filter(
    (b) =>
      !b.hidden && b.x + b.width >= slideBox.x &&
      b.x <= slideBox.x + slideBox.w &&
      b.y + b.height >= slideBox.y &&
      b.y <= slideBox.y + slideBox.h,
  );

  for (const blk of blocks) {
    const bx = (blk.x - slideBox.x) * scale;
    const by = (blk.y - slideBox.y) * scale;
    const bw = blk.width * scale;
    const bh = blk.height * scale;

    ctx.save();
    ctx.fillStyle = blk.content.kind === 'callout' ? C.slideCalloutBg : C.slideBlockBg;
    ctx.strokeStyle = C.slideBlockBorder;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.roundRect(bx, by, bw, bh, 18 * scale);
    ctx.fill();
    ctx.stroke();

    const fontPx = Math.max(10, Math.min(20, Math.round(24 * scale)));
    ctx.fillStyle = C.slideText;
    ctx.font = `500 ${fontPx}px "Segoe UI", system-ui, sans-serif`;

    if (blk.content.kind === 'text') {
      const lines = blk.content.markdown
        .replace(/\$\$/g, '')
        .replace(/\$/g, '')
        .replace(/[#>*`]/g, '')
        .split(/\r?\n/)
        .filter((l) => l.trim().length > 0);
      let ly = by + 24 * scale + fontPx;
      for (const l of lines.slice(0, 8)) {
        ctx.fillText(l.trim().slice(0, 56), bx + 20 * scale, ly);
        ly += fontPx * 1.45;
      }
    } else if (blk.content.kind === 'callout') {
      ctx.fillStyle = C.slideCalloutTitle;
      ctx.font = `600 ${fontPx}px "Segoe UI", system-ui, sans-serif`;
      ctx.fillText(blk.content.title.slice(0, 42), bx + 20 * scale, by + 24 * scale + fontPx);
      ctx.fillStyle = C.slideCalloutBody;
      ctx.font = `400 ${Math.max(9.5, fontPx - 2)}px "Segoe UI", system-ui, sans-serif`;
      ctx.fillText(blk.content.body.slice(0, 64), bx + 20 * scale, by + 38 * scale + fontPx * 2);
    } else if (blk.content.kind === 'table') {
      const rowText = [blk.content.headers.join(' | '), ...blk.content.rows.map((r) => r.join(' | '))];
      let ly = by + 24 * scale + fontPx;
      for (const l of rowText.slice(0, 6)) {
        ctx.fillText(l.slice(0, 56), bx + 20 * scale, ly);
        ly += fontPx * 1.5;
      }
    } else if (blk.content.kind === 'image') {
      ctx.fillStyle = C.slideMutedText;
      ctx.fillText(`[图片] ${blk.content.caption ?? '示意图'}`, bx + 20 * scale, by + bh / 2);
    }
    ctx.restore();
  }

  if (blocks.length === 0) {
    ctx.fillStyle = C.slideMutedText;
    ctx.font = '500 13px "Segoe UI", system-ui, sans-serif';
    ctx.fillText(`Slide 分镜：${frame?.title ?? '未选中元素'}`, 18, outH / 2);
  }

  return finalizePng(canvas, ctx, outW, outH);
}
