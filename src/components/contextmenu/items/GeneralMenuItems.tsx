import {
  ArrowLeft,
  BookOpen,
  BookX,
  ClipboardList,
  Download,
  FilePenLine,
  FolderPlus,
  Keyboard,
  MessageSquare,
  Minimize2,
  PanelLeftClose,
  Plus,
  Search,
  Settings,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  ContextMenuHeader,
  ContextMenuItem,
  ContextMenuSeparator,
} from '../ContextMenuPrimitives';
import { dispatchStageMenuAction } from '../stageMenuBus';
import { dispatchOpenShortcutsModal } from '@/hooks/useGlobalShortcuts';
import type { ContextViewMode, ContextZone } from '../types';

interface GeneralMenuItemsProps {
  viewMode: ContextViewMode;
  zone: ContextZone | null;
  hasComposerDraft: boolean;
  onClose: () => void;
  compactNow: () => Promise<void>;
  setSettingsOpen: (open: boolean) => void;
  setSidebarOpen: (open: boolean) => void;
  setChatDrawerOpen: (open: boolean) => void;
  openNewNotebookWizard: () => void;
  importNotebookFromFile: () => Promise<void>;
  openCreateModal: (mode?: 'menu') => void;
  openExamBank: (paperId?: string) => void;
  openWrongBook: () => void;
  openNotebookHub: () => void;
  openConciergeSession: (id: string) => void;
  exportNotebook: () => Promise<void>;
  clearComposerDraft: () => void;
  askTutor: (prompt: string) => void;
}

