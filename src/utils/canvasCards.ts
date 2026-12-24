import type { CanvasCard, CanvasDocument } from '@/types/models';

/** Read at event boundaries, including after image decoding or a delayed hint. */
export function canvasFileKey(doc: CanvasDocument): string {
  const session = doc.sessions?.find(s => s.id === doc.activeSessionId);
  return JSON.stringify([doc.id, doc.activeSessionId, session?.activeStage,
    doc.stageFileActiveIds?.canvas ?? session?.stageData?.stageFileActiveIds?.canvas]);
}

type CardSource = 'card' | 'img' | 'chart' | 'flowchart' | 'table' | 'card-pin';
type CardContent = Pick<CanvasCard, 'kind' | 'title' | 'markdown' | 'width' | 'height' | 'sourceAnchor'> &
  Partial<Pick<CanvasCard, 'digestion'>>;

export function noteCardContent(index: number) {
  return {
    kind: 'note' as const,
    title: `新笔记卡 #${index + 1}`,
    markdown: '双击卡片进入专注编辑，支持 Markdown 与 $LaTeX$ 公式。',
  };
}

/** All manual insertions use two columns unless the viewport or pin supplies coordinates. */
export function createCanvasCard(
  index: number,
  source: CardSource,
  content: CardContent,
  position?: Pick<CanvasCard, 'x' | 'y'>,
): CanvasCard {
  const diagram = source === 'chart' || source === 'flowchart' || source === 'table';
  return {
    id: `${source}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
    x: position?.x ?? 140 + (index % 2) * (diagram ? 580 : 440),
    y: position?.y ?? 120 + Math.floor(index / 2) * (diagram ? 420 : source === 'img' ? 290 : 260),
    digestion: 'internalized',
    sourceAnchor: null,
    revealed: true,
    lockedPreview: false,
    ...content,
  };
}
