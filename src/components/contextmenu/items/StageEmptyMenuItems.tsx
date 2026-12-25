import {
  Axis3d,
  Boxes,
  BoxSelect,
  Columns2,
  Copy,
  Eraser,
  Eye,
  FilePlus2,
  FoldHorizontal,
  GitFork,
  Grid3x3,
  Layers,
  LayoutGrid,
  ListTree,
  Map as MapIcon,
  Maximize2,
  MessageSquare,
  Minimize2,
  NotebookPen,
  Play,
  Plus,
  Redo2,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
  Tag,
  Type,
  Undo2,
  UnfoldHorizontal,
  Volume2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  ContextMenuHeader,
  ContextMenuItem,
  ContextMenuSeparator,
} from '../ContextMenuPrimitives';
import { dispatchStageMenuAction } from '../stageMenuBus';
import { confirmAction } from '@/utils/confirmAction';
import { useAcademyStore } from '@/store/useAcademyStore';
import type { StageEmptyTarget } from '../types';

export interface StageEmptyMenuState {
  math3dShowGrid: boolean;
  math3dShowAxes: boolean;
  math3dShowLabels: boolean;
  math3dObjectCount: number;
  flashcardCount: number;
  hasActiveFlashcard: boolean;
  activeFlashcardTerm: string;
  activeNoteTitle: string;
  rootMindmapId: string;
}

interface StageEmptyMenuItemsProps {
  target: StageEmptyTarget;
  state: StageEmptyMenuState;
  chatDrawerOpen: boolean;
  undoDisabled: boolean;
  redoDisabled: boolean;
  slideFrameCount: number;
  onClose: () => void;
  setMarqueeMode: (enabled: boolean) => void;
  addQuickNoteCard: () => void;
  addMindmapChild: (parentId: string) => void;
  autoLayoutCanvas: (
    measuredHeights?: Record<string, number>,
    notify?: boolean,
  ) => void;
  undoDocument: () => void;
  redoDocument: () => void;
  addBlankSlideAfter: (idx: number) => void;
  setChatDrawerOpen: (open: boolean) => void;
  switchMathMode: (mode: '2d' | '3d' | 'complex') => void;
  compactNow: () => Promise<void>;
  askTutor: (prompt: string) => void;
  speakText: (text: string) => Promise<boolean>;
  prefillComposer: (prompt: string) => void;
}

function getStageEmptyLabel(target: StageEmptyTarget): string {
  switch (target.stage) {
    case 'canvas':
      return '自由画布';
    case 'mindmap':
      return '思维导图';
    case 'slide':
      return 'Slide 幻灯片';
    case 'note':
      return 'Markdown 笔记';
    case 'flashcard':
      return '知识小卡';
    case 'math':
      return target.mathMode === 'complex' ? '复平面' : target.mathMode === '3d' ? '3D 数学画板' : '2D 数学画板';
    default:
      return '教学舞台';
  }
}

