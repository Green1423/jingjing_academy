import {
  BookOpen,
  Copy,
  FileText,
  MessageSquare,
  MessageSquarePlus,
  Pencil,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  ContextMenuHeader,
  ContextMenuItem,
  ContextMenuSeparator,
} from '../ContextMenuPrimitives';
import type {
  FocusLessonTarget,
  NotebookTarget,
  SessionTarget,
  SourceTarget,
  TopicTarget,
} from '../types';

interface FocusLessonMenuItemsProps {
  target: FocusLessonTarget;
  onClose: () => void;
  showToast: (message: string) => void;
  addPromptToComposer: (target: FocusLessonTarget) => void;
  startLessonNow: (target: { title: string; prompt: string }) => void;
}

export function FocusLessonMenuItems({
  target,
  onClose,
  showToast,
  addPromptToComposer,
  startLessonNow,
}: FocusLessonMenuItemsProps) {
  return (
    <>
      <ContextMenuHeader label="重点课程" subtitle={target.title} />
      <ContextMenuItem
        icon={<Sparkles className="w-3.5 h-3.5 text-[var(--md-sys-color-primary)] shrink-0" />}
        onClick={() => {
          startLessonNow(target);
          onClose();
        }}
      >
        立即开始这节课程
      </ContextMenuItem>
      <ContextMenuItem
        icon={<MessageSquarePlus className="w-3.5 h-3.5 opacity-80 shrink-0" />}
        onClick={() => {
          addPromptToComposer(target);
          onClose();
        }}
      >
        添加进对话框
      </ContextMenuItem>
      <ContextMenuItem
        icon={<Copy className="w-3.5 h-3.5 opacity-80 shrink-0" />}
        disabled={!target.prompt.trim()}
        onClick={() => {
          void navigator.clipboard?.writeText(target.prompt);
          showToast('已复制课程提示词');
          onClose();
        }}
      >
        复制课程提示词
      </ContextMenuItem>
    </>
  );
}

interface TopicMenuItemsProps {
  target: TopicTarget;
  onClose: () => void;
  showToast: (message: string) => void;
  addPromptToComposer: (target: { title: string; prompt: string }) => void;
  startLessonNow: (target: { title: string; prompt: string }) => void;
}

export function TopicMenuItems({
  target,
  onClose,
  showToast,
  addPromptToComposer,
  startLessonNow,
}: TopicMenuItemsProps) {
  return (
    <>
      <ContextMenuHeader label="进度主题 →" subtitle={target.title} />
      <ContextMenuItem
        icon={<Sparkles className="w-3.5 h-3.5 text-[var(--md-sys-color-primary)] shrink-0" />}
        onClick={() => {
          startLessonNow(target);
          onClose();
        }}
      >
        立即学习此主题
      </ContextMenuItem>
      <ContextMenuItem
        icon={<MessageSquarePlus className="w-3.5 h-3.5 opacity-80 shrink-0" />}
        onClick={() => {
          addPromptToComposer(target);
          onClose();
        }}
      >
        添加进对话框
      </ContextMenuItem>
      <ContextMenuItem
        icon={<Copy className="w-3.5 h-3.5 opacity-80 shrink-0" />}
        onClick={() => {
          void navigator.clipboard?.writeText(target.prompt);
          showToast('已复制主题学习提示词');
          onClose();
        }}
      >
        复制提示词
      </ContextMenuItem>
    </>
  );
}

interface SourceMenuItemsProps {
  target: SourceTarget;
  onClose: () => void;
  showToast: (message: string) => void;
  openMaterialViewer: (sourceId: string) => void;
  openConciergeSession: (id: string) => void;
  sendConciergePrompt: (prompt: string) => Promise<void>;
  deleteNotebookSource: (sourceId: string) => void;
}

