import type { CanvasDocument } from '@/types/models';
import type { MathBoardSpec } from '@/types/mathboard';
import { normalizeMathBoard } from '@/utils/mathboard/spec';

export interface SessionMathImage {
  fileId: string;
  fileName: string;
  title: string;
  spec: MathBoardSpec;
  objectCount: number;
  active: boolean;
}

/**
 * Read-only projection of math files that belong to one learning session.
 * Active/working data is preferred for the current file; archived siblings
 * come from the session file registry. Empty templates are not "images".
 */
export function collectSessionMathImages(doc: CanvasDocument, sessionId: string | null | undefined): SessionMathImage[] {
  if (!sessionId || doc.activeSessionId !== sessionId) return [];
  const session = (doc.sessions ?? []).find((item) => item.id === sessionId);
  if (!session) return [];
  const data = session.stageData;
  const activeId =
    doc.stageFileActiveIds?.math ??
    data?.stageFileActiveIds?.math ??
    `math-${sessionId}`;
  const activeName =
    doc.stageFileActiveNames?.math ??
    data?.stageFileActiveNames?.math ??
    `${session.title || '数学画板'}.mathboard`;
  const activeSpec =
    (doc.activeSessionId === sessionId && session.activeStage === 'math' && doc.mathBoard) ||
    data?.mathBoard ||
    (doc.activeSessionId === sessionId ? doc.mathBoard : null);
  const out: SessionMathImage[] = [];
  const seen = new Set<string>();
  const push = (id: string, fileName: string, raw: MathBoardSpec | null | undefined, active: boolean) => {
    if (!raw || seen.has(id)) return;
    const spec = normalizeMathBoard(raw, session.title || '数学画板');
    const objectCount = spec.objects.filter((o) => !(o.kind === 'point' && o.helper)).length;
    if (objectCount === 0) return;
    seen.add(id);
    out.push({
      fileId: id,
      fileName,
      title: spec.title?.trim() || fileName.replace(/\.mathboard$/i, '') || '数学画板',
      spec,
      objectCount,
      active,
    });
  };
  push(activeId, activeName, activeSpec, true);
  for (const file of [...(doc.stageFiles ?? []), ...(data?.stageFiles ?? [])]) {
    if (file.kind === 'math') push(file.id, file.fileName, file.mathBoard, file.id === activeId);
  }
  return out.sort((a, b) => Number(b.active) - Number(a.active) || a.title.localeCompare(b.title, 'zh-CN'));
}
