import { flushNoteDraft } from '@/utils/noteDraft';
/** 笔记本导出 / 导入动作（便携 ZIP，包含全部附件与文件，不覆盖现有笔记本）。 */
import * as api from '@/api/kernel';
import { normalizeDoc, syncWorkingStageIntoSession } from '../documentHelpers';
import { sanitizeFileBaseName } from '@/utils/fileName';
import type { AcademyStore } from '../types';
import type { StoreActionContext } from '../actionContext';
import { rememberLastNotebookId } from '../storeSettings';
import { resetTransientNotebookState } from './notebookActions';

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
    if (get().notebookTransfer) return;
    set({ notebookTransfer: 'export' });
    try {
      flushNoteDraft();
      const id = notebookId ?? get().doc.id;
      let doc = get().doc;
      if (id === doc.id) {
        await api.flushDocumentSaves();
        if (get().doc.id !== id) return;
        doc = syncWorkingStageIntoSession(get().doc, get().activeSessionId);
        set({ doc });
        const saving = api.saveDocument(doc);
        await api.flushDocumentSaves();
        if (!(await saving)) {
          throw new Error('当前笔记本保存失败，已取消导出；请检查存储空间后重试');
        }
      } else {
        doc = await api.loadNotebook(id, { snapshotOnly: true });
      }
      const savedPath = await api.exportNotebookToFile(doc, safeFileName(doc.title));
      if (savedPath) get().showToast(`已导出笔记本「${doc.title}」`);
    } catch (err) {
      get().showToast(`导出笔记本失败：${String(err)}`);
    } finally {
      set({ notebookTransfer: null });
    }
  },

  importNotebookFromFile: async (file) => {
    if (get().notebookTransfer) return;
    set({ notebookTransfer: 'import' });
    try {
      flushNoteDraft();
      const book = get().doc.id;
      await api.flushBeforeNotebookChange(get().doc);
      if (get().doc.id !== book) return;
      const prevSid = get().activeSessionId;
      if (prevSid) {
        const flushed = syncWorkingStageIntoSession(get().doc, prevSid);
        set({ doc: flushed });
        const saving = api.saveDocument(flushed);
        await api.flushDocumentSaves();
        if (!(await saving)) {
          throw new Error('导入前保存当前笔记本失败，已取消导入；请检查存储空间后重试');
        }
      }
      if (get().doc.id !== book) return;
      const imported = await api.importNotebookFromFile(file);
      if (!imported) return;
      const normalized = normalizeDoc(imported);
      if (api.isTauriRuntime()) {
        // The import command already selected this notebook. Calling
        // selectNotebook here would enqueue a save of the previous view.
        get().stopSpeaking();
        rememberLastNotebookId(normalized.id);
        set({ ...resetTransientNotebookState('hub'), doc: normalized });
        try {
          set({ notebooks: await api.listNotebooks() });
        } catch (error) {
          get().showToast('笔记本已导入，但列表刷新失败：' + String(error));
          return;
        }
      } else {
        set((s) => ({
          ...resetTransientNotebookState('hub'),
          notebooks: [
            ...s.notebooks.filter((n) => n.id !== normalized.id),
            { id: normalized.id, title: normalized.title, icon: 'book', updatedAt: new Date().toISOString() },
          ],
          doc: normalized,
        }));
      }
      get().showToast(`已导入笔记本「${normalized.title}」`);
    } catch (err) {
      get().showToast(`导入笔记本失败：${String(err)}`);
    } finally {
      set({ notebookTransfer: null });
    }
  },
});
