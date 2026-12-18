/** 笔记本导出 / 导入动作（便携 ZIP，包含全部附件与文件，不覆盖现有笔记本）。 */
import * as api from '@/api/kernel';
import { normalizeDoc, syncWorkingStageIntoSession } from '../documentHelpers';
import { sanitizeFileBaseName } from '@/utils/fileName';
import type { AcademyStore } from '../types';
import type { StoreActionContext } from '../actionContext';

function safeFileName(title: string): string {
  return sanitizeFileBaseName(title, {
    fallback: '笔记本', maxLength: 60, replacement: ' ', trimAfterReplacement: true,
  });
}

export const createNotebookTransferActions = ({ set, get }: StoreActionContext): Pick<
  AcademyStore,
  'exportNotebook' | 'importNotebookFromFile'
> => ({
  exportNotebook: async (notebookId) => {
    try {
      const id = notebookId ?? get().doc.id;
      let doc = get().doc;
      if (id === doc.id) {
        doc = syncWorkingStageIntoSession(doc, get().activeSessionId);
        set({ doc });
        await api.saveDocument(doc);
      } else {
        doc = await api.loadNotebook(id);
      }
      const savedPath = await api.exportNotebookToFile(doc, safeFileName(doc.title));
      if (savedPath) get().showToast(`已导出笔记本「${doc.title}」`);
    } catch (err) {
      get().showToast(`导出笔记本失败：${String(err)}`);
    }
  },

  importNotebookFromFile: async () => {
    try {
      const prevSid = get().activeSessionId;
      if (prevSid) {
        const flushed = syncWorkingStageIntoSession(get().doc, prevSid);
        set({ doc: flushed });
        await api.saveDocument(flushed);
      }
      const imported = await api.importNotebookFromFile();
      if (!imported) return;
      const normalized = normalizeDoc(imported);
      if (api.isTauriRuntime()) {
        await api.saveDocument(normalized);
        const list = await api.listNotebooks();
        set({ notebooks: list });
        await get().selectNotebook(normalized.id);
      } else {
        set((s) => ({
          notebooks: [
            ...s.notebooks.filter((n) => n.id !== normalized.id),
            { id: normalized.id, title: normalized.title, icon: 'book', updatedAt: new Date().toISOString() },
          ],
          doc: normalized,
          viewMode: 'hub',
          activeSessionId: null,
          stepMode: false,
          chatDrawerOpen: false,
        }));
      }
      get().showToast(`已导入笔记本「${normalized.title}」`);
    } catch (err) {
      get().showToast(`导入笔记本失败：${String(err)}`);
    }
  },
});
