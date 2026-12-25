import { prefersReducedMotion } from '@/utils/motion';
import {
  ArrowDown,
  ArrowRight,
  ArrowUp,
  Copy,
  FileText,
  FolderOpen,
  Pause,
  Play,
  Sparkles,
  Trash2,
  Volume2,
} from 'lucide-react';
import {
  ContextMenuHeader,
  ContextMenuItem,
  ContextMenuSeparator,
} from '../ContextMenuPrimitives';
import type {
  ExamPaperTarget,
  ExamQuestionTarget,
  FlashcardTarget,
  NoteHeadingTarget,
  ScheduleTarget,
  SessionFileTarget,
  StepTarget,
  CanvasEdgeTarget,
} from '../types';
import { confirmAction } from '@/utils/confirmAction';
import { useAcademyStore } from '@/store/useAcademyStore';

interface MenuProps {
  onClose: () => void;
  showToast: (message: string) => void;
}

interface SessionFileMenuProps extends MenuProps {
  target: SessionFileTarget;
  openFile: (target: SessionFileTarget) => void;
  deleteFile: (target: SessionFileTarget) => void;
}

export function SessionFileMenuItems({
  target,
  onClose,
  showToast,
  openFile,
  deleteFile,
}: SessionFileMenuProps) {
  return (
    <>
      <ContextMenuHeader label={`会话文件 · ${target.label || '文件'}`} subtitle={target.fileName} />
      <ContextMenuItem
        icon={<FolderOpen className="w-3.5 h-3.5 text-[var(--md-sys-color-primary)] shrink-0" />}
        onClick={() => {
          openFile(target);
          onClose();
        }}
      >
        打开此文件
      </ContextMenuItem>
      <ContextMenuItem
        icon={<Copy className="w-3.5 h-3.5 opacity-80 shrink-0" />}
        onClick={() => {
          void navigator.clipboard?.writeText(target.fileName);
          showToast('已复制文件名');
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
          deleteFile(target);
          onClose();
        }}
      >
        删除这个文件…
      </ContextMenuItem>
    </>
  );
}

interface StepMenuProps extends MenuProps {
  target: StepTarget;
  jumpToStep: (stepIndex: number) => void;
  totalSteps: number;
  moveStep: (stepIndex: number, newIndex: number) => void;
  deleteStep: (stepIndex: number) => void;
}

export function StepMenuItems({
  target,
  onClose,
  showToast,
  jumpToStep,
  totalSteps,
  moveStep,
  deleteStep,
}: StepMenuProps) {
  const stillCurrent = () => {
    const current = useAcademyStore.getState().doc.steps.find((s) => s.stepIndex === target.stepIndex);
    if (current === target.snapshot) return true;
    showToast('讲解步骤已变化，请重新选择');
    return false;
  };
  return (
    <>
      <ContextMenuHeader
        label={target.isFinal ? `Step ${target.stepIndex} · 本节结束` : `Step ${target.stepIndex}`}
        subtitle={target.summary}
      />
      <ContextMenuItem
        icon={<ArrowRight className="w-3.5 h-3.5 text-[var(--md-sys-color-primary)] shrink-0" />}
        onClick={() => {
          jumpToStep(target.stepIndex);
          onClose();
        }}
      >
        回到这个 Step 快照
      </ContextMenuItem>
      <ContextMenuItem
        icon={<FileText className="w-3.5 h-3.5 opacity-80 shrink-0" />}
        onClick={() => {
          void navigator.clipboard?.writeText(`Step ${target.stepIndex} · ${target.summary}`);
          showToast('已复制本步摘要');
          onClose();
        }}
      >
        复制本步摘要
      </ContextMenuItem>
      {target.bubble && (
        <ContextMenuItem
          icon={<Copy className="w-3.5 h-3.5 opacity-80 shrink-0" />}
          onClick={() => {
            void navigator.clipboard?.writeText(target.bubble);
            showToast('已复制本步讲解口播');
            onClose();
          }}
        >
          复制本步讲解口播
        </ContextMenuItem>
      )}
      <ContextMenuSeparator />
      <ContextMenuItem
        icon={<ArrowUp className="w-3.5 h-3.5 opacity-80 shrink-0" />}
        disabled={target.stepIndex <= 1}
        onClick={() => {
          if (stillCurrent()) moveStep(target.stepIndex, target.stepIndex - 1);
          onClose();
        }}
      >
        上移这个 Step
      </ContextMenuItem>
      <ContextMenuItem
        icon={<ArrowDown className="w-3.5 h-3.5 opacity-80 shrink-0" />}
        disabled={target.stepIndex >= totalSteps}
        onClick={() => {
          if (stillCurrent()) moveStep(target.stepIndex, target.stepIndex + 1);
          onClose();
        }}
      >
        下移这个 Step
      </ContextMenuItem>
      <ContextMenuItem
        icon={<Trash2 className="w-3.5 h-3.5 shrink-0" />}
        tone="danger"
        onClick={() => {
          onClose();
          if (!stillCurrent()) return;
          const { doc: { id }, activeSessionId, viewMode } = useAcademyStore.getState();
          void confirmAction({
            title: `删除 Step ${target.stepIndex}「${target.summary}」？`,
            description: '只删除这个讲解快照，不会删除聊天消息、节点或笔记；剩余 Step 将重排编号。',
            confirmLabel: '删除这个 Step',
          }).then((accepted) => {
            if (!accepted) return;
            const current = useAcademyStore.getState();
            if (current.doc.id === id && current.activeSessionId === activeSessionId &&
                current.viewMode === viewMode && stillCurrent()) deleteStep(target.stepIndex);
          });
        }}
      >
        删除这个 Step…
      </ContextMenuItem>
    </>
  );
}

