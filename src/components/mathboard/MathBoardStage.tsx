import React, { useCallback, useMemo } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useAcademyStore } from '@/store/useAcademyStore';
import { MathBoardView } from '@/components/MathBoardView';
import MathBoard3DView from '@/components/mathboard3d/MathBoard3DView';
import { createEmptyMathBoard } from '@/utils/mathboard/spec';
import {
  createEmptyMathBoard3DScene,
  normalizeMathBoard3DScene,
} from '@/utils/mathboard3d/scene';
import type { MathBoard3DScene } from '@/types/mathboard3d';

/**
 * Connects the standalone 2D math-board workspace and the 3D scene workspace
 * to the active notebook/session. Both share `doc.mathBoard`; switching the
 * header's 2D/3D pill persists `mode` so the choice and the 3D scene survive
 * session switches and Step time travel.
 */
export const MathBoardStage: React.FC = () => {
  const {
    sessions,
    mathBoard,
    docTitle,
    activeSessionId,
    updateMathBoard,
    updateMathBoard3DView,
  } = useAcademyStore(
    useShallow((s) => ({
      sessions: s.doc.sessions,
      mathBoard: s.doc.mathBoard,
      docTitle: s.doc.title,
      activeSessionId: s.activeSessionId,
      updateMathBoard: s.updateMathBoard,
      updateMathBoard3DView: s.updateMathBoard3DView,
    })),
  );
  const activeSession = useMemo(
    () => (sessions ?? []).find((s) => s.id === activeSessionId) ?? null,
    [sessions, activeSessionId],
  );
  const spec = useMemo(
    () => mathBoard ?? createEmptyMathBoard(activeSession?.title || docTitle),
    [mathBoard, docTitle, activeSession?.title],
  );
  const title = spec.title?.trim() || activeSession?.title || '数学画板';
  const scene = useMemo(
    () => normalizeMathBoard3DScene(spec.scene3d ?? createEmptyMathBoard3DScene()),
    [spec.scene3d],
  );

  const handleSceneChange = useCallback(
    (next: MathBoard3DScene) => {
      const latest = useAcademyStore.getState();
      const current = latest.doc.mathBoard ?? createEmptyMathBoard(latest.doc.title);
      updateMathBoard({
        ...current,
        mode: '3d',
        scene3d: normalizeMathBoard3DScene(next),
      });
    },
    [updateMathBoard],
  );

  return (
    <MathBoardView
      threeDView={<MathBoard3DView scene={scene} onChange={handleSceneChange} onViewChange={updateMathBoard3DView} title={title} />}
    />
  );
};

export default MathBoardStage;
