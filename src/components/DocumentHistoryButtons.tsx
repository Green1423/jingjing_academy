import { memo } from 'react';
import { Redo2, Undo2 } from 'lucide-react';
import { useAcademyStore } from '@/store/useAcademyStore';

/** Keep stack changes local to these buttons. The stage only needs the keyboard actions. */
export const DocumentHistoryButtons = memo(function DocumentHistoryButtons({
  className = 'p-1.5 rounded-full hover:bg-[var(--md-sys-color-surface-container-high)] disabled:opacity-30',
  testIdPrefix,
}: { className?: string; testIdPrefix?: string }) {
  const canUndo = useAcademyStore(s => s.docUndoStack.length > 0);
  const canRedo = useAcademyStore(s => s.docRedoStack.length > 0);
  const undo = useAcademyStore(s => s.undoDocument);
  const redo = useAcademyStore(s => s.redoDocument);
  return (
    <>
      <button
        type="button" className={className} disabled={!canUndo} onClick={undo}
        aria-label="撤销" title="撤销 (Ctrl+Z)" data-testid={testIdPrefix && `${testIdPrefix}-undo`}
      >
        <Undo2 className="size-3.5" aria-hidden="true" />
      </button>
      <button
        type="button" className={className} disabled={!canRedo} onClick={redo}
        aria-label="重做" title="重做 (Ctrl+Y / Ctrl+Shift+Z)" data-testid={testIdPrefix && `${testIdPrefix}-redo`}
      >
        <Redo2 className="size-3.5" aria-hidden="true" />
      </button>
    </>
  );
});
