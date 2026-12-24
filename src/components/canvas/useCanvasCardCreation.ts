import { shouldIgnoreStageInput } from '@/utils/stageShortcuts';
import { useCallback, useEffect, useLayoutEffect, useRef } from 'react';
import { useAcademyStore } from '@/store/useAcademyStore';
import type { CanvasCard } from '@/types/models';
import { canvasFileKey, createCanvasCard, noteCardContent } from '@/utils/canvasCards';
import type { AcademyStore } from '@/store/types';
import { compressImageFile } from '@/utils/imageCompress';
import {
  FLOWCHART_NODE_PRESETS,
  type FlowchartNodeKind,
} from '@/utils/flowchartCatalog';
import type { ChartSpec, ChartType } from '@/utils/chartTemplates';
import { serializeChartFence } from '@/utils/chartMarkdown';
import type { TypedCardKind } from './types';

const CHART_CARD_WIDTH = 520;
const CHART_CARD_HEIGHT = 380;
type Center = { x: number; y: number };
function anchor(position?: Center) {
  if (!position) return;
  const x = Math.round(position.x - CHART_CARD_WIDTH / 2);
  const y = Math.round(position.y - CHART_CARD_HEIGHT / 2);
  // Stagger repeated insertions so the earlier card can still be grabbed.
  const cards = useAcademyStore.getState().doc.cards;
  const offsets = [0, 32, -32, 64, -64, 96, -96];
  const delta = offsets.find(d => !cards.some(c => Math.abs(c.x - x - d) < 16 && Math.abs(c.y - y - d) < 16)) ?? 0;
  return { x: x + delta, y: y + delta };
}
const CHART_TYPE_LABELS: Record<ChartType, string> = {
  bar: '柱状图',
  line: '折线图',
  area: '面积图',
  pie: '饼图',
  scatter: '散点图',
  radar: '雷达图',
  gauge: '仪表盘',
  funnel: '漏斗图',
  heatmap: '热力图',
  treemap: '矩形树图',
  sunburst: '旭日图',
  themeRiver: '主题河流图',
  candlestick: 'K线图',
  boxplot: '箱线图',
  graph: '关系图',
  sankey: '桑基图',
  tree: '树图',
  parallel: '平行坐标图',
  calendar: '日历图',
  pictorialBar: '象形柱图',
  lines: '路径图',
  map: '世界地图',
  custom: '自定义系列',
};

interface UseCanvasCardCreationParams {
  mutateDocument: AcademyStore['mutateDocument'];
  setEditingCardId: AcademyStore['setEditingCardId'];
  showToast: AcademyStore['showToast'];
}

/**
 * Creating cards from the toolbar (typed templates and compressed image
 * uploads) and accepting pasted screenshot/image files via Ctrl+V.
 */