interface CanvasEdgeMenuProps extends MenuProps {
  target: CanvasEdgeTarget;
  toggleHighlight: (edgeId: string) => void;
  deleteEdge: (edgeId: string) => void;
}

export function CanvasEdgeMenuItems({
  target,
  onClose,
  showToast,
  toggleHighlight,
  deleteEdge,
}: CanvasEdgeMenuProps) {
  return (
    <>
      <ContextMenuHeader
        label="画布连线"
        subtitle={`${target.sourceTitle} → ${target.targetTitle}`}
      />
      <ContextMenuItem
        icon={<Copy className="w-3.5 h-3.5 text-[var(--md-sys-color-primary)] shrink-0" />}
        onClick={() => {
          void navigator.clipboard?.writeText(
            `${target.sourceTitle} → ${target.targetTitle}：${target.label}`,
          );
          showToast('已复制连线关系');
          onClose();
        }}
      >
        复制连线关系与标签
      </ContextMenuItem>
      <ContextMenuItem
        icon={<Sparkles className="w-3.5 h-3.5 opacity-80 shrink-0" />}
        onClick={() => {
          toggleHighlight(target.edgeId);
          onClose();
        }}
      >
        {target.highlighted ? '取消高亮这条连线' : '高亮这条连线'}
      </ContextMenuItem>
      <ContextMenuSeparator />
      <ContextMenuItem
        icon={<Trash2 className="w-3.5 h-3.5 shrink-0" />}
        tone="danger"
        onClick={() => {
          deleteEdge(target.edgeId);
          onClose();
        }}
      >
        删除这条连线
      </ContextMenuItem>
    </>
  );
}

interface FlashcardMenuProps extends MenuProps {
  target: FlashcardTarget;
  speakText: (text: string) => Promise<boolean>;
  askTutor: (prompt: string) => void;
}

