import { create } from 'zustand';
import type { LabResult } from '@/utils/interactiveLab/types';

interface Selection {
  notebookId: string;
  labId?: string;
  refresh: number;
}
interface LabState {
  selection: Selection | null;
  report: { labId: string; updatedAt: string; result: LabResult } | null;
}

export const useLabStore = create<LabState>(() => ({selection: null, report: null}));

export function openLab(notebookId: string, labId?: string) {
  const prev = useLabStore.getState().selection;
  const refresh = prev?.notebookId === notebookId && prev.labId === labId ? prev.refresh + 1 : 0;
  useLabStore.setState({selection:{notebookId, labId, refresh}, report:null});
}

export function refreshLab(notebookId: string, labId: string) {
  const { selection } = useLabStore.getState();
  if (selection?.notebookId === notebookId && (!selection.labId || selection.labId === labId)) {
    useLabStore.setState({selection:{...selection, refresh:selection.refresh+1}, report:null});
  }
}

export function closeLab() {
  useLabStore.setState({selection:null, report:null});
}