export function StageEmptyMenuItems({
  target,
  state,
  chatDrawerOpen,
  undoDisabled,
  redoDisabled,
  slideFrameCount,
  onClose,
  setMarqueeMode,
  addQuickNoteCard,
  addMindmapChild,
  autoLayoutCanvas,
  undoDocument,
  redoDocument,
  addBlankSlideAfter,
  setChatDrawerOpen,
  switchMathMode,
  compactNow,
  askTutor,
  speakText,
  prefillComposer,
}: StageEmptyMenuItemsProps) {
  const subtitle =
    target.stage === 'math' && target.mathMode === '3d'
      ? `${state.math3dObjectCount} 个对象`
      : target.stage === 'slide'
        ? `共 ${slideFrameCount} 页`
        : target.stage === 'flashcard'
          ? `${state.flashcardCount} 张`
          : target.stage === 'note'
            ? state.activeNoteTitle
            : undefined;

  return (
    <>
      <ContextMenuHeader label={getStageEmptyLabel(target)} subtitle={subtitle} />

      {target.stage === 'math' && target.mathMode === '3d' && (
        <>
          <ContextMenuItem
            icon={<Boxes className="w-3.5 h-3.5 text-[var(--md-sys-color-primary)] shrink-0" />}
            onClick={() => {
              dispatchStageMenuAction({ type: 'mb3d:open-tab', tab: 'tools' });
              onClose();
            }}
          >
            打开 3D 工具面板
          </ContextMenuItem>
          <ContextMenuItem
            icon={<ListTree className="w-3.5 h-3.5 opacity-80 shrink-0" />}
            onClick={() => {
              dispatchStageMenuAction({ type: 'mb3d:open-tab', tab: 'algebra' });
              onClose();
            }}
          >
            打开 3D 代数区
          </ContextMenuItem>
          <ContextMenuItem
            icon={<SlidersHorizontal className="w-3.5 h-3.5 opacity-80 shrink-0" />}
            onClick={() => {
              dispatchStageMenuAction({ type: 'mb3d:open-tab', tab: 'sliders' });
              onClose();
            }}
          >
            打开参数滑动条
          </ContextMenuItem>
          <ContextMenuSeparator />
          <ContextMenuItem
            icon={<Grid3x3 className="w-3.5 h-3.5 opacity-80 shrink-0" />}
            checked={state.math3dShowGrid}
            onClick={() => {
              dispatchStageMenuAction({ type: 'mb3d:toggle-flag', flag: 'showGrid' });
              onClose();
            }}
          >
            显示 xOy 网格
          </ContextMenuItem>
          <ContextMenuItem
            icon={<Axis3d className="w-3.5 h-3.5 opacity-80 shrink-0" />}
            checked={state.math3dShowAxes}
            onClick={() => {
              dispatchStageMenuAction({ type: 'mb3d:toggle-flag', flag: 'showAxes' });
              onClose();
            }}
          >
            显示 XYZ 坐标轴
          </ContextMenuItem>
          <ContextMenuItem
            icon={<Tag className="w-3.5 h-3.5 opacity-80 shrink-0" />}
            checked={state.math3dShowLabels}
            onClick={() => {
              dispatchStageMenuAction({ type: 'mb3d:toggle-flag', flag: 'showLabels' });
              onClose();
            }}
          >
            显示标签与刻度
          </ContextMenuItem>
          <ContextMenuSeparator />
          <ContextMenuItem
            icon={<RotateCcw className="w-3.5 h-3.5 opacity-80 shrink-0" />}
            onClick={() => {
              dispatchStageMenuAction({ type: 'mb3d:reset-view' });
              onClose();
            }}
          >
            重置 3D 视角
          </ContextMenuItem>
          <ContextMenuItem
            icon={<ZoomIn className="w-3.5 h-3.5 opacity-80 shrink-0" />}
            onClick={() => {
              dispatchStageMenuAction({ type: 'mb3d:zoom', factor: 1.25 });
              onClose();
            }}
          >
            放大视图
          </ContextMenuItem>
          <ContextMenuItem
            icon={<ZoomOut className="w-3.5 h-3.5 opacity-80 shrink-0" />}
            onClick={() => {
              dispatchStageMenuAction({ type: 'mb3d:zoom', factor: 0.8 });
              onClose();
            }}
          >
            缩小视图
          </ContextMenuItem>
          <ContextMenuItem
            icon={<Layers className="w-3.5 h-3.5 opacity-80 shrink-0" />}
            onClick={() => {
              switchMathMode('2d');
              onClose();
            }}
          >
            切换到 2D 数学画板
          </ContextMenuItem>
          <ContextMenuItem
            icon={<Sparkles className="w-3.5 h-3.5 text-[var(--md-sys-color-tertiary)] shrink-0" />}
            onClick={() => {
              prefillComposer('请在当前 3D 数学画板中建立：');
              onClose();
            }}
          >
            让 AI 在 3D 画板建模…
          </ContextMenuItem>
          <ContextMenuItem
            icon={<Eraser className="w-3.5 h-3.5 shrink-0" />}
            tone="danger"
            disabled={state.math3dObjectCount === 0}
            onClick={() => {
              onClose();
              const { doc, activeSessionId } = useAcademyStore.getState();
              const objects = doc.mathBoard?.scene3d?.objects;
              if (!objects?.length) return;
              void confirmAction({
                title: '清空当前 3D 场景对象？',
                description: '视角与网格/坐标轴设置会保留，可通过撤销恢复。',
                confirmLabel: '清空对象',
              }).then((accepted) => {
                if (!accepted) return;
                const current = useAcademyStore.getState();
                if (current.doc.id === doc.id && current.activeSessionId === activeSessionId &&
                    current.doc.mathBoard?.scene3d?.objects === objects) {
                  dispatchStageMenuAction({ type: 'mb3d:clear-objects' });
                }
              });
            }}
          >
            清空 3D 场景对象…
          </ContextMenuItem>
        </>
      )}

      {target.stage === 'canvas' && (
        <>
          <ContextMenuItem
            icon={<Plus className="w-3.5 h-3.5 text-[var(--md-sys-color-primary)] shrink-0" />}
            onClick={() => {
              addQuickNoteCard();
              onClose();
            }}
          >
            新建笔记卡
          </ContextMenuItem>
          <ContextMenuItem
            icon={<Type className="w-3.5 h-3.5 opacity-80 shrink-0" />}
            onClick={() => {
              dispatchStageMenuAction({ type: 'canvas:add-text' });
              onClose();
            }}
          >
            添加自由文本
          </ContextMenuItem>
          <ContextMenuItem
            icon={<Maximize2 className="w-3.5 h-3.5 opacity-80 shrink-0" />}
            onClick={() => {
              dispatchStageMenuAction({ type: 'canvas:fit-view' });
              onClose();
            }}
          >
            居中适配全部卡片
          </ContextMenuItem>
          <ContextMenuItem
            icon={<LayoutGrid className="w-3.5 h-3.5 opacity-80 shrink-0" />}
            onClick={() => {
              autoLayoutCanvas(undefined, true);
              onClose();
            }}
          >
            整理画布排版
          </ContextMenuItem>
          <ContextMenuItem
            icon={<MapIcon className="w-3.5 h-3.5 opacity-80 shrink-0" />}
            hint="M"
            onClick={() => {
              dispatchStageMenuAction({ type: 'canvas:toggle-minimap' });
              onClose();
            }}
          >
            切换画布小地图
          </ContextMenuItem>
          <ContextMenuItem
            icon={<Sparkles className="w-3.5 h-3.5 text-[var(--md-sys-color-tertiary)] shrink-0" />}
            onClick={() => {
              askTutor('请阅读当前自由画布的全部卡片与连线，为我梳理一条清晰的知识脉络总结。');
              onClose();
            }}
          >
            让小鲸鱼总结画布
          </ContextMenuItem>
        </>
      )}

      {target.stage === 'mindmap' && (
        <>
          <ContextMenuItem
            icon={<GitFork className="w-3.5 h-3.5 text-[var(--md-sys-color-primary)] shrink-0" />}
            disabled={!state.rootMindmapId}
            onClick={() => {
              if (state.rootMindmapId) addMindmapChild(state.rootMindmapId);
              onClose();
            }}
          >
            添加中心分支节点
          </ContextMenuItem>
          <ContextMenuItem
            icon={<Maximize2 className="w-3.5 h-3.5 opacity-80 shrink-0" />}
            onClick={() => {
              dispatchStageMenuAction({ type: 'mindmap:fit-view' });
              onClose();
            }}
          >
            居中适配导图
          </ContextMenuItem>
          <ContextMenuItem
            icon={<LayoutGrid className="w-3.5 h-3.5 opacity-80 shrink-0" />}
            onClick={() => {
              dispatchStageMenuAction({ type: 'mindmap:cycle-layout' });
              onClose();
            }}
          >
            切换布局方向（双向/向右/向下）
          </ContextMenuItem>
          <ContextMenuItem
            icon={<MapIcon className="w-3.5 h-3.5 opacity-80 shrink-0" />}
            hint="M"
            onClick={() => {
              dispatchStageMenuAction({ type: 'mindmap:toggle-minimap' });
              onClose();
            }}
          >
            切换导图小地图
          </ContextMenuItem>
          <ContextMenuItem
            icon={<UnfoldHorizontal className="w-3.5 h-3.5 opacity-80 shrink-0" />}
            onClick={() => {
              dispatchStageMenuAction({ type: 'mindmap:expand-all' });
              onClose();
            }}
          >
            展开全部节点
          </ContextMenuItem>
          <ContextMenuItem
            icon={<FoldHorizontal className="w-3.5 h-3.5 opacity-80 shrink-0" />}
            onClick={() => {
              dispatchStageMenuAction({ type: 'mindmap:collapse-deep' });
              onClose();
            }}
          >
            折叠二级及以下分支
          </ContextMenuItem>
          <ContextMenuItem
            icon={<Sparkles className="w-3.5 h-3.5 text-[var(--md-sys-color-tertiary)] shrink-0" />}
            onClick={() => {
              askTutor('请查看当前思维导图结构，帮我查漏补缺并建议可以补充的关键分支。');
              onClose();
            }}
          >
            让 AI 完善导图结构
          </ContextMenuItem>
        </>
      )}

      {target.stage === 'slide' && (
        <>
          <ContextMenuItem
            icon={<FilePlus2 className="w-3.5 h-3.5 text-[var(--md-sys-color-primary)] shrink-0" />}
            onClick={() => {
              addBlankSlideAfter(slideFrameCount - 1);
              onClose();
            }}
          >
            新建幻灯片页
          </ContextMenuItem>
          <ContextMenuItem
            icon={<Copy className="w-3.5 h-3.5 opacity-80 shrink-0" />}
            onClick={() => {
              dispatchStageMenuAction({ type: 'slide:duplicate-current' });
              onClose();
            }}
          >
            复制当前页
          </ContextMenuItem>
          <ContextMenuItem
            icon={<Play className="w-3.5 h-3.5 text-[var(--md-sys-color-primary)] shrink-0" />}
            onClick={() => {
              dispatchStageMenuAction({ type: 'slide:start-present' });
              onClose();
            }}
          >
            进入演示播放
          </ContextMenuItem>
          <ContextMenuItem
            icon={<LayoutGrid className="w-3.5 h-3.5 opacity-80 shrink-0" />}
            onClick={() => {
              dispatchStageMenuAction({ type: 'slide:toggle-overview' });
              onClose();
            }}
          >
            切换页面总览
          </ContextMenuItem>
        </>
      )}

      {target.stage === 'note' && (
        <>
          <ContextMenuItem
            icon={<NotebookPen className="w-3.5 h-3.5 text-[var(--md-sys-color-primary)] shrink-0" />}
            onClick={() => {
              dispatchStageMenuAction({ type: 'note:set-mode', mode: 'edit' });
              onClose();
            }}
          >
            纯编辑模式
          </ContextMenuItem>
          <ContextMenuItem
            icon={<Columns2 className="w-3.5 h-3.5 opacity-80 shrink-0" />}
            onClick={() => {
              dispatchStageMenuAction({ type: 'note:set-mode', mode: 'split' });
              onClose();
            }}
          >
            分屏编辑与预览
          </ContextMenuItem>
          <ContextMenuItem
            icon={<Eye className="w-3.5 h-3.5 opacity-80 shrink-0" />}
            onClick={() => {
              dispatchStageMenuAction({ type: 'note:set-mode', mode: 'preview' });
              onClose();
            }}
          >
            纯预览模式
          </ContextMenuItem>
          <ContextMenuItem
            icon={<ListTree className="w-3.5 h-3.5 opacity-80 shrink-0" />}
            onClick={() => {
              dispatchStageMenuAction({ type: 'note:toggle-outline' });
              onClose();
            }}
          >
            显示 / 隐藏大纲
          </ContextMenuItem>
          <ContextMenuItem
            icon={<Maximize2 className="w-3.5 h-3.5 opacity-80 shrink-0" />}
            onClick={() => {
              dispatchStageMenuAction({ type: 'note:toggle-zen' });
              onClose();
            }}
          >
            切换专注写作模式
          </ContextMenuItem>
          <ContextMenuItem
            icon={<Copy className="w-3.5 h-3.5 opacity-80 shrink-0" />}
            onClick={() => {
              dispatchStageMenuAction({ type: 'note:copy-markdown' });
              onClose();
            }}
          >
            复制全文 Markdown
          </ContextMenuItem>
          <ContextMenuItem
            icon={<Sparkles className="w-3.5 h-3.5 text-[var(--md-sys-color-tertiary)] shrink-0" />}
            onClick={() => {
              askTutor(`请帮我总结并梳理 Markdown 笔记《${state.activeNoteTitle}》的核心要点，并指出可以补充或润色的地方。`);
              onClose();
            }}
          >
            让小鲸鱼总结当前笔记
          </ContextMenuItem>
        </>
      )}

      {target.stage === 'flashcard' && (
        <>
          <ContextMenuItem
            icon={<Plus className="w-3.5 h-3.5 text-[var(--md-sys-color-primary)] shrink-0" />}
            onClick={() => {
              dispatchStageMenuAction({ type: 'flashcard:toggle-add' });
              onClose();
            }}
          >
            新增一张词卡
          </ContextMenuItem>
          <ContextMenuItem
            icon={<Layers className="w-3.5 h-3.5 opacity-80 shrink-0" />}
            onClick={() => {
              dispatchStageMenuAction({ type: 'flashcard:set-mode', mode: 'flip' });
              onClose();
            }}
          >
            切换到翻卡浏览
          </ContextMenuItem>
          <ContextMenuItem
            icon={<Sparkles className="w-3.5 h-3.5 opacity-80 shrink-0" />}
            onClick={() => {
              dispatchStageMenuAction({ type: 'flashcard:set-mode', mode: 'meaning-quiz' });
              onClose();
            }}
          >
            切换到释义选词
          </ContextMenuItem>
          <ContextMenuItem
            icon={<NotebookPen className="w-3.5 h-3.5 opacity-80 shrink-0" />}
            onClick={() => {
              dispatchStageMenuAction({ type: 'flashcard:set-mode', mode: 'spelling' });
              onClose();
            }}
          >
            切换到拼写测验
          </ContextMenuItem>
          {state.hasActiveFlashcard && (
            <ContextMenuItem
              icon={<Volume2 className="w-3.5 h-3.5 opacity-80 shrink-0" />}
              onClick={() => {
                void speakText(state.activeFlashcardTerm);
                onClose();
              }}
            >
              朗读当前词条
            </ContextMenuItem>
          )}
          <ContextMenuItem
            icon={<RotateCcw className="w-3.5 h-3.5 opacity-80 shrink-0" />}
            onClick={() => {
              dispatchStageMenuAction({ type: 'flashcard:restart' });
              onClose();
            }}
          >
            重新开始本轮练习
          </ContextMenuItem>
          <ContextMenuItem
            icon={<Sparkles className="w-3.5 h-3.5 text-[var(--md-sys-color-tertiary)] shrink-0" />}
            onClick={() => {
              askTutor('请结合当前学习内容，再补充 5 张高频重点知识小卡（含释义、助记与例句）。');
              onClose();
            }}
          >
            让 AI 补充更多词卡
          </ContextMenuItem>
        </>
      )}

      {target.stage === 'math' && (
        <ContextMenuItem
          icon={<Axis3d className="w-3.5 h-3.5 opacity-80 shrink-0" />}
          onClick={() => {
            switchMathMode(target.mathMode === 'complex' ? '2d' : 'complex');
            onClose();
          }}
        >
          {target.mathMode === 'complex' ? '切换到 2D 数学画板' : '切换到复平面'}
        </ContextMenuItem>
      )}

      {target.stage === 'math' && target.mathMode !== '3d' && (
        <ContextMenuItem
          icon={<Boxes className="w-3.5 h-3.5 text-[var(--md-sys-color-primary)] shrink-0" />}
          onClick={() => {
            switchMathMode('3d');
            onClose();
          }}
        >
          切换到 3D 数学画板
        </ContextMenuItem>
      )}

      {(target.stage === 'canvas' || target.stage === 'mindmap' || target.stage === 'slide' || target.stage === 'math') && (
        <>
          <ContextMenuSeparator />
          <ContextMenuItem
            icon={<Undo2 className="w-3.5 h-3.5 opacity-80 shrink-0" />}
            disabled={undoDisabled}
            hint="Ctrl+Z"
            onClick={() => {
              undoDocument();
              onClose();
            }}
          >
            撤销
          </ContextMenuItem>
          <ContextMenuItem
            icon={<Redo2 className="w-3.5 h-3.5 opacity-80 shrink-0" />}
            disabled={redoDisabled}
            hint="Ctrl+Y"
            onClick={() => {
              redoDocument();
              onClose();
            }}
          >
            重做
          </ContextMenuItem>
        </>
      )}

      <ContextMenuSeparator />
      {(target.stage === 'canvas' || target.stage === 'mindmap' || target.stage === 'slide') && (
        <ContextMenuItem
          icon={<BoxSelect className="w-3.5 h-3.5 text-[var(--md-sys-color-tertiary)] shrink-0" />}
          onClick={() => {
            setMarqueeMode(true);
            onClose();
          }}
        >
          框选截图问 AI
        </ContextMenuItem>
      )}
      <ContextMenuItem
        icon={<MessageSquare className="w-3.5 h-3.5 opacity-80 shrink-0" />}
        onClick={() => {
          setChatDrawerOpen(!chatDrawerOpen);
          onClose();
        }}
      >
        {chatDrawerOpen ? '收起对话抽屉' : '展开对话抽屉'}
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
    </>
  );
}