export function FlashcardMenuItems({
  target,
  onClose,
  showToast,
  speakText,
  askTutor,
}: FlashcardMenuProps) {
  return (
    <>
      <ContextMenuHeader label="知识小卡" subtitle={target.term} />
      <ContextMenuItem
        icon={<Volume2 className="w-3.5 h-3.5 text-[var(--md-sys-color-primary)] shrink-0" />}
        onClick={() => {
          void speakText(target.term);
          onClose();
        }}
      >
        朗读词条
      </ContextMenuItem>
      <ContextMenuItem
        icon={<Volume2 className="w-3.5 h-3.5 opacity-80 shrink-0" />}
        onClick={() => {
          void speakText([target.term, target.meaning, target.explanation].filter(Boolean).join('。'));
          onClose();
        }}
      >
        朗读释义与助记
      </ContextMenuItem>
      <ContextMenuItem
        icon={<Copy className="w-3.5 h-3.5 opacity-80 shrink-0" />}
        onClick={() => {
          const example = target.example
            ? `\n\n例句：${target.example}${target.exampleTranslation ? `\n${target.exampleTranslation}` : ''}`
            : '';
          void navigator.clipboard?.writeText(
            `**${target.term}**\n\n${target.meaning}\n\n${target.explanation}${example}`,
          );
          showToast('已复制词条、释义与助记');
          onClose();
        }}
      >
        复制词条、释义与助记
      </ContextMenuItem>
      <ContextMenuItem
        icon={<Sparkles className="w-3.5 h-3.5 text-[var(--md-sys-color-tertiary)] shrink-0" />}
        onClick={() => {
          askTutor(
            `请围绕知识小卡「${target.term}」帮我讲清它的含义、使用场景和记忆点，并给我一个小例子。`,
          );
          onClose();
        }}
      >
        让 AI 讲解这张词卡
      </ContextMenuItem>
    </>
  );
}

interface NoteHeadingMenuProps extends MenuProps {
  target: NoteHeadingTarget;
  askTutor: (prompt: string) => void;
}

export function NoteHeadingMenuItems({
  target,
  onClose,
  showToast,
  askTutor,
}: NoteHeadingMenuProps) {
  return (
    <>
      <ContextMenuHeader label="笔记大纲标题" subtitle={target.text} />
      <ContextMenuItem
        icon={<ArrowRight className="w-3.5 h-3.5 text-[var(--md-sys-color-primary)] shrink-0" />}
        onClick={() => {
          const heading = document.getElementById(target.headingId);
          if (heading) {
            heading.scrollIntoView({ block: 'start', behavior: prefersReducedMotion() ? 'instant' : 'smooth' });
          } else {
            showToast('当前视图找不到这一节，切到预览后可再试');
          }
          onClose();
        }}
      >
        跳到这一节
      </ContextMenuItem>
      <ContextMenuItem
        icon={<Copy className="w-3.5 h-3.5 opacity-80 shrink-0" />}
        onClick={() => {
          void navigator.clipboard?.writeText(target.text);
          showToast('已复制标题文本');
          onClose();
        }}
      >
        复制标题文本
      </ContextMenuItem>
      <ContextMenuItem
        icon={<Sparkles className="w-3.5 h-3.5 text-[var(--md-sys-color-tertiary)] shrink-0" />}
        onClick={() => {
          askTutor(
            `请结合我的 Markdown 笔记《${target.noteFileName}》里的「${target.text}」这一节，帮我讲清核心概念、推导思路和易错点。`,
          );
          onClose();
        }}
      >
        让 AI 讲解这一节
      </ContextMenuItem>
    </>
  );
}

interface ExamPaperMenuProps extends MenuProps {
  target: ExamPaperTarget;
  openPaper: (paperId: string) => void;
  sendExamFollowUp: (
    paperId: string,
    prompt: string,
    opts?: { mode?: 'explain' | 'grade' },
  ) => Promise<void>;
}

export function ExamPaperMenuItems({
  target,
  onClose,
  showToast,
  openPaper,
  sendExamFollowUp,
}: ExamPaperMenuProps) {
  return (
    <>
      <ContextMenuHeader
        label={target.submitted ? '试卷 · 已交卷' : '试卷 · 待作答'}
        subtitle={target.title}
      />
      <ContextMenuItem
        icon={<FolderOpen className="w-3.5 h-3.5 text-[var(--md-sys-color-primary)] shrink-0" />}
        onClick={() => {
          openPaper(target.paperId);
          onClose();
        }}
      >
        打开这份试卷
      </ContextMenuItem>
      <ContextMenuItem
        icon={<Sparkles className="w-3.5 h-3.5 text-[var(--md-sys-color-tertiary)] shrink-0" />}
        onClick={() => {
          void sendExamFollowUp(
            target.paperId,
            `请围绕整张试卷《${target.title}》为我梳理考点分布、整体解题思路与薄弱点建议。`,
            { mode: 'explain' },
          );
          onClose();
        }}
      >
        让 AI 讲评整张试卷
      </ContextMenuItem>
      <ContextMenuItem
        icon={<Copy className="w-3.5 h-3.5 opacity-80 shrink-0" />}
        onClick={() => {
          void navigator.clipboard?.writeText(target.title);
          showToast('已复制试卷标题');
          onClose();
        }}
      >
        复制试卷标题
      </ContextMenuItem>
    </>
  );
}

