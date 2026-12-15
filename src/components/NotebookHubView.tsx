import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import {
  AlarmClock,
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  BookMarked,
  Bot,
  CalendarClock,
  Check,
  Copy,
  FileCheck2,
  FileCode2,
  FileImage,
  FileText,
  FileUp,
  FolderOpen,
  GitFork,
  Globe,
  Layers,
  LayoutGrid,
  MessageSquare,
  Pencil,
  Play,
  Plus,
  Presentation,
  Trash2,
  Volume2,
  Wrench,
  X,
} from 'lucide-react';
import { useAcademyStore } from '@/store/useAcademyStore';
import type { ComposerAttachment, NotebookSource, StageKind } from '@/types/models';
import { UnifiedComposer } from '@/components/UnifiedComposer';
import { StudyConciergeCard } from '@/components/StudyConciergeCard';
import { MathMarkdown } from '@/components/MathMarkdown';
import { SwarmPanel } from '@/components/SwarmPanel';
import { AskUserCard } from '@/components/AskUserCard';
import { MessageAttachmentsRow } from '@/components/MessageAttachmentsRow';

function formatFileSize(bytes?: number | null): string {
  if (!bytes || bytes <= 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function sourceIcon(kind: NotebookSource['kind']): React.ReactNode {
  if (kind === 'image') return <FileImage className="w-3.5 h-3.5 text-emerald-400 shrink-0" />;
  if (kind === 'code') return <FileCode2 className="w-3.5 h-3.5 text-sky-400 shrink-0" />;
  if (kind === 'url') return <Globe className="w-3.5 h-3.5 text-purple-400 shrink-0" />;
  return <FileText className="w-3.5 h-3.5 text-[var(--md-sys-color-tertiary)] shrink-0" />;
}

function stageBadge(stage: StageKind): { label: string; icon: React.ReactNode } | null {
  if (stage === 'canvas') {
    return { label: '画布', icon: <LayoutGrid className="w-3 h-3" /> };
  }
  if (stage === 'mindmap') {
    return { label: '导图', icon: <GitFork className="w-3 h-3" /> };
  }
  if (stage === 'slide') {
    return { label: 'Slide', icon: <Presentation className="w-3 h-3" /> };
  }
  if (stage === 'exam') {
    return { label: '试卷', icon: <FileCheck2 className="w-3 h-3" /> };
  }
  if (stage === 'flashcard') {
    return { label: '词卡', icon: <Layers className="w-3 h-3" /> };
  }
  return null;
}

function formatNextRun(iso: string): string {
  try {
    const d = new Date(iso);
    const diffMs = d.getTime() - Date.now();
    if (diffMs <= 0) return '已到点';
    const mins = Math.round(diffMs / 60_000);
    if (mins < 60) return `${mins} 分钟后`;
    const hrs = Math.round(mins / 60);
    if (hrs < 24) return `${hrs} 小时后`;
    return `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  } catch {
    return '';
  }
}

function formatShortTime(iso: string): string {
  try {
    const d = new Date(iso);
    const hh = String(d.getHours()).padStart(2, '0');
    const mm = String(d.getMinutes()).padStart(2, '0');
    return `${d.getMonth() + 1}/${d.getDate()} ${hh}:${mm}`;
  } catch {
    return '';
  }
}

/**
 * Gemini-inspired Notebook Entry Hub:
 * - Main column: Notebook header + "添加来源", "你的进度" donut & topic bars,
 *   direct "要求 AI 讲什么内容" composer, and "重点课程" cards.
 * - Side/Bottom column: Per-notebook "学习会话" list (each session starts clean and
 *   lets AI launch only the needed single teaching stage during conversation).
 */
export const NotebookHubView: React.FC = () => {
  const {
    doc,
    startNewSession,
    openCreateModal,
    openSession,
    renameSession,
    deleteSession,
    addNotebookSource,
    uploadStudyFiles,
    openMaterialViewer,
    deleteNotebookSource,
    conciergeRunning,
    runningTurns,
    sendConciergePrompt,
    startNewConciergeSession,
    triggerSystemConciergeSync,
    deleteNotebook,
    stopGeneration,
    addStudySchedule,
    toggleStudySchedule,
    deleteStudySchedule,
    triggerStudyScheduleNow,
    speakText,
  } = useAcademyStore();

  const [promptInput, setPromptInput] = useState('');
  const [sourceModalOpen, setSourceModalOpen] = useState(false);
  const [modalMode, setModalMode] = useState<'file' | 'paste'>('file');
  const [previewSource, setPreviewSource] = useState<NotebookSource | null>(null);
  const [srcTitle, setSrcTitle] = useState('');
  const [renamingSessionId, setRenamingSessionId] = useState<string | null>(null);
  const [sessionTitleDraft, setSessionTitleDraft] = useState('');
  const [srcKind, setSrcKind] = useState<'note' | 'url' | 'pdf'>('note');
  const [srcContent, setSrcContent] = useState('');
  const [importing, setImporting] = useState(false);
  const [addingTask, setAddingTask] = useState(false);
  const [taskTitle, setTaskTitle] = useState('');
  const [taskTopic, setTaskTopic] = useState('');
  const [taskKind, setTaskKind] = useState<'quiz' | 'flashcard-review' | 'socratic-check'>('quiz');
  const [taskDelayMins, setTaskDelayMins] = useState(60);
  const [taskRepeatMins, setTaskRepeatMins] = useState(1440);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [showScrollDown, setShowScrollDown] = useState(false);
  const [isAtTop, setIsAtTop] = useState(true);
  const [confirmDeleteCurrent, setConfirmDeleteCurrent] = useState(false);

  const hubScrollRef = useRef<HTMLDivElement>(null);
  const dividerRef = useRef<HTMLDivElement>(null);
  const hubUploadInputRef = useRef<HTMLInputElement>(null);
  const autoFollowRef = useRef(true);
  const lastScrollTopRef = useRef(0);

  const triggerHubFileUpload = () => {
    hubUploadInputRef.current?.click();
  };

  const handleHubFilesSelected = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setImporting(true);
    try {
      const res = await uploadStudyFiles(Array.from(files));
      if (res.length > 0) setSourceModalOpen(false);
    } finally {
      setImporting(false);
    }
  };

  const activeConcierge = useMemo(() => {
    const list = doc.conciergeSessions ?? [];
    if (!doc.activeConciergeSessionId) return null;
    return list.find((c) => c.id === doc.activeConciergeSessionId) ?? null;
  }, [doc.conciergeSessions, doc.activeConciergeSessionId]);

  const scrollToDivider = useCallback(() => {
    window.requestAnimationFrame(() => {
      dividerRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  }, []);

  const handleHubScroll = useCallback(() => {
    const el = hubScrollRef.current;
    if (!el) return;
    const dist = el.scrollHeight - el.scrollTop - el.clientHeight;
    const scrolledUp = el.scrollTop < lastScrollTopRef.current - 2;
    lastScrollTopRef.current = el.scrollTop;
    const atBottom = dist <= 28;
    setIsAtTop(el.scrollTop <= 28);
    if (scrolledUp && !atBottom) {
      autoFollowRef.current = false;
    } else if (atBottom) {
      autoFollowRef.current = true;
    }
    setShowScrollDown(Boolean(activeConcierge) && !atBottom);
  }, [activeConcierge]);

  const scrollHubToBottom = useCallback(() => {
    autoFollowRef.current = true;
    setShowScrollDown(false);
    const el = hubScrollRef.current;
    if (el) {
      el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
      lastScrollTopRef.current = el.scrollHeight;
    }
  }, []);

  const lastConciergeTextLen =
    activeConcierge?.messages[activeConcierge.messages.length - 1]?.text.length ?? 0;

  // When opening a Concierge thread, lift cleanly to dedicated full-page thread view & auto-follow streaming
  useEffect(() => {
    if (!activeConcierge) {
      setShowScrollDown(false);
      setIsAtTop(true);
      return;
    }
    const el = hubScrollRef.current;
    if (!el) return;
    if (autoFollowRef.current) {
      window.requestAnimationFrame(() => {
        if (!hubScrollRef.current) return;
        hubScrollRef.current.scrollTop = hubScrollRef.current.scrollHeight;
        lastScrollTopRef.current = hubScrollRef.current.scrollTop;
        setIsAtTop(hubScrollRef.current.scrollTop <= 28);
      });
    } else {
      const dist = el.scrollHeight - el.scrollTop - el.clientHeight;
      setShowScrollDown(dist > 28);
      setIsAtTop(el.scrollTop <= 28);
    }
  }, [activeConcierge?.id, activeConcierge?.messages.length, lastConciergeTextLen, conciergeRunning]);

  const progress = useMemo(() => {
    const topics = doc.topics ?? [];
    let total = 0;
    let strong = 0;
    let needsWork = 0;
    for (const t of topics) {
      total += Math.max(t.total, 1);
      if (t.status === 'strong') {
        strong += t.completed;
      } else if (t.status === 'needs-work') {
        needsWork += t.completed;
      }
    }
    const safeTotal = Math.max(total, 1);
    const notStarted = Math.max(0, total - strong - needsWork);
    const pct = Math.round((strong / safeTotal) * 100);
    return { total: safeTotal, strong, needsWork, notStarted, pct };
  }, [doc.topics]);

  const handleHubPromptSubmit = async (attachments: ComposerAttachment[] = []) => {
    if ((!promptInput.trim() && attachments.length === 0) || conciergeRunning) return;
    const text = promptInput.trim();
    setPromptInput('');
    autoFollowRef.current = true;
    const p = sendConciergePrompt(text, attachments);
    scrollToDivider();
    await p;
  };

  const handleAddLearningTask = (e: React.FormEvent) => {
    e.preventDefault();
    if (!taskTitle.trim()) return;
    const topic = taskTopic.trim() || doc.title;
    const prompt =
      taskKind === 'flashcard-review'
        ? `请开启词卡模式（flashcard）带我复习「${topic}」的核心概念与高频术语，考释义和拼写。`
        : taskKind === 'socratic-check'
          ? `请用苏格拉底反问模式对我进行「${topic}」深度抽查，通过提问检验真实理解。`
          : `请拉起互动试题模式（exam）为我出一套 5 题的「${topic}」限时抽查小测卷！`;
    const label =
      taskRepeatMins > 0
        ? taskRepeatMins === 1440
          ? '每天定时抽查'
          : `每隔 ${Math.round(taskRepeatMins / 60) || taskRepeatMins}${taskRepeatMins >= 60 ? '小时' : '分钟'}`
        : `${taskDelayMins} 分钟后单次抽查`;
    addStudySchedule({
      title: taskTitle.trim(),
      topic,
      prompt,
      kind: taskKind,
      scheduleLabel: label,
      intervalMinutes: taskRepeatMins > 0 ? taskRepeatMins : null,
      nextRunAt: new Date(Date.now() + taskDelayMins * 60_000).toISOString(),
      enabled: true,
    });
    setTaskTitle('');
    setTaskTopic('');
    setAddingTask(false);
  };

  const handleAddSource = (e: React.FormEvent) => {
    e.preventDefault();
    if (!srcTitle.trim()) return;
    addNotebookSource(srcTitle, srcKind, srcContent);
    setSrcTitle('');
    setSrcContent('');
    setSourceModalOpen(false);
  };

  // Donut SVG geometry (matching reference screenshot)
  const size = 210;
  const strokeWidth = 9;
  const radius = (size - strokeWidth * 2 - 20) / 2;
  const cx = size / 2;
  const cy = size / 2;
  const circumference = 2 * Math.PI * radius;

  const strongFrac = progress.strong / progress.total;
  const needsFrac = progress.needsWork / progress.total;
  const strongLen = circumference * strongFrac;
  const needsLen = circumference * needsFrac;

  // Badge anchor angles (starting from top -90deg)
  const strongMidAngle = -Math.PI / 2 + Math.PI * strongFrac;
  const strongBadgeX = cx + radius * Math.cos(strongMidAngle);
  const strongBadgeY = cy + radius * Math.sin(strongMidAngle);

  const remMidAngle =
    -Math.PI / 2 + 2 * Math.PI * (strongFrac + needsFrac + (1 - strongFrac - needsFrac) / 2);
  const remBadgeX = cx + radius * Math.cos(remMidAngle);
  const remBadgeY = cy + radius * Math.sin(remMidAngle);

  const sessions = doc.sessions ?? [];
  const sources = doc.sources ?? [];
  const schedules = doc.schedules ?? [];

  return (
    <div className="w-full h-full flex flex-col overflow-hidden bg-[var(--md-sys-color-surface)] relative">
      {/* Persistent native/WebView file uploader mounted directly on Hub (100% reliable on Windows & Android) */}
      <input
        ref={hubUploadInputRef}
        type="file"
        multiple
        accept=".pdf,.md,.markdown,.txt,.docx,.pptx,.xlsx,.csv,.json,.yaml,.yml,.py,.ts,.tsx,.js,.rs,.c,.cpp,.java,.html,image/*"
        className="sr-only"
        onChange={(e) => {
          void handleHubFilesSelected(e.target.files);
          e.target.value = '';
        }}
      />
      <div
        ref={hubScrollRef}
        onScroll={handleHubScroll}
        className="flex-1 overflow-y-auto scroll-smooth"
      >
        <div className="max-w-6xl mx-auto px-4 pt-5 pb-44 md:px-8 md:pt-7 md:pb-48 space-y-6 animate-fade-in-up">
        {!activeConcierge && (
        <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_330px] gap-6 md:gap-8">
          {/* Main Column: Header + Progress Card + Focus Lessons */}
          <div className="min-w-0 space-y-6">
          {/* Notebook Header (matches screenshot) */}
          <div className="flex items-start justify-between gap-3">
            <div className="space-y-2.5 min-w-0">
              <div className="w-10 h-11 rounded-xl bg-gradient-to-br from-[#8b6fd9] to-[#4c3a7d] border border-white/15 shadow-md flex items-center justify-center relative overflow-hidden">
                <div className="absolute left-0 inset-y-0 w-1.5 bg-black/25" />
                <BookMarked className="w-5 h-5 text-white/95" />
              </div>
              <h1 className="text-2xl md:text-3xl font-semibold tracking-tight truncate">
                {doc.title}
              </h1>
            </div>

            <div className="flex items-center gap-2 shrink-0 mt-1 flex-wrap justify-end">
              <button
                type="button"
                onClick={() => openCreateModal('menu')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full text-xs md:text-[13px] font-medium bg-[var(--md-sys-color-surface-container-high)] hover:bg-[var(--md-sys-color-surface-container-highest)] border border-[var(--md-sys-color-outline-variant)] transition-colors"
                title="新建空画布、空草图或导入学习资料"
              >
                <LayoutGrid className="w-3.5 h-3.5 text-[var(--md-sys-color-primary)]" />
                <span>新建</span>
              </button>
              <button
                type="button"
                disabled={importing}
                onClick={triggerHubFileUpload}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full text-xs md:text-[13px] font-medium bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)] hover:opacity-90 border border-[var(--md-sys-color-primary)]/30 transition-colors"
              >
                <FolderOpen className="w-3.5 h-3.5" />
                <span>{importing ? '上传中...' : '添加学习文件'}</span>
                {sources.length > 0 && (
                  <span className="ml-0.5 px-1.5 py-0.2 rounded-full text-[10.5px] bg-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-primary)]">
                    {sources.length}
                  </span>
                )}
              </button>
              <button
                type="button"
                onClick={() => {
                  setModalMode('paste');
                  setSourceModalOpen(true);
                }}
                className="p-2 rounded-full bg-[var(--md-sys-color-surface-container-high)] hover:bg-[var(--md-sys-color-surface-container-highest)] border border-[var(--md-sys-color-outline-variant)] transition-colors"
                title="粘贴链接或文本摘录"
              >
                <Plus className="w-3.5 h-3.5" />
              </button>
              {confirmDeleteCurrent ? (
                <div className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full bg-red-500/15 border border-red-400/40 text-xs">
                  <span className="text-red-300 font-medium px-1">确认删除？</span>
                  <button
                    type="button"
                    onClick={() => {
                      setConfirmDeleteCurrent(false);
                      void deleteNotebook(doc.id);
                    }}
                    className="px-2 py-0.5 rounded-full bg-red-500 text-white hover:bg-red-600 transition-colors"
                  >
                    删除
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteCurrent(false)}
                    className="px-2 py-0.5 rounded-full bg-[var(--md-sys-color-surface-container-high)] text-[var(--md-sys-color-on-surface-variant)] hover:text-[var(--md-sys-color-on-surface)]"
                  >
                    取消
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmDeleteCurrent(true)}
                  className="p-2 rounded-full bg-[var(--md-sys-color-surface-container-high)] hover:bg-red-500/15 text-[var(--md-sys-color-on-surface-variant)] hover:text-red-300 border border-[var(--md-sys-color-outline-variant)] transition-colors"
                  title="删除当前笔记本"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>

          {/* "你的进度" Section */}
          <section className="space-y-3">
            <h2 className="text-sm font-medium text-[var(--md-sys-color-on-surface)]">你的进度</h2>

            {(doc.topics ?? []).length === 0 ? (
              <div className="rounded-3xl bg-[var(--md-sys-color-surface-container-low)] border border-[var(--md-sys-color-outline-variant)] p-6 text-center space-y-3">
                <p className="text-sm font-medium text-[var(--md-sys-color-on-surface)]">
                  首页课程与进度由「系统学习管家」初始化并自动同步
                </p>
                <p className="text-xs text-[var(--md-sys-color-on-surface-variant)] max-w-md mx-auto leading-relaxed">
                  新建笔记本后，系统学习管家会根据你的目标与资料自动生成学习进度模块与重点课程；也可随时点击下方按钮立即初始化。
                </p>
                <div className="pt-1">
                  <button
                    type="button"
                    disabled={conciergeRunning}
                    onClick={() => {
                      autoFollowRef.current = true;
                      scrollToDivider();
                      void triggerSystemConciergeSync(
                        `【初始化笔记本首页】笔记本：《${doc.title}》。请调用 notebook_update_overview 为首页规划并写入结构清晰的「学习进度模块」与「重点课程」。`,
                        {
                          openInHub: true,
                          userDisplayText: `【初始化笔记本】为《${doc.title}》规划首页进度模块与重点课程`,
                          toastOnDone: '系统学习管家已完成首页内容初始化 ✓',
                        },
                      );
                    }}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full text-xs font-medium bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)] hover:opacity-90 disabled:opacity-50"
                  >
                    <Bot className="w-3.5 h-3.5" />
                    <span>{conciergeRunning ? '系统管家正在初始化...' : '由系统学习管家初始化首页'}</span>
                  </button>
                </div>
              </div>
            ) : (
            <div className="rounded-3xl bg-[var(--md-sys-color-surface-container-low)] border border-[var(--md-sys-color-outline-variant)] p-5 md:p-7 space-y-5">
              <div className="grid grid-cols-1 sm:grid-cols-[220px_minmax(0,1fr)] items-center gap-6 md:gap-8">
                {/* Donut Ring */}
                <div className="relative mx-auto w-[210px] h-[210px] flex items-center justify-center">
                  <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
                    {/* Base track (尚未开始) */}
                    <circle
                      cx={cx}
                      cy={cy}
                      r={radius}
                      fill="none"
                      stroke="rgba(255,255,255,0.12)"
                      strokeWidth={strokeWidth}
                    />
                    {/* Strong arc (Blue) */}
                    {strongLen > 0 && (
                      <circle
                        cx={cx}
                        cy={cy}
                        r={radius}
                        fill="none"
                        stroke="#3b82f6"
                        strokeWidth={strokeWidth}
                        strokeDasharray={`${strongLen} ${circumference}`}
                        strokeLinecap="round"
                        transform={`rotate(-90 ${cx} ${cy})`}
                      />
                    )}
                    {/* Needs-work arc (Pink) */}
                    {needsLen > 0 && (
                      <circle
                        cx={cx}
                        cy={cy}
                        r={radius}
                        fill="none"
                        stroke="#f48fb1"
                        strokeWidth={strokeWidth}
                        strokeDasharray={`${needsLen} ${circumference}`}
                        strokeDashoffset={-strongLen}
                        strokeLinecap="round"
                        transform={`rotate(-90 ${cx} ${cy})`}
                      />
                    )}
                  </svg>

                  {/* Center percentage label */}
                  <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
                    <span className="text-[11.5px] text-[var(--md-sys-color-on-surface-variant)]">
                      你擅长的主题
                    </span>
                    <span className="text-3xl font-semibold tracking-tight mt-0.5 tabular-nums">
                      {progress.pct}%
                    </span>
                  </div>

                  {/* Floating count pills matching screenshot */}
                  {progress.strong > 0 && (
                    <span
                      style={{ left: strongBadgeX, top: strongBadgeY }}
                      className="absolute -translate-x-1/2 -translate-y-1/2 min-w-[26px] h-[22px] px-1.5 rounded-full bg-[#3b82f6] text-white text-[11px] font-semibold flex items-center justify-center shadow-md"
                    >
                      {progress.strong}
                    </span>
                  )}
                  {progress.notStarted > 0 && (
                    <span
                      style={{ left: remBadgeX, top: remBadgeY }}
                      className="absolute -translate-x-1/2 -translate-y-1/2 min-w-[26px] h-[22px] px-1.5 rounded-full bg-[#242629] border border-white/15 text-[var(--md-sys-color-on-surface)] text-[11px] font-semibold flex items-center justify-center shadow-md"
                    >
                      {progress.notStarted}
                    </span>
                  )}
                </div>

                {/* Right Topic Progress Bars */}
                <div className="space-y-4 min-w-0">
                  {(doc.topics ?? []).map((topic) => {
                    const ratio = Math.min(100, Math.round((topic.completed / Math.max(topic.total, 1)) * 100));
                    const barColor =
                      topic.status === 'strong'
                        ? 'bg-[#3b82f6]'
                        : topic.status === 'needs-work'
                          ? 'bg-[#f48fb1]'
                          : 'bg-white/20';
                    return (
                      <button
                        key={topic.id}
                        type="button"
                        onClick={() =>
                          void startNewSession(
                            `请带我学习「${topic.title}」，先了解我的掌握情况，再按需拉起最合适的讲解板块一步步讲清楚。`,
                            topic.title,
                          )
                        }
                        className="w-full text-left group space-y-1.5 hover:opacity-95 transition-opacity"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[13.5px] font-medium truncate group-hover:text-[var(--md-sys-color-primary)] transition-colors">
                            {topic.title}
                          </span>
                          <ArrowRight className="w-4 h-4 text-[var(--md-sys-color-on-surface-variant)] group-hover:translate-x-0.5 transition-transform shrink-0" />
                        </div>
                        <div className="w-full h-1.5 rounded-full bg-white/10 overflow-hidden">
                          <div
                            style={{ width: `${ratio}%` }}
                            className={`h-full rounded-full transition-all ${barColor}`}
                          />
                        </div>
                        <div className="text-[11px] text-[var(--md-sys-color-on-surface-variant)] tabular-nums">
                          {topic.completed > 0 ? `${topic.completed} / ${topic.total}` : topic.total}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Legend */}
              <div className="flex items-center justify-center gap-5 pt-1 text-[11.5px] text-[var(--md-sys-color-on-surface-variant)]">
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-full bg-[#3b82f6]" />
                  <span>强项</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-full bg-[#f48fb1]" />
                  <span>待提升领域</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-full bg-white/20" />
                  <span>尚未开始</span>
                </span>
              </div>
            </div>
            )}
          </section>

          {/* "重点课程" Section */}
          {(doc.focusLessons ?? []).length > 0 && (
          <section className="space-y-3">
            <h2 className="text-sm font-medium text-[var(--md-sys-color-on-surface)]">重点课程</h2>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {(doc.focusLessons ?? []).map((lesson) => (
                <button
                  key={lesson.id}
                  type="button"
                  onClick={() => void startNewSession(lesson.prompt, lesson.title)}
                  className="text-left p-4 rounded-2xl bg-[var(--md-sys-color-surface-container-low)] hover:bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] hover:border-[var(--md-sys-color-primary)]/45 transition-all space-y-1.5 group"
                >
                  <div className="text-[11.5px] italic text-[var(--md-sys-color-on-surface-variant)] truncate">
                    {lesson.category}
                  </div>
                  <div className="text-[15px] font-semibold group-hover:text-[var(--md-sys-color-primary)] transition-colors">
                    {lesson.title}
                  </div>
                </button>
              ))}
            </div>
          </section>
          )}

          {/* "学习任务" Section right in the red-circled area (below Focus Lessons, above blue-line Divider!) */}
          <section className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <CalendarClock className="w-4 h-4 text-[var(--md-sys-color-tertiary)]" />
                <h2 className="text-sm font-medium text-[var(--md-sys-color-on-surface)]">
                  学习任务与定时抽查
                </h2>
                {schedules.length > 0 && (
                  <span className="text-[11px] px-2 py-0.5 rounded-full bg-[var(--md-sys-color-surface-container-high)] text-[var(--md-sys-color-on-surface-variant)]">
                    {schedules.length}
                  </span>
                )}
              </div>
              <button
                type="button"
                onClick={() => setAddingTask((v) => !v)}
                className="inline-flex items-center gap-1 px-3 py-1 rounded-full text-xs bg-[var(--md-sys-color-surface-container-low)] hover:bg-[var(--md-sys-color-surface-container-high)] border border-[var(--md-sys-color-outline-variant)] transition-colors"
              >
                <Plus className="w-3.5 h-3.5 text-[var(--md-sys-color-primary)]" />
                <span>{addingTask ? '收起' : '新增学习任务'}</span>
              </button>
            </div>

            {addingTask && (
              <form
                onSubmit={handleAddLearningTask}
                className="p-4 rounded-2xl bg-[var(--md-sys-color-surface-container-low)] border border-[var(--md-sys-color-primary)]/45 grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs animate-fade-in-up"
              >
                <input
                  type="text"
                  value={taskTitle}
                  onChange={(e) => setTaskTitle(e.target.value)}
                  placeholder="任务名称（如：特征值概念晚间抽查）*"
                  className="px-3 py-2 rounded-xl bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] outline-none focus:border-[var(--md-sys-color-primary)]"
                />
                <input
                  type="text"
                  value={taskTopic}
                  onChange={(e) => setTaskTopic(e.target.value)}
                  placeholder={`抽查知识点（默认：${doc.title}）`}
                  className="px-3 py-2 rounded-xl bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] outline-none focus:border-[var(--md-sys-color-primary)]"
                />
                <div className="sm:col-span-2 grid grid-cols-3 gap-2">
                  <select
                    value={taskKind}
                    onChange={(e) => setTaskKind(e.target.value as typeof taskKind)}
                    className="px-2.5 py-2 rounded-xl bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)]"
                  >
                    <option value="quiz">互动小测卷</option>
                    <option value="flashcard-review">词卡背诵复习</option>
                    <option value="socratic-check">苏格拉底抽查</option>
                  </select>
                  <select
                    value={taskDelayMins}
                    onChange={(e) => setTaskDelayMins(Number(e.target.value))}
                    className="px-2.5 py-2 rounded-xl bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)]"
                  >
                    <option value={15}>15 分钟后提醒</option>
                    <option value={30}>30 分钟后提醒</option>
                    <option value={60}>1 小时后提醒</option>
                    <option value={180}>3 小时后提醒</option>
                    <option value={1440}>明天此时提醒</option>
                  </select>
                  <select
                    value={taskRepeatMins}
                    onChange={(e) => setTaskRepeatMins(Number(e.target.value))}
                    className="px-2.5 py-2 rounded-xl bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)]"
                  >
                    <option value={0}>单次任务</option>
                    <option value={120}>每 2 小时循环</option>
                    <option value={1440}>每天循环</option>
                    <option value={4320}>每 3 天循环</option>
                  </select>
                </div>
                <div className="sm:col-span-2 flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setAddingTask(false)}
                    className="px-3.5 py-1.5 rounded-full text-[var(--md-sys-color-on-surface-variant)]"
                  >
                    取消
                  </button>
                  <button
                    type="submit"
                    disabled={!taskTitle.trim()}
                    className="px-4 py-1.5 rounded-full font-medium bg-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-primary)] disabled:opacity-40"
                  >
                    添加任务
                  </button>
                </div>
              </form>
            )}

            {schedules.length === 0 ? (
              <div className="rounded-2xl bg-[var(--md-sys-color-surface-container-low)]/70 border border-dashed border-[var(--md-sys-color-outline-variant)] p-5 flex items-center justify-between gap-3 flex-wrap text-xs text-[var(--md-sys-color-on-surface-variant)]">
                <div className="flex items-center gap-2.5">
                  <AlarmClock className="w-4 h-4 text-[var(--md-sys-color-tertiary)] shrink-0" />
                  <span>暂无学习任务或定时抽查。可点右上角「新增学习任务」，或在下方对话框直接让学习管家为你制定抽查与复习计划。</span>
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {schedules.map((s) => (
                  <div
                    key={s.id}
                    className={`p-3.5 rounded-2xl border transition-all flex flex-col justify-between gap-2.5 ${
                      s.enabled
                        ? 'bg-[var(--md-sys-color-surface-container-low)] border-[var(--md-sys-color-outline-variant)] hover:border-[var(--md-sys-color-primary)]/40'
                        : 'bg-[var(--md-sys-color-surface-container-low)]/40 border-transparent opacity-60'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-[13.5px] font-semibold truncate">{s.title}</div>
                        <div className="text-[11px] text-[var(--md-sys-color-on-surface-variant)] truncate mt-0.5">
                          {s.topic} · {s.scheduleLabel}
                        </div>
                      </div>
                      <span className="px-2 py-0.5 rounded-full text-[10.5px] font-mono bg-[var(--md-sys-color-tertiary-container)] text-[var(--md-sys-color-tertiary)] shrink-0">
                        {s.enabled ? formatNextRun(s.nextRunAt) : '已暂停'}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2 pt-1 border-t border-[var(--md-sys-color-outline-variant)]/50">
                      <button
                        type="button"
                        onClick={() => void triggerStudyScheduleNow(s.id)}
                        className="inline-flex items-center gap-1 px-3 py-1 rounded-full text-[11px] font-medium bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)] hover:opacity-90"
                      >
                        <Play className="w-3 h-3" />
                        <span>立即开始</span>
                      </button>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => toggleStudySchedule(s.id)}
                          className="px-2.5 py-1 rounded-full text-[11px] bg-[var(--md-sys-color-surface-container-high)] hover:bg-[var(--md-sys-color-surface-container-highest)]"
                        >
                          {s.enabled ? '暂停' : '启用'}
                        </button>
                        <button
                          type="button"
                          onClick={() => deleteStudySchedule(s.id)}
                          className="p-1 rounded-full text-[var(--md-sys-color-on-surface-variant)] hover:text-red-400"
                          title="删除任务"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>

        {/* Side Column (Desktop Right / Mobile Below): Sessions List + Sources */}
        <aside className="space-y-5">
          {/* Sessions Card (No "+ 新会话" button — sessions are dispatched by 教务处学习管家 or started from topics/lessons!) */}
          <div className="rounded-3xl bg-[var(--md-sys-color-surface-container-low)] border border-[var(--md-sys-color-outline-variant)] p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <MessageSquare className="w-4 h-4 text-[var(--md-sys-color-primary)]" />
                <h2 className="text-sm font-semibold">学习会话</h2>
                <span className="text-[11px] text-[var(--md-sys-color-on-surface-variant)]">
                  {sessions.length}
                </span>
              </div>
              <span className="text-[10.5px] text-[var(--md-sys-color-on-surface-variant)]">
                由教务处派发
              </span>
            </div>

            {sessions.length === 0 ? (
              <div className="py-8 text-center text-xs text-[var(--md-sys-color-on-surface-variant)] space-y-1">
                <p>当前笔记本还没有学习会话</p>
                <p className="opacity-75">在下方「教务处」输入框布置讲解/转化任务，或点击左侧重点课程开启</p>
              </div>
            ) : (
              <div className="space-y-2 max-h-[420px] overflow-y-auto pr-0.5">
                {sessions.map((sess) => {
                  const badge = stageBadge(sess.activeStage);
                  const lastMsg = sess.messages[sess.messages.length - 1]?.text ?? '';
                  const isBgRunning = Boolean(runningTurns[`session:${doc.id}:${sess.id}`]);
                  return (
                    <div
                      key={sess.id}
                      data-ctx-session-id={sess.id}
                      onClick={() => void openSession(sess.id)}
                      className="group p-3 rounded-2xl bg-[var(--md-sys-color-surface-container)] hover:bg-[var(--md-sys-color-surface-container-high)] border border-transparent hover:border-[var(--md-sys-color-primary)]/35 cursor-pointer transition-all space-y-1.5"
                    >
                      <div className="flex items-start justify-between gap-2">
                        {renamingSessionId === sess.id ? (
                          <form
                            onClick={(e) => e.stopPropagation()}
                            onSubmit={(e) => {
                              e.preventDefault();
                              if (sessionTitleDraft.trim()) renameSession(sess.id, sessionTitleDraft);
                              setRenamingSessionId(null);
                            }}
                            className="flex-1 flex items-center gap-1 min-w-0"
                          >
                            <input
                              type="text"
                              value={sessionTitleDraft}
                              onChange={(e) => setSessionTitleDraft(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === 'Escape') setRenamingSessionId(null);
                              }}
                              autoFocus
                              className="flex-1 min-w-0 px-2 py-0.5 rounded-lg text-[12.5px] bg-[var(--md-sys-color-surface-container-high)] border border-[var(--md-sys-color-primary)] outline-none"
                            />
                            <button
                              type="submit"
                              className="p-1 rounded-full text-emerald-400 hover:bg-emerald-500/15"
                              title="保存"
                            >
                              <Check className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setRenamingSessionId(null)}
                              className="p-1 rounded-full text-[var(--md-sys-color-on-surface-variant)]"
                              title="取消"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </form>
                        ) : (
                          <>
                            <div className="flex items-center gap-1.5 min-w-0">
                              {isBgRunning && (
                                <span
                                  className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse shrink-0"
                                  title="正在后台运行中"
                                />
                              )}
                              <span className="text-[13px] font-medium leading-snug line-clamp-1">
                                {sess.title}
                              </span>
                            </div>
                            <div className="flex items-center gap-0.5 shrink-0">
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setSessionTitleDraft(sess.title);
                                  setRenamingSessionId(sess.id);
                                }}
                                className="p-1 rounded-full opacity-60 hover:opacity-100 hover:bg-[var(--md-sys-color-surface-container-highest)] transition-all"
                                title="修改会话名称"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  deleteSession(sess.id);
                                }}
                                className="p-1 rounded-full opacity-50 hover:opacity-100 hover:bg-red-500/15 hover:text-red-400 transition-all"
                                title="删除会话"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </>
                        )}
                      </div>

                      {lastMsg && (
                        <p className="text-[11.5px] text-[var(--md-sys-color-on-surface-variant)] line-clamp-2 leading-relaxed">
                          {lastMsg.replace(/[$#*`]/g, '')}
                        </p>
                      )}

                      <div className="flex items-center justify-between gap-2 pt-0.5 text-[10.5px] text-[var(--md-sys-color-on-surface-variant)]">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          {isBgRunning && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 font-medium">
                              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                              <span>后台进行中</span>
                            </span>
                          )}
                          {badge ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)] font-medium">
                              {badge.icon}
                              <span>已拉起 {badge.label}</span>
                            </span>
                          ) : (
                            <span className="px-2 py-0.5 rounded-full bg-[var(--md-sys-color-surface-container-low)]">
                              对话中
                            </span>
                          )}
                        </div>
                        <span className="tabular-nums">{formatShortTime(sess.updatedAt)}</span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Study Files & Sources Card */}
          <div className="rounded-3xl bg-[var(--md-sys-color-surface-container-low)] border border-[var(--md-sys-color-outline-variant)] p-4 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold flex items-center gap-1.5">
                <FileText className="w-3.5 h-3.5 text-[var(--md-sys-color-tertiary)]" />
                <span>学习资料文件 ({sources.length})</span>
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={importing}
                  onClick={triggerHubFileUpload}
                  className="text-[11px] text-[var(--md-sys-color-primary)] hover:underline disabled:opacity-50"
                >
                  {importing ? '上传中...' : '+ 上传文件'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setModalMode('paste');
                    setSourceModalOpen(true);
                  }}
                  className="text-[11px] text-[var(--md-sys-color-on-surface-variant)] hover:text-[var(--md-sys-color-on-surface)]"
                >
                  粘贴
                </button>
              </div>
            </div>
            {sources.length === 0 ? (
              <button
                type="button"
                disabled={importing}
                onClick={triggerHubFileUpload}
                className="w-full py-4 px-3 rounded-2xl border border-dashed border-[var(--md-sys-color-outline-variant)] hover:border-[var(--md-sys-color-primary)]/60 text-[11.5px] text-[var(--md-sys-color-on-surface-variant)] hover:text-[var(--md-sys-color-on-surface)] flex flex-col items-center gap-1.5 transition-colors disabled:opacity-50"
              >
                <FileUp className="w-4 h-4 text-[var(--md-sys-color-primary)]" />
                <span>点击上传 PDF / Word / PPT / Markdown / 代码 / 图片</span>
              </button>
            ) : (
              <div className="space-y-1.5">
                {sources.map((src) => (
                  <div
                    key={src.id}
                    data-ctx-source-id={src.id}
                    onClick={() => openMaterialViewer(src.id)}
                    className="flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl bg-[var(--md-sys-color-surface-container)] hover:bg-[var(--md-sys-color-surface-container-high)] cursor-pointer text-xs transition-colors"
                    title="点击在应用内打开阅读与批注（右键更多操作）"
                  >
                    <div className="flex items-center gap-2 min-w-0 flex-1">
                      {sourceIcon(src.kind)}
                      <div className="min-w-0 flex-1">
                        <div className="truncate font-medium">{src.title}</div>
                        <div className="text-[10px] text-[var(--md-sys-color-on-surface-variant)] flex items-center gap-1.5">
                          <span className="uppercase">{src.kind}</span>
                          {src.sizeBytes ? <span>· {formatFileSize(src.sizeBytes)}</span> : null}
                        </div>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        deleteNotebookSource(src.id);
                      }}
                      className="p-1 rounded-full text-[var(--md-sys-color-on-surface-variant)] hover:text-red-400"
                      title="移除资料"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Study Concierge ("学习管家") folded sessions list right beneath Study Files */}
          <StudyConciergeCard onSelectSession={scrollToDivider} />
        </aside>
        </div>
        )}

        {/* Dedicated Full-Page Study Concierge View (lifts Hub dashboard out completely; returns to Hub when scrolled to top & clicking Back to Home) */}
        {activeConcierge && (
          <section ref={dividerRef} className="space-y-5 animate-fade-in-up">
            {/* Top Back-to-Home Bar — highlighted when scrolled to top to return to Hub & fold this session */}
            <div className="max-w-3xl mx-auto flex flex-col gap-3">
              <div
                className={`flex items-center justify-between gap-3 px-4 py-2.5 rounded-2xl border transition-all ${
                  isAtTop
                    ? 'bg-[var(--md-sys-color-primary-container)]/45 border-[var(--md-sys-color-primary)]/45 shadow-md'
                    : 'bg-[var(--md-sys-color-surface-container-low)] border-[var(--md-sys-color-outline-variant)]'
                }`}
              >
                <div className="flex items-center gap-2 min-w-0">
                  <Bot className="w-4 h-4 text-[var(--md-sys-color-primary)] shrink-0" />
                  <span className="text-xs md:text-[13px] font-semibold truncate">
                    {activeConcierge.isSystem
                      ? '系统学习管家 · 初始化与进度同步'
                      : '教务处学习管家 · 规划课程与布置讲解任务'}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    startNewConciergeSession();
                    if (hubScrollRef.current) hubScrollRef.current.scrollTop = 0;
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-medium bg-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-primary)] hover:opacity-90 shadow-sm shrink-0 transition-opacity"
                  title="返回笔记本主页并折叠收纳此管家会话"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span>回到主页</span>
                </button>
              </div>
              <div className="h-px bg-gradient-to-r from-transparent via-[var(--md-sys-color-primary)]/40 to-transparent" />
            </div>

            {/* Concierge Conversation Messages */}
            <div className="max-w-3xl mx-auto space-y-4">
              {activeConcierge.messages.map((m) => {
                if (m.role === 'tool') {
                  return (
                    <div
                      key={m.id}
                      className={`px-3 py-1.5 rounded-xl text-[11.5px] flex items-center gap-2 border ${
                        m.isError
                          ? 'bg-red-500/10 border-red-500/30 text-red-300'
                          : 'bg-[var(--md-sys-color-surface-container-low)] border-[var(--md-sys-color-outline-variant)] text-[var(--md-sys-color-on-surface-variant)]'
                      }`}
                    >
                      <Wrench className="w-3.5 h-3.5 shrink-0 text-[var(--md-sys-color-primary)]" />
                      <span className="font-mono text-[11px] text-[var(--md-sys-color-primary)] shrink-0">
                        {m.toolName}
                      </span>
                      <span className="truncate flex-1">{m.text}</span>
                    </div>
                  );
                }
                if (m.role === 'user') {
                  return (
                    <div key={m.id} className="flex justify-end" data-ctx-msg-id={m.id} data-ctx-msg-text={m.text}>
                      <div className="max-w-[85%] px-4 py-2.5 rounded-3xl rounded-br-md bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)]/70 text-[14px] leading-relaxed whitespace-pre-wrap">
                        <MessageAttachmentsRow attachments={m.attachments} />
                        {m.text}
                      </div>
                    </div>
                  );
                }
                return (
                  <div key={m.id} className="space-y-1.5" data-ctx-msg-id={m.id} data-ctx-msg-text={m.text}>
                    <div className="text-[14px] leading-relaxed text-[var(--md-sys-color-on-surface)]">
                      {m.text ? (
                        <MathMarkdown content={m.text} />
                      ) : conciergeRunning ? (
                        <span className="text-xs text-[var(--md-sys-color-primary)] animate-pulse">
                          学习管家正在规划与调度中...
                        </span>
                      ) : null}
                    </div>
                    {m.text && (
                      <div className="flex items-center gap-2 text-[11px] text-[var(--md-sys-color-on-surface-variant)]">
                        <button
                          type="button"
                          onClick={() => {
                            void navigator.clipboard?.writeText(m.text);
                            setCopiedId(m.id);
                            window.setTimeout(() => setCopiedId((c) => (c === m.id ? null : c)), 1500);
                          }}
                          className="p-1 rounded hover:bg-[var(--md-sys-color-surface-container-high)]"
                          title="复制"
                        >
                          {copiedId === m.id ? (
                            <Check className="w-3.5 h-3.5 text-[var(--md-sys-color-mastery)]" />
                          ) : (
                            <Copy className="w-3.5 h-3.5" />
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => void speakText(m.text)}
                          className="p-1 rounded hover:bg-[var(--md-sys-color-surface-container-high)]"
                          title="朗读"
                        >
                          <Volume2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}

              <SwarmPanel />
              <AskUserCard variant="inline" />
            </div>
          </section>
        )}
        </div>
      </div>

      {/* Floating Back-to-Bottom Button when Concierge conversation is open & not at bottom */}
      {showScrollDown && (
        <div className="pointer-events-none absolute bottom-36 left-0 right-0 flex justify-center z-30">
          <button
            type="button"
            onClick={scrollHubToBottom}
            className="pointer-events-auto inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-[var(--md-sys-color-surface-container-high)]/95 hover:bg-[var(--md-sys-color-surface-container-highest)] border border-[var(--md-sys-color-outline-variant)] text-xs font-medium text-[var(--md-sys-color-on-surface)] shadow-xl backdrop-blur-md transition-all animate-fade-in-up"
          >
            <ArrowDown className="w-3.5 h-3.5 text-[var(--md-sys-color-primary)]" />
            <span>{conciergeRunning ? '回到底部继续跟随' : '回到底部'}</span>
          </button>
        </div>
      )}

      {/* Transparent Floating Bottom Composer — talks directly to Study Concierge! */}
      <div className="pointer-events-none absolute inset-x-0 bottom-0 px-3.5 md:px-8 pb-3 pt-1 z-20">
        <div className="max-w-3xl mx-auto pointer-events-auto">
          <UnifiedComposer
            value={promptInput}
            onChange={setPromptInput}
            onSubmit={handleHubPromptSubmit}
            isRunning={conciergeRunning}
            onStop={() => void stopGeneration()}
            placeholder={`联系教务处学习管家：规划《${doc.title}》课程、安排抽查，或布置讲解 / 拍照与文件转笔记任务...`}
          />
        </div>
      </div>

      {/* Source Content Preview Dialog */}
      <Dialog.Root open={Boolean(previewSource)} onOpenChange={(o) => !o && setPreviewSource(null)}>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 bg-black/55 backdrop-blur-xs z-50" />
          <Dialog.Content className="fixed left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 z-50 w-[min(600px,94vw)] max-h-[80vh] rounded-3xl bg-[var(--md-sys-color-surface-container-low)] border border-[var(--md-sys-color-outline-variant)] shadow-2xl p-5 flex flex-col gap-3">
            <div className="flex items-center justify-between gap-2">
              <Dialog.Title className="text-sm font-semibold truncate">
                {previewSource?.title}
              </Dialog.Title>
              <button
                type="button"
                onClick={() => setPreviewSource(null)}
                className="p-1.5 rounded-full hover:bg-[var(--md-sys-color-surface-container-high)]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            {previewSource?.filePath && (
              <div className="text-[11px] font-mono text-[var(--md-sys-color-on-surface-variant)] truncate">
                Vault 路径：{previewSource.filePath}
              </div>
            )}
            <pre className="flex-1 overflow-auto p-3.5 rounded-2xl bg-[var(--md-sys-color-surface-container)] text-xs leading-relaxed whitespace-pre-wrap break-words font-mono">
              {previewSource?.content || '（无预览正文）'}
            </pre>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>

      {/* Add Source Modal (Native Files first + Optional Paste/URL) */}
      <Dialog.Root open={sourceModalOpen} onOpenChange={setSourceModalOpen}>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 bg-black/55 backdrop-blur-xs z-50" />
          <Dialog.Content className="fixed left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 z-50 w-[min(480px,94vw)] rounded-3xl bg-[var(--md-sys-color-surface-container-low)] border border-[var(--md-sys-color-outline-variant)] shadow-2xl p-5 space-y-4">
            <div className="flex items-center justify-between">
              <Dialog.Title className="text-sm font-semibold">添加学习资料</Dialog.Title>
              <button
                type="button"
                onClick={() => setSourceModalOpen(false)}
                className="p-1.5 rounded-full hover:bg-[var(--md-sys-color-surface-container-high)]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-1.5 p-1 rounded-full bg-[var(--md-sys-color-surface-container)]">
              <button
                type="button"
                onClick={() => setModalMode('file')}
                className={`py-1.5 rounded-full text-xs font-medium ${
                  modalMode === 'file'
                    ? 'bg-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-primary)]'
                    : 'text-[var(--md-sys-color-on-surface-variant)]'
                }`}
              >
                本地文件导入
              </button>
              <button
                type="button"
                onClick={() => setModalMode('paste')}
                className={`py-1.5 rounded-full text-xs font-medium ${
                  modalMode === 'paste'
                    ? 'bg-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-primary)]'
                    : 'text-[var(--md-sys-color-on-surface-variant)]'
                }`}
              >
                粘贴文本 / 网址
              </button>
            </div>

            {modalMode === 'file' ? (
              <button
                type="button"
                disabled={importing}
                onClick={triggerHubFileUpload}
                className="w-full py-9 px-4 rounded-2xl border-2 border-dashed border-[var(--md-sys-color-outline-variant)] hover:border-[var(--md-sys-color-primary)] flex flex-col items-center gap-2 text-xs text-[var(--md-sys-color-on-surface-variant)] hover:text-[var(--md-sys-color-on-surface)] transition-colors disabled:opacity-50"
              >
                <FolderOpen className="w-8 h-8 text-[var(--md-sys-color-primary)]" />
                <span className="text-sm font-medium text-[var(--md-sys-color-on-surface)]">
                  {importing ? '正在上传并解析文件...' : '选择本地学习文件（支持多选）'}
                </span>
                <span>支持 PDF、Word (.docx)、PPT (.pptx)、Markdown、TXT、CSV、代码与图片</span>
              </button>
            ) : (
              <form onSubmit={handleAddSource} className="space-y-3">
                <div className="grid grid-cols-2 gap-1.5 p-1 rounded-full bg-[var(--md-sys-color-surface-container)]">
                  {(
                    [
                      { id: 'note', label: '文本摘录' },
                      { id: 'url', label: '网页链接' },
                    ] as const
                  ).map((k) => (
                    <button
                      key={k.id}
                      type="button"
                      onClick={() => setSrcKind(k.id)}
                      className={`py-1.5 rounded-full text-xs font-medium ${
                        srcKind === k.id
                          ? 'bg-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-primary)]'
                          : 'text-[var(--md-sys-color-on-surface-variant)]'
                      }`}
                    >
                      {k.label}
                    </button>
                  ))}
                </div>

                <input
                  type="text"
                  value={srcTitle}
                  onChange={(e) => setSrcTitle(e.target.value)}
                  placeholder="资料名称（例：Attention Is All You Need 3.2节）"
                  className="w-full px-3.5 py-2 rounded-xl text-xs bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] outline-none focus:border-[var(--md-sys-color-primary)]"
                />
                <textarea
                  rows={4}
                  value={srcContent}
                  onChange={(e) => setSrcContent(e.target.value)}
                  placeholder="粘贴核心正文、公式摘要或 URL..."
                  className="w-full px-3.5 py-2 rounded-xl text-xs bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] outline-none focus:border-[var(--md-sys-color-primary)] resize-none"
                />
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setSourceModalOpen(false)}
                    className="px-4 py-1.5 rounded-full text-xs text-[var(--md-sys-color-on-surface-variant)]"
                  >
                    取消
                  </button>
                  <button
                    type="submit"
                    disabled={!srcTitle.trim()}
                    className="px-4 py-1.5 rounded-full text-xs font-medium bg-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-primary)] disabled:opacity-45"
                  >
                    添加到笔记本
                  </button>
                </div>
              </form>
            )}
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </div>
  );
};
