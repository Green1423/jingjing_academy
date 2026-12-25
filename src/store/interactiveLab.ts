import type { LabResult } from '@/utils/interactiveLab/types';
import type { StoreActionContext } from './actionContext';

export interface LabSelection {
  notebookId: string;
  labId?: string;
  refresh: number;
  sourceSessionId?: string;
}

interface LabData {
  labSelection: LabSelection | null;
  labReport: { labId: string; updatedAt: string; result: LabResult } | null;
}

interface LabActions {
  openLab: (labId?: string) => void;
  refreshLab: (notebookId: string, labId: string) => void;
  backFromLab: () => void;
  registerLabExit: (handler: ExitHandler) => () => void;
}

export type LabState = LabData & LabActions;

type ExitHandler = (navigate: () => void) => void;

export function createLabActions({get, set}: StoreActionContext): LabActions {
  let disposePreview: ExitHandler | undefined;
  return {
    openLab(labId) {
      const {doc, viewMode, activeSessionId} = get();
      const sourceSessionId = labId && viewMode === 'session' ? activeSessionId ?? undefined : undefined;
      set({
        viewMode: 'lab',
        labSelection: {notebookId:doc.id, labId, refresh:0, sourceSessionId},
        labReport: null,
      });
    },
    refreshLab(notebookId, labId) {
      const {viewMode, doc, labSelection: selection} = get();
      if (viewMode === 'lab' && doc.id === notebookId && selection?.notebookId === notebookId &&
          (!selection.labId || selection.labId === labId)) {
        set({labSelection:{...selection, refresh:selection.refresh+1}, labReport:null});
      }
    },
    registerLabExit(handler) {
      disposePreview = handler;
      return () => { if (disposePreview === handler) disposePreview = undefined; };
    },
    backFromLab() {
      const {labSelection: selection} = get();
      const navigate = () => {
        const state = get();
        if (state.viewMode !== 'lab' || state.labSelection !== selection) return;
        if (selection?.sourceSessionId && selection.notebookId === state.doc.id &&
            state.activeSessionId === selection.sourceSessionId) {
          // Keep the live classroom intact, including messages streamed during preview.
          set({viewMode:'session', labSelection:null, labReport:null});
        } else if (selection?.labId) {
          state.openLab();
        } else {
          state.openNotebookHub();
        }
      };
      if (disposePreview) disposePreview(navigate);
      else navigate();
    },
  };
}
