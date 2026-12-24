import { activePlanarBoard } from '@/utils/mathboard/spec';
import type { MathBoardSpec } from '@/types/mathboard';
import { collectSessionMathFiles, type SessionMathSource } from './sessionMathFiles';
import { normalizeMathBoard3DScene } from '@/utils/mathboard3d/scene';
export { collectSessionMathFiles, mathFilesByName, type SessionMathFile } from './sessionMathFiles';

export interface SessionMathImage {
  fileId: string;
  fileName: string;
  title: string;
  spec: MathBoardSpec;
  objectCount: number;
  active: boolean;
  dimension: '2d' | '3d' | 'complex';
}

/**
 * Read-only projection of math files that belong to one learning session.
 * Active/working data is preferred for the current file; archived siblings
 * come from the session file registry. Empty templates are not "images".
 */
export function collectSessionMathImages(doc: SessionMathSource, sessionId: string | null | undefined): SessionMathImage[] {
  return collectSessionMathFiles(doc, sessionId)
    .map((file) => {
      const is3D = file.spec.mode === '3d';
      const objectCount = is3D
        ? normalizeMathBoard3DScene(file.spec.scene3d ?? {}).objects.filter(o => o.kind !== 'unresolved').length
        : activePlanarBoard(file.spec).objects.filter((o) => o.kind !== 'unresolved' && !(o.kind === 'point' && o.helper)).length;
      return { ...file, objectCount, dimension: file.spec.mode === 'complex' ? 'complex' as const : is3D ? ('3d' as const) : ('2d' as const) };
    })
    .filter((file) => file.objectCount > 0);
}