interface ExamQuestionMenuProps extends MenuProps {
  target: ExamQuestionTarget;
  sendExamFollowUp: (
    paperId: string,
    prompt: string,
    opts?: { mode?: 'explain' | 'grade' },
  ) => Promise<void>;
}

export function ExamQuestionMenuItems({
  target,
  onClose,
  showToast,
  sendExamFollowUp,
}: ExamQuestionMenuProps) {
  const answers = target.correctAnswers.filter((item) => item.trim());
  const answerBlock = [
    answers.length > 0 ? `答案：${answers.join('；')}` : '',
    target.explanation ? `解析：${target.explanation}` : '',
  ]
    .filter(Boolean)
    .join('\n');
  return (
    <>
      <ContextMenuHeader label={`试卷第 ${target.number} 题`} subtitle={target.stem} />
      <ContextMenuItem
        icon={<Copy className="w-3.5 h-3.5 text-[var(--md-sys-color-primary)] shrink-0" />}
        onClick={() => {
          void navigator.clipboard?.writeText(target.stem);
          showToast('已复制题干');
          onClose();
        }}
      >
        复制题干
      </ContextMenuItem>
      {answerBlock && (
        <ContextMenuItem
          icon={<Copy className="w-3.5 h-3.5 opacity-80 shrink-0" />}
          onClick={() => {
            void navigator.clipboard?.writeText(answerBlock);
            showToast('已复制答案与解析');
            onClose();
          }}
        >
          复制答案与解析
        </ContextMenuItem>
      )}
      <ContextMenuItem
        icon={<Sparkles className="w-3.5 h-3.5 text-[var(--md-sys-color-tertiary)] shrink-0" />}
        onClick={() => {
          void sendExamFollowUp(
            target.paperId,
            `请讲评这份试卷的第 ${target.number} 题（${target.stem}），帮助我理解考点、解题思路与易错点，不要直接替我改动作答。`,
            { mode: 'explain' },
          );
          onClose();
        }}
      >
        让 AI 讲解这道题
      </ContextMenuItem>
    </>
  );
}

interface ScheduleMenuProps extends MenuProps {
  target: ScheduleTarget;
  toggleSchedule: (id: string) => void;
  deleteSchedule: (id: string) => void;
}

export function ScheduleMenuItems({
  target,
  onClose,
  showToast,
  toggleSchedule,
  deleteSchedule,
}: ScheduleMenuProps) {
  return (
    <>
      <ContextMenuHeader label={target.enabled ? '学习任务 · 启用中' : '学习任务 · 已暂停'} subtitle={target.title} />
      <ContextMenuItem
        icon={<Copy className="w-3.5 h-3.5 opacity-80 shrink-0" />}
        onClick={() => {
          void navigator.clipboard?.writeText(target.prompt);
          showToast('已复制任务提示词');
          onClose();
        }}
      >
        复制任务提示词
      </ContextMenuItem>
      <ContextMenuItem
        icon={
          target.enabled ? (
            <Pause className="w-3.5 h-3.5 opacity-80 shrink-0" />
          ) : (
            <Play className="w-3.5 h-3.5 text-[var(--md-sys-color-primary)] shrink-0" />
          )
        }
        onClick={() => {
          toggleSchedule(target.scheduleId);
          showToast(target.enabled ? '已暂停学习任务' : '已启用学习任务');
          onClose();
        }}
      >
        {target.enabled ? '暂停这个任务' : '启用这个任务'}
      </ContextMenuItem>
      <ContextMenuSeparator />
      <ContextMenuItem
        icon={<Trash2 className="w-3.5 h-3.5 shrink-0" />}
        tone="danger"
        onClick={() => {
          deleteSchedule(target.scheduleId);
          showToast('已删除学习任务');
          onClose();
        }}
      >
        删除这个任务
      </ContextMenuItem>
    </>
  );
}
