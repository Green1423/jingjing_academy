import { useCallback, useEffect } from 'react';
import type { AcademyStore } from '@/store/types';
import { compressImageFile } from '@/utils/imageCompress';
import {
  FLOWCHART_NODE_PRESETS,
  buildFlowchartBlock,
  type FlowchartNodeKind,
} from '@/utils/flowchartCatalog';
import type { ChartSpec, ChartType } from '@/utils/chartTemplates';
import { serializeChartFence } from '@/utils/chartMarkdown';
import type { TypedCardKind } from './types';

const CHART_CARD_WIDTH = 520;
const CHART_CARD_HEIGHT = 380;
/** Keep click-placed cards away from the canvas origin so their title bar stays reachable. */
const CHART_CARD_SAFE_MARGIN = 24;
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
  cardCount: number;
  mutateDocument: AcademyStore['mutateDocument'];
  setEditingCardId: AcademyStore['setEditingCardId'];
  showToast: AcademyStore['showToast'];
}

/**
 * Creating cards from the toolbar (typed templates and compressed image
 * uploads) and accepting pasted screenshot/image files via Ctrl+V.
 */
export function useCanvasCardCreation({
  cardCount,
  mutateDocument,
  setEditingCardId,
  showToast,
}: UseCanvasCardCreationParams) {
  const addTypedCard = useCallback((kind: TypedCardKind) => {
    const id = `card-${Date.now().toString(36)}`;
    const n = cardCount;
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
                title: `新笔记卡 #${n + 1}`,
                markdown: '双击卡片进入专注编辑，支持 Markdown 与 $LaTeX$ 公式。',
                sourceAnchor: null,
                width: 390,
                height: 210,
              };

    mutateDocument((d) => ({
      ...d,
      cards: [
        ...d.cards,
        {
          id,
          kind,
          title: preset.title,
          x: 140 + (n % 2) * 440,
          y: 120 + Math.floor(n / 2) * 260,
          width: preset.width,
          height: preset.height,
          markdown: preset.markdown,
          digestion: 'internalized',
          sourceAnchor: preset.sourceAnchor,
          revealed: true,
          lockedPreview: false,
        },
      ],
    }));
    setEditingCardId(id);
  }, [cardCount, mutateDocument, setEditingCardId]);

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
      for (const file of list) {
        try {
          const compressed = await compressImageFile(file, file.name, 1400, 0.85);
          const id = `img-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`;
          const title = file.name.replace(/\.[^.]+$/, '') || '画布图片';
          const aspect = compressed.width / Math.max(1, compressed.height);
          const cardW = Math.min(440, Math.max(260, Math.round(280 * Math.min(1.6, aspect))));
          const cardH = Math.min(380, Math.max(180, Math.round(cardW / Math.max(0.5, aspect)) + 54));
          mutateDocument((d) => {
            const n = d.cards.length;
            return {
              ...d,
              cards: [
                ...d.cards,
                {
                  id,
                  kind: 'image',
                  title,
                  x: 140 + (n % 2) * 440,
                  y: 120 + Math.floor(n / 2) * 290,
                  width: cardW,
                  height: cardH,
                  markdown: `![${title}](${compressed.dataUrl})`,
                  digestion: 'internalized',
                  sourceAnchor: '画布插图',
                  revealed: true,
                  lockedPreview: false,
                },
              ],
            };
          });
          showToast(`已插入图片：${title}`);
        } catch (err) {
          showToast(`插入图片失败：${String(err)}`);
        }
      }
    },
    [mutateDocument, showToast],
  );

  const addFlowchartCard = useCallback(
    (kind: FlowchartNodeKind) => {
      const preset =
        FLOWCHART_NODE_PRESETS.find((item) => item.kind === kind) ?? FLOWCHART_NODE_PRESETS[0];
      const id = `flowchart-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`;
      mutateDocument((d) => {
        const n = d.cards.length;
        return {
          ...d,
          cards: [
            ...d.cards,
            {
              id,
              kind: 'note',
              title: `流程图 · ${preset.label}`,
              x: 140 + (n % 2) * 580,
              y: 120 + Math.floor(n / 2) * 420,
              width: 520,
              height: 380,
              markdown: buildFlowchartBlock(kind),
              digestion: 'internalized',
              sourceAnchor: null,
              revealed: true,
              lockedPreview: false,
            },
          ],
        };
      });
      setEditingCardId(id);
      showToast(`已插入流程图：${preset.label}`);
    },
    [mutateDocument, setEditingCardId, showToast],
  );

  const addChartCardFromSpec = useCallback(
    (spec: ChartSpec, position?: { x: number; y: number }) => {
      const id = `chart-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`;
      const typeLabel = CHART_TYPE_LABELS[spec.type] || '图表';
      const title = `图表 · ${spec.title?.trim() || typeLabel}`;
      const markdown = serializeChartFence(spec);
      mutateDocument((d) => {
        const n = d.cards.length;
        // Center the card on the clicked canvas point; fall back to a stagger
        // when the builder is opened without a wire position.
        const x = position
          ? Math.max(
              CHART_CARD_SAFE_MARGIN,
              Math.round(position.x - CHART_CARD_WIDTH / 2),
            )
          : 140 + (n % 2) * 580;
        const y = position
          ? Math.max(
              CHART_CARD_SAFE_MARGIN,
              Math.round(position.y - CHART_CARD_HEIGHT / 2),
            )
          : 120 + Math.floor(n / 2) * 420;
        return {
          ...d,
          cards: [
            ...d.cards,
            {
              id,
              kind: 'note',
              title,
              x,
              y,
              width: CHART_CARD_WIDTH,
              height: CHART_CARD_HEIGHT,
              markdown,
              digestion: 'internalized',
              sourceAnchor: null,
              revealed: true,
              lockedPreview: false,
            },
          ],
        };
      });
      showToast(`已插入图表：${spec.title?.trim() || typeLabel}`);
    },
    [mutateDocument, showToast],
  );

  // Support Ctrl+V pasting screenshots/images directly onto the canvas
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || (e.target as HTMLElement | null)?.isContentEditable) {
        return;
      }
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

  return { addTypedCard, addImageFilesToCanvas, addFlowchartCard, addChartCardFromSpec };
}