export function GeneralMenuItems({
  viewMode,
  zone,
  hasComposerDraft,
  onClose,
  compactNow,
  setSettingsOpen,
  setSidebarOpen,
  setChatDrawerOpen,
  openNewNotebookWizard,
  importNotebookFromFile,
  openCreateModal,
  openExamBank,
  openWrongBook,
  openNotebookHub,
  openConciergeSession,
  exportNotebook,
  clearComposerDraft,
  askTutor,
}: GeneralMenuItemsProps) {
  if (zone === 'sidebar') {
    return (
      <>
        <ContextMenuHeader label="笔记本导航" />
        <ContextMenuItem
          icon={<FolderPlus className="w-3.5 h-3.5 text-[var(--md-sys-color-primary)] shrink-0" />}
          onClick={() => {
            openNewNotebookWizard();
            onClose();
          }}
        >
          新建笔记本
        </ContextMenuItem>
        <ContextMenuItem
          icon={<Download className="w-3.5 h-3.5 opacity-80 shrink-0" />}
          onClick={() => {
            void importNotebookFromFile();
            onClose();
          }}
        >
          导入笔记本 (.zip)
        </ContextMenuItem>
        <ContextMenuItem
          icon={<Plus className="w-3.5 h-3.5 opacity-80 shrink-0" />}
          onClick={() => {
            openCreateModal('menu');
            onClose();
          }}
        >
          新建画布 / 导图 / 资料
        </ContextMenuItem>
        <ContextMenuItem
          icon={<Search className="w-3.5 h-3.5 opacity-80 shrink-0" />}
          onClick={() => {
            dispatchStageMenuAction({ type: 'sidebar:toggle-search' });
            onClose();
          }}
        >
          搜索笔记本
        </ContextMenuItem>
        <ContextMenuItem
          icon={<PanelLeftClose className="w-3.5 h-3.5 opacity-80 shrink-0" />}
          onClick={() => {
            setSidebarOpen(false);
            onClose();
          }}
        >
          收起侧边栏
        </ContextMenuItem>
        <ContextMenuSeparator />
        <ContextMenuItem
          icon={<Keyboard className="w-3.5 h-3.5 opacity-80 shrink-0" />}
          hint="?"
          onClick={() => {
            dispatchOpenShortcutsModal();
            onClose();
          }}
        >
          快捷键速查
        </ContextMenuItem>
        <ContextMenuItem
          icon={<Settings className="w-3.5 h-3.5 opacity-80 shrink-0" />}
          hint="Ctrl+,"
          onClick={() => {
            setSettingsOpen(true);
            onClose();
          }}
        >
          设置与模型服务
        </ContextMenuItem>
      </>
    );
  }

  if (zone === 'chat-drawer') {
    return (
      <>
        <ContextMenuHeader label="对话抽屉" />
        <ContextMenuItem
          icon={<Sparkles className="w-3.5 h-3.5 text-[var(--md-sys-color-tertiary)] shrink-0" />}
          onClick={() => {
            askTutor('请帮我用 3–5 条要点总结我们刚才的对话与当前学习进展。');
            onClose();
          }}
        >
          让小鲸鱼总结本节要点
        </ContextMenuItem>
        <ContextMenuItem
          icon={<Minimize2 className="w-3.5 h-3.5 opacity-80 shrink-0" />}
          onClick={() => {
            void compactNow();
            onClose();
          }}
        >
          压缩当前会话上下文
        </ContextMenuItem>
        {hasComposerDraft && (
          <ContextMenuItem
            icon={<Trash2 className="w-3.5 h-3.5 opacity-80 shrink-0" />}
            onClick={() => {
              clearComposerDraft();
              onClose();
            }}
          >
            清空输入框草稿
          </ContextMenuItem>
        )}
        <ContextMenuSeparator />
        <ContextMenuItem
          icon={<MessageSquare className="w-3.5 h-3.5 opacity-80 shrink-0" />}
          onClick={() => {
            setChatDrawerOpen(false);
            onClose();
          }}
        >
          收起对话抽屉
        </ContextMenuItem>
        <ContextMenuItem
          icon={<Keyboard className="w-3.5 h-3.5 opacity-80 shrink-0" />}
          hint="?"
          onClick={() => {
            dispatchOpenShortcutsModal();
            onClose();
          }}
        >
          快捷键速查
        </ContextMenuItem>
        <ContextMenuItem
          icon={<Settings className="w-3.5 h-3.5 opacity-80 shrink-0" />}
          hint="Ctrl+,"
          onClick={() => {
            setSettingsOpen(true);
            onClose();
          }}
        >
          设置与模型服务
        </ContextMenuItem>
      </>
    );
  }

  if (zone === 'hub' || viewMode === 'hub') {
    return (
      <>
        <ContextMenuHeader label="笔记本首页" />
        <ContextMenuItem
          icon={<Plus className="w-3.5 h-3.5 text-[var(--md-sys-color-primary)] shrink-0" />}
          onClick={() => {
            openCreateModal('menu');
            onClose();
          }}
        >
          新建画布 / 导图 / 笔记
        </ContextMenuItem>
        <ContextMenuItem
          icon={<Download className="w-3.5 h-3.5 opacity-80 shrink-0" />}
          onClick={() => {
            dispatchStageMenuAction({ type: 'hub:trigger-upload' });
            onClose();
          }}
        >
          上传学习资料文件
        </ContextMenuItem>
        <ContextMenuItem
          icon={<Sparkles className="w-3.5 h-3.5 text-[var(--md-sys-color-tertiary)] shrink-0" />}
          onClick={() => {
            openConciergeSession('concierge-academic');
            onClose();
          }}
        >
          打开学习管家（教务处）
        </ContextMenuItem>
        <ContextMenuSeparator />
        <ContextMenuItem
          icon={<ClipboardList className="w-3.5 h-3.5 opacity-80 shrink-0" />}
          onClick={() => {
            openExamBank();
            onClose();
          }}
        >
          打开试题集
        </ContextMenuItem>
        <ContextMenuItem
          icon={<BookX className="w-3.5 h-3.5 opacity-80 shrink-0" />}
          onClick={() => {
            openWrongBook();
            onClose();
          }}
        >
          打开错题本
        </ContextMenuItem>
        <ContextMenuItem
          icon={<Upload className="w-3.5 h-3.5 opacity-80 shrink-0" />}
          onClick={() => {
            void exportNotebook();
            onClose();
          }}
        >
          导出当前笔记本
        </ContextMenuItem>
        <ContextMenuSeparator />
        <ContextMenuItem
          icon={<Keyboard className="w-3.5 h-3.5 opacity-80 shrink-0" />}
          hint="?"
          onClick={() => {
            dispatchOpenShortcutsModal();
            onClose();
          }}
        >
          快捷键速查
        </ContextMenuItem>
        <ContextMenuItem
          icon={<Settings className="w-3.5 h-3.5 opacity-80 shrink-0" />}
          hint="Ctrl+,"
          onClick={() => {
            setSettingsOpen(true);
            onClose();
          }}
        >
          设置与模型服务
        </ContextMenuItem>
      </>
    );
  }

  if (zone === 'exam-bank' || viewMode === 'exam-bank') {
    return (
      <>
        <ContextMenuHeader label="试题集" />
        <ContextMenuItem
          icon={<FilePenLine className="w-3.5 h-3.5 text-[var(--md-sys-color-primary)] shrink-0" />}
          onClick={() => {
            dispatchStageMenuAction({ type: 'hub:ask-exam-teacher' });
            onClose();
          }}
        >
          请命题老师出新卷
        </ContextMenuItem>
        <ContextMenuItem
          icon={<BookX className="w-3.5 h-3.5 opacity-80 shrink-0" />}
          onClick={() => {
            openWrongBook();
            onClose();
          }}
        >
          打开错题本
        </ContextMenuItem>
        <ContextMenuItem
          icon={<ArrowLeft className="w-3.5 h-3.5 opacity-80 shrink-0" />}
          onClick={() => {
            openNotebookHub();
            onClose();
          }}
        >
          返回笔记本首页
        </ContextMenuItem>
        <ContextMenuSeparator />
        <ContextMenuItem
          icon={<Keyboard className="w-3.5 h-3.5 opacity-80 shrink-0" />}
          hint="?"
          onClick={() => {
            dispatchOpenShortcutsModal();
            onClose();
          }}
        >
          快捷键速查
        </ContextMenuItem>
        <ContextMenuItem
          icon={<Settings className="w-3.5 h-3.5 opacity-80 shrink-0" />}
          hint="Ctrl+,"
          onClick={() => {
            setSettingsOpen(true);
            onClose();
          }}
        >
          设置与模型服务
        </ContextMenuItem>
      </>
    );
  }

  if (zone === 'wrong-book' || viewMode === 'wrong-book') {
    return (
      <>
        <ContextMenuHeader label="错题本" />
        <ContextMenuItem
          icon={<ClipboardList className="w-3.5 h-3.5 text-[var(--md-sys-color-primary)] shrink-0" />}
          onClick={() => {
            openExamBank();
            onClose();
          }}
        >
          打开试题集
        </ContextMenuItem>
        <ContextMenuItem
          icon={<BookOpen className="w-3.5 h-3.5 opacity-80 shrink-0" />}
          onClick={() => {
            openNotebookHub();
            onClose();
          }}
        >
          返回笔记本首页
        </ContextMenuItem>
        <ContextMenuSeparator />
        <ContextMenuItem
          icon={<Keyboard className="w-3.5 h-3.5 opacity-80 shrink-0" />}
          hint="?"
          onClick={() => {
            dispatchOpenShortcutsModal();
            onClose();
          }}
        >
          快捷键速查
        </ContextMenuItem>
        <ContextMenuItem
          icon={<Settings className="w-3.5 h-3.5 opacity-80 shrink-0" />}
          hint="Ctrl+,"
          onClick={() => {
            setSettingsOpen(true);
            onClose();
          }}
        >
          设置与模型服务
        </ContextMenuItem>
      </>
    );
  }

  return (
    <>
      <ContextMenuHeader label="工作区" />
      {viewMode === 'session' && (
        <ContextMenuItem
          icon={<Minimize2 className="w-3.5 h-3.5 opacity-80 shrink-0" />}
          onClick={() => {
            void compactNow();
            onClose();
          }}
        >
          压缩当前会话上下文
        </ContextMenuItem>
      )}
      <ContextMenuItem
        icon={<Settings className="w-3.5 h-3.5 opacity-80 shrink-0" />}
        onClick={() => {
          setSettingsOpen(true);
          onClose();
        }}
      >
        设置与模型服务
      </ContextMenuItem>
    </>
  );
}
