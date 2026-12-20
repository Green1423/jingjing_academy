import type { CanvasDocument } from '@/types/models';
import type { MathBoardSpec } from '@/types/mathboard';
import { normalizeMathBoard } from '@/utils/mathboard/spec';
import { normalizeMathBoard3DScene } from '@/utils/mathboard3d/scene';
import { sanitizeFileBaseName } from '@/utils/fileName';

export interface SessionMathImage {
  fileId: string;
  fileName: string;
  title: string;
  spec: MathBoardSpec;
  objectCount: number;
  active: boolean;
  dimension: '2d' | '3d';
}

/** A math file in the current session that a canvas card may resolve by name. */
export interface SessionMathFile {
  fileId: string;
  fileName: string;
  title: string;
  spec: MathBoardSpec;
  active: boolean;
}

const MATHBOARD_EXT = /\.mathboard$/i;

/**
 * Resolve every math file belonging to the active session, including empty
 * ones (a reference may outlive clearing the last object). The active/working
 * copy wins over stale archived copies of the same id.
 */
export function collectSessionMathFiles(
  doc: CanvasDocument,
  sessionId: string | null | undefined,
): SessionMathFile[] {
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
  const out: SessionMathFile[] = [];
  const seen = new Set<string>();
  const push = (id: string, rawName: string, raw: MathBoardSpec | null | undefined, active: boolean) => {
    if (!raw || seen.has(id)) return;
    const spec = normalizeMathBoard(raw, session.title || '数学画板');
    const fileName = MATHBOARD_EXT.test(rawName)
      ? rawName
      : `${sanitizeFileBaseName(rawName, { fallback: '数学画板', maxLength: 120 })}.mathboard`;
    seen.add(id);
    out.push({
      fileId: id,
      fileName,
      title: spec.title?.trim() || fileName.replace(MATHBOARD_EXT, '') || '数学画板',
      spec,
      active,
    });
  };
  push(activeId, activeName, activeSpec, true);
  for (const file of [...(doc.stageFiles ?? []), ...(data?.stageFiles ?? [])]) {
    if (file.kind === 'math') push(file.id, file.fileName, file.mathBoard, file.id === activeId);
  }
  return out.sort((a, b) => Number(b.active) - Number(a.active) || a.title.localeCompare(b.title, 'zh-CN'));
}

export function mathFilesByName(files: SessionMathFile[]): Record<string, MathBoardSpec> {
  return Object.fromEntries(files.map((file) => [file.fileName, file.spec]));
}

/**
 * Read-only projection of math files that belong to one learning session.
 * Active/working data is preferred for the current file; archived siblings
 * come from the session file registry. Empty templates are not "images".
 */
export function collectSessionMathImages(doc: CanvasDocument, sessionId: string | null | undefined): SessionMathImage[] {
  return collectSessionMathFiles(doc, sessionId)
    .map((file) => {
      const is3D = file.spec.mode === '3d';
      const objectCount = is3D
        ? normalizeMathBoard3DScene(file.spec.scene3d ?? {}).objects.length
        : file.spec.objects.filter((o) => !(o.kind === 'point' && o.helper)).length;
      return { ...file, objectCount, dimension: is3D ? ('3d' as const) : ('2d' as const) };
    })
    .filter((file) => file.objectCount > 0);
}
