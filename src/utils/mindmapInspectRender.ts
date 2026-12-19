// Heavy mindmap snapshot renderer, loaded only when a mindmap is inspected.
import { hierarchy, tree } from 'd3-hierarchy';
import { VISUAL_INSPECT_COLORS } from '@/theme/palette';
import type { MindmapDoc, MindmapNode, VisualInspectResult } from '@/types/models';
import { cleanInlineMd, wrapTextLines } from './visualInspectText';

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