export function SourceMenuItems({
  target,
  onClose,
  showToast,
  openMaterialViewer,
  openConciergeSession,
  sendConciergePrompt,
  deleteNotebookSource,
}: SourceMenuItemsProps) {
  return (
    <>
      <ContextMenuHeader
        label={`学习资料 · ${target.sourceKind.toUpperCase()}`}
        subtitle={target.title}
      />
      <ContextMenuItem
        icon={<FileText className="w-3.5 h-3.5 text-[var(--md-sys-color-primary)] shrink-0" />}
        onClick={() => {
          openMaterialViewer(target.sourceId);
          onClose();
        }}
      >
        应用内打开阅读与批注
      </ContextMenuItem>
      <ContextMenuItem
        icon={<Sparkles className="w-3.5 h-3.5 text-[var(--md-sys-color-tertiary)] shrink-0" />}
        onClick={() => {
          // This explicit command belongs to 教务处 even when the user is
          // currently viewing another concierge thread (e.g. 系统).
          openConciergeSession('concierge-academic');
          void sendConciergePrompt(
            `请基于学习资料《${target.title}》（sourceId: ${target.sourceId}），为我布置一个专门的学习会话进行精读与笔记整理。`,
          );
          onClose();
        }}
      >
        让教务处布置精读会话
      </ContextMenuItem>
      <ContextMenuItem
        icon={<Copy className="w-3.5 h-3.5 opacity-80 shrink-0" />}
        onClick={() => {
          void navigator.clipboard?.writeText(target.title);
          showToast('已复制资料名称');
          onClose();
        }}
      >
        复制文件名
      </ContextMenuItem>
      <ContextMenuSeparator />
      <ContextMenuItem
        icon={<Trash2 className="w-3.5 h-3.5 shrink-0" />}
        tone="danger"
        onClick={() => {
          void deleteNotebookSource(target.sourceId);
          onClose();
        }}
      >
        移除此学习资料
      </ContextMenuItem>
    </>
  );
}

interface SessionMenuItemsProps {
  target: SessionTarget;
  onClose: () => void;
  openSession: (sessionId: string) => Promise<void>;
  startRenamingSession: (target: SessionTarget) => void;
  deleteSession: (sessionId: string) => void;
}

export function SessionMenuItems({
  target,
  onClose,
  openSession,
  startRenamingSession,
  deleteSession,
}: SessionMenuItemsProps) {
  return (
    <>
      <ContextMenuHeader label="学习会话" subtitle={target.title} />
      <ContextMenuItem
        icon={<MessageSquare className="w-3.5 h-3.5 text-[var(--md-sys-color-primary)] shrink-0" />}
        onClick={() => {
          void openSession(target.sessionId);
          onClose();
        }}
      >
        打开此会话
      </ContextMenuItem>
      <ContextMenuItem
        icon={<Pencil className="w-3.5 h-3.5 opacity-80 shrink-0" />}
        onClick={() => startRenamingSession(target)}
      >
        重命名会话
      </ContextMenuItem>
      <ContextMenuSeparator />
      <ContextMenuItem
        icon={<Trash2 className="w-3.5 h-3.5 shrink-0" />}
        tone="danger"
        onClick={() => {
          deleteSession(target.sessionId);
          onClose();
        }}
      >
        删除此会话
      </ContextMenuItem>
    </>
  );
}

interface NotebookMenuItemsProps {
  target: NotebookTarget;
  confirmDeleteId: string | null;
  onClose: () => void;
  selectNotebook: (notebookId: string) => Promise<void>;
  startRenamingNotebook: (target: NotebookTarget) => void;
  deleteNotebook: (notebookId: string) => Promise<void>;
  exportNotebook: (notebookId?: string) => Promise<void>;
  setConfirmDeleteId: (notebookId: string | null) => void;
}

export function NotebookMenuItems({
  target,
  confirmDeleteId,
  onClose,
  selectNotebook,
  startRenamingNotebook,
  deleteNotebook,
  exportNotebook,
  setConfirmDeleteId,
}: NotebookMenuItemsProps) {
  return (
    <>
      <ContextMenuHeader label="笔记本" subtitle={target.title} />
      <ContextMenuItem
        icon={<BookOpen className="w-3.5 h-3.5 text-[var(--md-sys-color-primary)] shrink-0" />}
        onClick={() => {
          void selectNotebook(target.notebookId);
          onClose();
        }}
      >
        打开笔记本主页
      </ContextMenuItem>
      <ContextMenuItem
        icon={<Pencil className="w-3.5 h-3.5 opacity-80 shrink-0" />}
        onClick={() => startRenamingNotebook(target)}
      >
        重命名笔记本
      </ContextMenuItem>
      <ContextMenuItem
        icon={<Upload className="w-3.5 h-3.5 opacity-80 shrink-0" />}
        onClick={() => {
          void exportNotebook(target.notebookId);
          onClose();
        }}
      >
        导出笔记本
      </ContextMenuItem>
      <ContextMenuSeparator />
      {confirmDeleteId === target.notebookId ? (
        <ContextMenuItem
          icon={<Trash2 className="w-3.5 h-3.5 shrink-0" />}
          tone="confirm"
          onClick={() => {
            void deleteNotebook(target.notebookId);
            setConfirmDeleteId(null);
            onClose();
          }}
        >
          再次点击确认删除
        </ContextMenuItem>
      ) : (
        <ContextMenuItem
          icon={<Trash2 className="w-3.5 h-3.5 shrink-0" />}
          tone="danger"
          onClick={() => setConfirmDeleteId(target.notebookId)}
        >
          删除此笔记本
        </ContextMenuItem>
      )}
    </>
  );
}