export function useCanvasCardCreation({
  mutateDocument,
  setEditingCardId,
  showToast,
}: UseCanvasCardCreationParams) {
  const generation = useRef(0);
  useLayoutEffect(() => () => { generation.current++; }, []);

  const insert = useCallback((make: (index: number) => CanvasCard) => {
    const card = make(useAcademyStore.getState().doc.cards.length);
    const accepted = mutateDocument(d => ({ ...d, cards: [...d.cards, card] }));
    return accepted ? card.id : null;
  }, [mutateDocument]);

  const addTypedCard = useCallback((kind: TypedCardKind) => {
    const id = insert(n => {
      const preset =
        kind === 'text'
          ? {
              title: '文本',
              markdown: '在此输入自由文本、批注或公式 $E = mc^2$（双击可编辑）',
              sourceAnchor: null,
              width: 300,
              height: 110,
            }
          : kind === 'clip'
            ? {
                title: `文献摘录 #${n + 1}`,
                markdown: '> 在此处摘录论文核心结论、定理原文或出处链接。\n\n**要点提炼**：...',
                sourceAnchor: '资料摘录',
                width: 390,
                height: 210,
              }
            : kind === 'live'
              ? {
                  title: `自测练习题 #${n + 1}`,
                  markdown:
                    '**题目**：请写出 $f(x) = x^2 \\ln x$ 的一阶导数。\n\n> **参考提示**：先使用乘积法则 $(uv)\' = u\'v + uv\'$，再双击卡片补充你的推导与答案。',
                  sourceAnchor: '互动自测',
                  width: 390,
                  height: 210,
                }
              : {
                  ...noteCardContent(n),
                  width: 390,
                  height: 210,
                };
      return createCanvasCard(n, 'card', { ...preset, kind });
    });
    if (id) setEditingCardId(id);
  }, [insert, setEditingCardId]);

  const addImageFilesToCanvas = useCallback(
    async (files: FileList | File[]) => {
      const list = Array.from(files).filter(
        (f) =>
          !f.type ||
          f.type.startsWith('image/') ||
          f.type === 'application/octet-stream' ||
          /\.(jpe?g|png|webp|heic|heif|gif|bmp)$/i.test(f.name || ''),
      );
      if (list.length === 0) return;
      const origin = canvasFileKey(useAcademyStore.getState().doc);
      const run = generation.current;
      const current = () => run === generation.current && origin === canvasFileKey(useAcademyStore.getState().doc);
      for (const file of list) {
        try {
          const compressed = await compressImageFile(file, file.name, 1400, 0.85);
          if (!current()) return;
          const title = file.name.replace(/\.[^.]+$/, '') || '画布图片';
          const aspect = compressed.width / Math.max(1, compressed.height);
          const cardW = Math.min(440, Math.max(260, Math.round(280 * Math.min(1.6, aspect))));
          const cardH = Math.min(380, Math.max(180, Math.round(cardW / Math.max(0.5, aspect)) + 54));
          const id = insert(n => createCanvasCard(n, 'img', {
            kind: 'image', title, width: cardW, height: cardH,
            markdown: `![${title}](${compressed.dataUrl})`, sourceAnchor: '画布插图',
          }));
          if (!id) return;
          showToast(`已插入图片：${title}`);
        } catch (err) {
          if (!current()) return;
          showToast(`插入图片失败：${String(err)}`);
        }
      }
    },
    [insert, showToast],
  );

  const addTableCard = (markdown: string, position?: Center) =>
    insert(n => createCanvasCard(n, 'table', {
      kind: 'note', title: '表格', width: CHART_CARD_WIDTH, height: CHART_CARD_HEIGHT, markdown,
    }, anchor(position)));

  const addFlowchartCard = useCallback(
    (kind: FlowchartNodeKind, markdown: string, position?: Center) => {
      const preset =
        FLOWCHART_NODE_PRESETS.find((item) => item.kind === kind) ?? FLOWCHART_NODE_PRESETS[0];
      const id = insert(n => createCanvasCard(n, 'flowchart', {
        kind: 'note', title: `流程图 · ${preset.label}`,
        width: CHART_CARD_WIDTH, height: CHART_CARD_HEIGHT, markdown,
      }, anchor(position)));
      if (id) showToast(`已插入流程图：${preset.label}`);
    },
    [insert, showToast],
  );

  const addChartCardFromSpec = useCallback(
    (spec: ChartSpec, position?: { x: number; y: number }) => {
      const typeLabel = CHART_TYPE_LABELS[spec.type] || '图表';
      const title = `图表 · ${spec.title?.trim() || typeLabel}`;
      const markdown = serializeChartFence(spec);
      const id = insert(n => createCanvasCard(n, 'chart', {
        kind: 'note', title, width: CHART_CARD_WIDTH, height: CHART_CARD_HEIGHT, markdown,
      }, anchor(position)));
      if (id) showToast(`已插入图表：${spec.title?.trim() || typeLabel}`);
    },
    [insert, showToast],
  );

  // Support Ctrl+V pasting screenshots/images directly onto the canvas
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      if (shouldIgnoreStageInput(e)) return;
      const items = e.clipboardData?.items;
      if (!items) return;
      const imgs: File[] = [];
      for (const it of Array.from(items)) {
        if (it.type.startsWith('image/')) {
          const f = it.getAsFile();
          if (f) imgs.push(f);
        }
      }
      if (imgs.length > 0) {
        e.preventDefault();
        void addImageFilesToCanvas(imgs);
      }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [addImageFilesToCanvas]);

  return { addTypedCard, addImageFilesToCanvas, addFlowchartCard, addChartCardFromSpec, addTableCard };
}
