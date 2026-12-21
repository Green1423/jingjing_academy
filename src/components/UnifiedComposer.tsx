import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import * as Dialog from '@radix-ui/react-dialog';
import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import {
  ArrowUp,
  Camera,
  Check,
  ChevronDown,
  Database,
  FileCode2,
  FilePlus2,
  FileText,
  FolderOpen,
  Gauge,
  Image as ImageIcon,
  Loader2,
  Mic,
  Minimize2,
  Plus,
  Search,
  Shield,
  ShieldAlert,
  ShieldCheck,
  ShieldOff,
  Square,
  X,
} from 'lucide-react';
import { useAcademyStore } from '@/store/useAcademyStore';
import type { ComposerAttachment, NotebookSource, PermissionPreset } from '@/types/models';
import { startWavRecording, type WavRecorderHandle } from '@/utils/audio';
import {
  convertNotebookSourceToComposerAttachment,
  processFileToComposerAttachment,
} from '@/utils/attachments';
import { formatFileSize, formatTokens } from '@/utils/format';
import { CommandApprovalCard } from '@/components/CommandApprovalCard';
import { InlineMath } from '@/components/MathMarkdown';
import { STATUS_COLORS } from '@/theme/palette';

// 自定义命令审批预设（启发式，不是 OS 沙箱）。id 仅用于持久化兼容，不是 DSH 默认预设表。
const PERMISSION_PRESETS: {
  id: PermissionPreset;
  label: string;
  desc: string;
  icon: React.ReactNode;
}[] = [
  {
    id: 'workspace-write',
    label: '工作区命令确认',
    desc: '工作区内只读命令自动放行；其余命令逐次确认，高危命令强制确认',
    icon: <ShieldCheck className="w-3.5 h-3.5 text-[var(--md-sys-color-primary)] shrink-0" />,
  },
  {
    id: 'read-only-safe',
    label: '只读自动放行',
    desc: '工作区内被判定为只读的命令自动放行；其余命令逐次确认，高危命令强制确认',
    icon: <Shield className="w-3.5 h-3.5 text-[var(--md-sys-color-mastery)] shrink-0" />,
  },
  {
    id: 'full-access',
    label: '宽松放行',
    desc: '常规与网络命令自动放行；高危破坏性命令仍强制逐次确认',
    icon: <ShieldAlert className="w-3.5 h-3.5 text-[var(--md-sys-color-tertiary)] shrink-0" />,
  },
  {
    id: 'strict-silent',
    label: '静默拒绝',
    desc: '需审批的命令一律自动拒绝且不弹窗；只读判定仍可能放行，并非只读沙箱',
    icon: <ShieldOff className="w-3.5 h-3.5 text-[var(--md-sys-color-error)] shrink-0" />,
  },
];

interface UnifiedComposerProps {
  value: string;
  onChange: (v: string) => void;
  onSubmit: (attachments: ComposerAttachment[]) => void | Promise<void>;
  placeholder?: string;
  isRunning?: boolean;
  onStop?: () => void;
  onAddSourceClick?: () => void;
  showTelemetry?: boolean;
  /** 显示左侧的命令审批预设 selector；首次引导页面可关闭，默认保持显示。 */
  showPermissionPreset?: boolean;
  /** 允许在未输入文字、未附加文件时提交（由外层按自身业务条件判定是否满足）。 */
  allowEmptySubmit?: boolean;
  /** 在输入框下方渲染外层自定义操作（例如新建笔记本的「创建笔记本」主按钮）。 */
  renderFooterAction?: (state: ComposerActionState) => React.ReactNode;
  compact?: boolean;
  rows?: number;
}

export interface ComposerActionState {
  /** 走与发送箭头 / Enter 完全一致的提交流程（含 composer 内已附加的文件）。 */
  submit: () => void;
  canSubmit: boolean;
  hasAttachments: boolean;
  isRunning: boolean;
  attaching: boolean;
}

/**
 * Harness-style AI Composer:
 * - Inline attachment strip at the TOP inside the composer box (square photo thumbnails & file chips with × remove).
 * - Persistent `<input>` refs directly on the composer (never inside transient modals/dropdowns) so Android camera/file pickers return cleanly without losing state.
 * - Left controls: (+) 拍照 / 添加图片 / 添加文件 / /compact | 自定义命令审批预设选择器
 * - Right controls: ASR mic + circular ↑ send / stop button (enabled whenever text OR attachments are present)
 */
export const UnifiedComposer: React.FC<UnifiedComposerProps> = ({
  value,
  onChange,
  onSubmit,
  placeholder = '发消息或创建学习任务，模型会自动选择最合适的讲解方式并按需联网搜索',
  isRunning = false,
  onStop,
  showTelemetry = true,
  showPermissionPreset = true,
  allowEmptySubmit = false,
  renderFooterAction,
  compact = false,
  rows = 2,
}) => {
  const { docId,
    approvalStage,
    sources,
    config,
    telemetry,
    pendingApproval,
    pendingQuestion,
    viewMode,
    mobileSessionPane,
    mainlineHallOpen,
    setPermissionPreset,
    compactNow,
    transcribeWav,
    showToast, } = useAcademyStore(
    useShallow((s) => {
      // Streaming replaces the document each delta; the composer only needs
      // the notebook identity, source list identity and the active stage for
      // approval placement. Derive those here instead of subscribing to doc.
      const approvalStage = s.viewMode === 'session'
        ? (s.doc.sessions ?? []).find((session) => session.id === s.activeSessionId)?.activeStage
        : undefined;
      return {
        docId: s.doc.id, sources: s.doc.sources, approvalStage,
        config: s.config, telemetry: s.telemetry, pendingApproval: s.pendingApproval,
        pendingQuestion: s.pendingQuestion, viewMode: s.viewMode,
        mobileSessionPane: s.mobileSessionPane, mainlineHallOpen: s.mainlineHallOpen,
        setPermissionPreset: s.setPermissionPreset, compactNow: s.compactNow,
        transcribeWav: s.transcribeWav, showToast: s.showToast,
      };
    }),
  );

  const [recording, setRecording] = useState(false);
  const [startingRecording, setStartingRecording] = useState(false);
  const [transcribing, setTranscribing] = useState(false);
  const [attachments, setAttachments] = useState<ComposerAttachment[]>([]);
  const [attaching, setAttaching] = useState(false);
  const [existingPickerOpen, setExistingPickerOpen] = useState(false);
  const [existingQuery, setExistingQuery] = useState('');
  const [pendingSourceIds, setPendingSourceIds] = useState<string[]>([]);

  // Attachments/references belong to one notebook. Switching notebooks must
  // clear the composer so an old library reference cannot be carried over.
  useEffect(() => {
    setAttachments([]);
    setExistingPickerOpen(false);
    setExistingQuery('');
    setPendingSourceIds([]);
  }, [docId]);

  const recorderRef = useRef<WavRecorderHandle | null>(null);
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      const handle = recorderRef.current;
      recorderRef.current = null;
      // Switching views unmounts the composer. Release the hardware capture
      // immediately; an unmounted composer must never keep the mic lit.
      if (handle) void handle.stop().catch(() => undefined);
    };
  }, []);
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const composingRef = useRef(false);

  const activePresetId: PermissionPreset = config.permissionPreset ?? 'workspace-write';
  // With a real stage visible, the approval lives in Whale-chan's narration
  // bubble (StageFooter). Keep this composer window only as the fallback for
  // chat-only / mobile-chat / flashcard views where that bubble is not mounted.
  const whaleBubbleVisible =
    viewMode === 'session' &&
    !mainlineHallOpen &&
    approvalStage !== undefined &&
    approvalStage !== 'none' &&
    approvalStage !== 'flashcard' &&
    !(
      mobileSessionPane === 'chat' &&
      typeof window !== 'undefined' &&
      !window.matchMedia('(min-width: 768px)').matches
    );
  const approvalInWhaleBubble =
    whaleBubbleVisible && Boolean(pendingApproval) && !pendingQuestion;
  const currentPreset =
    PERMISSION_PRESETS.find((p) => p.id === activePresetId) ?? PERMISSION_PRESETS[0];
  const allSources = sources ?? [];
  const sourceCount = allSources.length;

  const attachedExistingIds = useMemo(
    () => new Set(attachments.map((a) => a.existingSourceId).filter(Boolean) as string[]),
    [attachments],
  );

  const filteredSources = useMemo(() => {
    const q = existingQuery.trim().toLowerCase();
    if (!q) return allSources;
    return allSources.filter(
      (s) =>
        s.title.toLowerCase().includes(q) ||
        s.kind.toLowerCase().includes(q) ||
        (s.content || '').slice(0, 300).toLowerCase().includes(q),
    );
  }, [allSources, existingQuery]);

  const openExistingPicker = () => {
    if (allSources.length === 0) {
      showToast('当前笔记本暂无已上传的学习资料');
      return;
    }
    setExistingQuery('');
    setPendingSourceIds(Array.from(attachedExistingIds));
    setExistingPickerOpen(true);
  };

  const togglePendingSource = (sourceId: string) => {
    setPendingSourceIds((prev) =>
      prev.includes(sourceId) ? prev.filter((id) => id !== sourceId) : [...prev, sourceId],
    );
  };

  const confirmExistingSources = async () => {
    setExistingPickerOpen(false);
    const chosenSet = new Set(pendingSourceIds);
    // Keep all freshly uploaded attachments + already-attached reused ones that remain selected
    const kept = attachments.filter(
      (a) => !a.existingSourceId || chosenSet.has(a.existingSourceId),
    );
    const toAddIds = pendingSourceIds.filter((id) => !attachedExistingIds.has(id));
    if (toAddIds.length === 0) {
      setAttachments(kept);
      return;
    }
    setAttaching(true);
    try {
      const added: ComposerAttachment[] = [];
      for (const sid of toAddIds) {
        const src = allSources.find((s) => s.id === sid);
        if (!src) continue;
        try {
          const att = await convertNotebookSourceToComposerAttachment(docId, src);
          added.push(att);
        } catch (err) {
          showToast(`读取已上传资料失败（${src.title}）：${String(err)}`);
        }
      }
      setAttachments([...kept, ...added].slice(0, 8));
    } finally {
      setAttaching(false);
    }
  };

  const renderSourceKindIcon = (kind: NotebookSource['kind']) => {
    if (kind === 'image') return <ImageIcon className="w-4 h-4 text-[var(--md-sys-color-mastery)] shrink-0" />;
    if (kind === 'code') return <FileCode2 className="w-4 h-4 text-[var(--md-sys-color-primary)] shrink-0" />;
    if (kind === 'pdf') return <FileText className="w-4 h-4 text-[var(--md-sys-color-error)] shrink-0" />;
    return <FileText className="w-4 h-4 text-[var(--md-sys-color-primary)] shrink-0" />;
  };

  const ingestFiles = async (files: FileList | File[] | null, forceImage = false) => {
    if (!files || files.length === 0) return;
    setAttaching(true);
    try {
      const added: ComposerAttachment[] = [];
      for (const file of Array.from(files).slice(0, 6)) {
        try {
          const item = await processFileToComposerAttachment(file, forceImage);
          added.push(item);
        } catch (err) {
          showToast(`附件处理失败（${file.name || '图片'}）：${String(err)}`);
        }
      }
      if (added.length > 0) {
        setAttachments((prev) => [...prev, ...added].slice(0, 8));
      }
    } finally {
      setAttaching(false);
    }
  };

  const handleToggleMic = async () => {
    if (recording) {
      setRecording(false);
      const handle = recorderRef.current;
      recorderRef.current = null;
      if (!handle) return;
      setTranscribing(true);
      try {
        const wav = await handle.stop();
        const text = await transcribeWav(wav);
        if (text) {
          onChange(value ? `${value} ${text}` : text);
        }
      } catch (e) {
        showToast(`语音识别未完成：${String(e)}`);
      } finally {
        setTranscribing(false);
      }
      return;
    }
    if (startingRecording) return;

    try {
      setStartingRecording(true);
      const handle = await startWavRecording();
      if (!mountedRef.current) {
        void handle.stop().catch(() => undefined);
        return;
      }
      recorderRef.current = handle;
      setRecording(true);
    } catch (e) {
      showToast(`无法打开麦克风：${String(e)}`);
    } finally {
      if (mountedRef.current) setStartingRecording(false);
    }
  };

  const canSubmit =
    (value.trim().length > 0 || attachments.length > 0 || allowEmptySubmit) &&
    !isRunning &&
    !attaching;

  const triggerSubmit = () => {
    if (!canSubmit) return;
    const payload = attachments;
    setAttachments([]);
    void onSubmit(payload);
  };

  const handleFormSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    triggerSubmit();
  };

  const handleTextareaPaste = (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const items = e.clipboardData?.items;
    if (!items) return;
    const imgs: File[] = [];
    for (const it of Array.from(items)) {
      if (it.type.startsWith('image/')) {
        const f = it.getAsFile();
        if (f) imgs.push(f);
      }
    }
    if (imgs.length > 0) {
      e.preventDefault();
      void ingestFiles(imgs, true);
    }
  };

  const pct = Math.max(0, Math.min(100, telemetry.contextUsagePct));
  const r = 5.5;
  const circ = 2 * Math.PI * r;
  const dashOffset = circ * (1 - pct / 100);

  return (
    <div className="w-full space-y-2">
      {!approvalInWhaleBubble && <CommandApprovalCard />}

      {/* Persistent hidden file/camera inputs directly mounted on composer (Android WebView safe) */}
      <input
        ref={cameraInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        className="sr-only"
        onChange={(e) => {
          void ingestFiles(e.target.files, true);
          e.target.value = '';
        }}
      />
      <input
        ref={imageInputRef}
        type="file"
        accept="image/*"
        multiple
        className="sr-only"
        onChange={(e) => {
          void ingestFiles(e.target.files, true);
          e.target.value = '';
        }}
      />
      <input
        ref={fileInputRef}
        type="file"
        accept=".pdf,.docx,.pptx,.xlsx,.md,.txt,.csv,.json,.py,.ts,.tsx,.js,.rs,.c,.cpp,.java,image/*"
        multiple
        className="sr-only"
        onChange={(e) => {
          void ingestFiles(e.target.files, false);
          e.target.value = '';
        }}
      />

      <form
        onSubmit={handleFormSubmit}
        className={`rounded-jj-26 bg-[var(--md-sys-color-surface-container)]/92 border border-[var(--md-sys-color-outline-variant)] focus-within:border-[var(--md-sys-color-primary)]/50 transition composer-float-shadow ${
          compact ? 'px-3 pt-2.5 pb-2' : 'px-4 pt-3.5 pb-2.5'
        }`}
      >
        {/* Harness-Style Inline Attachment Strip (square photo thumbnails + file chips right above textarea) */}
        {(attachments.length > 0 || attaching) && (
          <div className="mb-2.5 flex items-center gap-2 overflow-x-auto no-scrollbar pb-0.5">
            {attachments.map((att) =>
              att.kind === 'image' && att.dataUrl ? (
                <div
                  key={att.id}
                  className="relative group w-16 h-16 rounded-2xl overflow-hidden border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-scrim)]/25 shrink-0 shadow-sm"
                  title={att.name}
                >
                  <img
                    src={att.dataUrl}
                    alt={att.name}
                    className="w-full h-full object-cover block"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      setAttachments((prev) => prev.filter((item) => item.id !== att.id))
                    }
                    className="absolute top-1 right-1 w-5 h-5 rounded-full bg-[var(--md-sys-color-scrim)]/70 text-[var(--md-sys-color-inverse-on-surface)] hover:bg-[var(--md-sys-color-error-container)] flex items-center justify-center transition-colors"
                    title="移除图片"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </div>
              ) : (
                <div
                  key={att.id}
                  className="relative group h-16 max-w-[190px] px-3 py-2 rounded-2xl border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-high)] flex items-center gap-2 shrink-0 pr-7"
                  title={att.name}
                >
                  <span className="w-8 h-8 rounded-xl bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)] flex items-center justify-center shrink-0">
                    <FileText className="w-4 h-4" />
                  </span>
                  <div className="min-w-0">
                    <div className="text-jj-12 font-medium truncate">{att.name}</div>
                    <div className="text-jj-10 text-[var(--md-sys-color-on-surface-variant)] truncate">
                      {att.existingSourceId ? '资料库 · ' : ''}
                      {formatFileSize(att.sizeBytes, 0) || '已解析'}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      setAttachments((prev) => prev.filter((item) => item.id !== att.id))
                    }
                    className="absolute top-1.5 right-1.5 w-5 h-5 rounded-full bg-[var(--md-sys-color-scrim)]/40 text-[var(--md-sys-color-inverse-on-surface)] hover:bg-[var(--md-sys-color-error-container)] flex items-center justify-center transition-colors"
                    title="移除文件"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </div>
              ),
            )}
            {attaching && (
              <div className="h-16 px-3 rounded-2xl border border-dashed border-[var(--md-sys-color-outline-variant)] flex items-center gap-1.5 text-xs text-[var(--md-sys-color-on-surface-variant)] shrink-0">
                <Loader2 className="w-3.5 h-3.5 animate-spin text-[var(--md-sys-color-primary)]" />
                <span>处理附件中...</span>
              </div>
            )}
          </div>
        )}

        <textarea
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onPaste={handleTextareaPaste}
          onCompositionStart={() => {
            composingRef.current = true;
          }}
          onCompositionEnd={() => {
            composingRef.current = false;
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              // 中文/日文 IME：回车用于确认候选词时不能提交；只拦截发送，不 preventDefault 以免打断输入法。
              const native = e.nativeEvent;
              if (composingRef.current || native.isComposing || native.keyCode === 229) return;
              e.preventDefault();
              triggerSubmit();
            }
          }}
          rows={rows}
          placeholder={
            startingRecording
              ? '正在请求麦克风权限…'
              : recording
              ? '正在聆听语音...'
              : attachments.length > 0
                ? '补充你的问题或整理要求（直接发送将自动分析上方附件）...'
                : placeholder
          }
          className={`w-full bg-transparent text-[var(--md-sys-color-on-surface)] placeholder:text-[var(--md-sys-color-on-surface-variant)]/80 resize-none outline-none leading-relaxed ${
            compact ? 'text-jj-13' : 'text-jj-14'
          }`}
        />

        {/* Bottom Controls Row: Left (+ & 自定义审批预设) | Right (Mic & ↑) */}
        <div className="mt-1.5 flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 min-w-0">
            {/* Circular + Menu */}
            <DropdownMenu.Root>
              <DropdownMenu.Trigger asChild>
                <button
                  type="button"
                  aria-label="添加图片或文件"
                  className="w-8 h-8 rounded-full bg-[var(--md-sys-color-surface-container-high)] hover:bg-[var(--md-sys-color-surface-container-highest)] text-[var(--md-sys-color-on-surface)] flex items-center justify-center transition-colors shrink-0"
                  title="拍照、添加图片、添加文件或压缩上下文"
                >
                  <Plus className="w-4 h-4" />
                </button>
              </DropdownMenu.Trigger>
              <DropdownMenu.Portal>
                <DropdownMenu.Content data-slot="menu-content"
                  side="top"
                  align="start"
                  sideOffset={8}
                  className="z-50 w-52 p-1.5 rounded-2xl bg-[var(--md-sys-color-surface-container-high)] border border-[var(--md-sys-color-outline-variant)] shadow-2xl text-xs space-y-0.5"
                >
                  <DropdownMenu.Item
                    onSelect={() => {
                      cameraInputRef.current?.click();
                    }}
                    className="flex items-center gap-2 px-3 py-2 rounded-xl cursor-pointer outline-none hover:bg-[var(--md-sys-color-surface-container-highest)]"
                  >
                    <Camera className="w-3.5 h-3.5 text-[var(--md-sys-color-tertiary)]" />
                    <span>拍照（拍题 / 拍板书）</span>
                  </DropdownMenu.Item>
                  <DropdownMenu.Item
                    onSelect={() => {
                      imageInputRef.current?.click();
                    }}
                    className="flex items-center gap-2 px-3 py-2 rounded-xl cursor-pointer outline-none hover:bg-[var(--md-sys-color-surface-container-highest)]"
                  >
                    <ImageIcon className="w-3.5 h-3.5 text-[var(--md-sys-color-mastery)]" />
                    <span>添加图片 / 相册</span>
                  </DropdownMenu.Item>
                  <DropdownMenu.Item
                    onSelect={() => {
                      fileInputRef.current?.click();
                    }}
                    className="flex items-center gap-2 px-3 py-2 rounded-xl cursor-pointer outline-none hover:bg-[var(--md-sys-color-surface-container-highest)]"
                  >
                    <FilePlus2 className="w-3.5 h-3.5 text-[var(--md-sys-color-primary)]" />
                    <span>添加文件（PDF/Word/代码）</span>
                  </DropdownMenu.Item>
                  <DropdownMenu.Item
                    onSelect={() => openExistingPicker()}
                    className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl cursor-pointer outline-none hover:bg-[var(--md-sys-color-surface-container-highest)]"
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      <FolderOpen className="w-3.5 h-3.5 text-[var(--md-sys-color-tertiary)] shrink-0" />
                      <span className="truncate">选择已上传资料</span>
                    </span>
                    <span className="text-jj-10-5 font-mono px-1.5 py-0.5 rounded-full bg-[var(--md-sys-color-surface-container)] text-[var(--md-sys-color-on-surface-variant)] shrink-0">
                      {sourceCount}
                    </span>
                  </DropdownMenu.Item>
                  <div className="my-1 h-px bg-[var(--md-sys-color-outline-variant)]" />
                  <DropdownMenu.Item
                    onSelect={() => void compactNow()}
                    className="flex items-center gap-2 px-3 py-2 rounded-xl cursor-pointer outline-none hover:bg-[var(--md-sys-color-surface-container-highest)]"
                  >
                    <Minimize2 className="w-3.5 h-3.5 text-[var(--md-sys-color-on-surface-variant)]" />
                    <span>压缩上下文 (/compact)</span>
                  </DropdownMenu.Item>
                </DropdownMenu.Content>
              </DropdownMenu.Portal>
            </DropdownMenu.Root>

            {/* 自定义命令审批预设选择器（启发式，不是 OS 沙箱） */}
            {showPermissionPreset && (
            <DropdownMenu.Root>
              <DropdownMenu.Trigger asChild>
                <button
                  type="button"
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-full text-xs text-[var(--md-sys-color-on-surface-variant)] hover:bg-[var(--md-sys-color-surface-container-high)] hover:text-[var(--md-sys-color-on-surface)] transition-colors whitespace-nowrap min-w-0"
                  title="自定义命令审批策略（启发式，不是 OS 沙箱）"
                >
                  {currentPreset.icon}
                  <span className="truncate max-w-[100px] sm:max-w-none">{currentPreset.label}</span>
                  <ChevronDown className="w-3 h-3 opacity-65 shrink-0" />
                </button>
              </DropdownMenu.Trigger>
              <DropdownMenu.Portal>
                <DropdownMenu.Content data-slot="menu-content"
                  side="top"
                  align="start"
                  sideOffset={8}
                  className="z-50 w-72 p-1.5 rounded-2xl bg-[var(--md-sys-color-surface-container-high)] border border-[var(--md-sys-color-outline-variant)] shadow-2xl space-y-0.5 text-xs"
                >
                  <div className="px-2.5 py-1 text-jj-10-5 text-[var(--md-sys-color-on-surface-variant)]">
                    自定义命令审批预设（非 DSH 默认表，不是 OS 沙箱）
                  </div>
                  <div className="mx-1.5 mb-1 rounded-xl bg-[var(--md-sys-color-surface-container)] px-2.5 py-1.5 text-jj-10-5 leading-relaxed text-[var(--md-sys-color-on-surface-variant)]">
                    只读判定基于命令字符串，不代表安全隔离；批准后命令以当前用户权限执行，且仅对本次生效。
                  </div>
                  {PERMISSION_PRESETS.map((p) => (
                    <DropdownMenu.Item
                      key={p.id}
                      onSelect={() => void setPermissionPreset(p.id)}
                      className={`px-3 py-2 rounded-xl cursor-pointer outline-none transition-colors space-y-0.5 ${
                        activePresetId === p.id
                          ? 'bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)]'
                          : 'hover:bg-[var(--md-sys-color-surface-container-highest)]'
                      }`}
                    >
                      <div className="flex items-center gap-2 font-medium">
                        {p.icon}
                        <span>{p.label}</span>
                      </div>
                      <div className="text-jj-11 opacity-75 leading-snug pl-5">{p.desc}</div>
                    </DropdownMenu.Item>
                  ))}
                </DropdownMenu.Content>
              </DropdownMenu.Portal>
            </DropdownMenu.Root>
            )}

          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => void handleToggleMic()}
              disabled={transcribing || startingRecording}
              aria-busy={startingRecording || transcribing}
              aria-label={
                startingRecording
                  ? '正在请求麦克风权限'
                  : recording
                    ? '停止录音并转文字'
                    : '开始语音输入'
              }
              className={`w-8 h-8 rounded-full flex items-center justify-center transition-colors ${
                recording
                  ? 'bg-[var(--md-sys-color-error-container)] text-[var(--md-sys-color-error)] jj-live-pulse'
                  : 'text-[var(--md-sys-color-on-surface-variant)] hover:bg-[var(--md-sys-color-surface-container-high)] hover:text-[var(--md-sys-color-on-surface)]'
              }`}
              title={
                startingRecording
                  ? '正在请求麦克风权限…'
                  : recording
                    ? '点击停止并转文字'
                    : '语音输入 (ASR)'
              }
            >
              {transcribing || startingRecording ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Mic className="w-4 h-4" />
              )}
            </button>

            {isRunning && onStop ? (
              <button
                type="button"
                onClick={onStop}
                aria-label="停止当前生成"
                className="w-9 h-9 rounded-full bg-[var(--md-sys-color-error-container)] text-[var(--md-sys-color-error)] border border-[var(--md-sys-color-error)]/35 hover:bg-[var(--md-sys-color-error-container)] flex items-center justify-center transition-colors"
                title="停止当前生成"
              >
                <Square className="w-3.5 h-3.5 fill-current" />
              </button>
            ) : (
              <button
                type="submit"
                disabled={!canSubmit}
                aria-label="发送消息"
                className="w-9 h-9 rounded-full bg-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-primary)] hover:opacity-90 disabled:opacity-35 flex items-center justify-center transition-opacity shadow-sm"
                title="发送 (Enter)"
              >
                <ArrowUp className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>
      </form>

      {renderFooterAction?.({
        submit: triggerSubmit,
        canSubmit,
        hasAttachments: attachments.length > 0,
        isRunning,
        attaching,
      })}

      {/* Picker dialog for selecting already-uploaded study materials as attachments */}
      <Dialog.Root open={existingPickerOpen} onOpenChange={setExistingPickerOpen}>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 bg-[var(--md-sys-color-scrim)]/55 z-50" />
          <Dialog.Content data-slot="dialog-content" className="fixed left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 z-50 w-[min(460px,94vw)] max-h-[80dvh] rounded-3xl bg-[var(--md-sys-color-surface)] border border-[var(--md-sys-color-outline-variant)] shadow-2xl flex flex-col overflow-hidden">
            <div className="px-5 py-3.5 border-b border-[var(--md-sys-color-outline-variant)] flex items-center justify-between gap-2 shrink-0">
              <div className="min-w-0">
                <Dialog.Title className="text-sm font-semibold truncate">
                  选择已上传的学习资料
                </Dialog.Title>
                <p className="text-jj-11 text-[var(--md-sys-color-on-surface-variant)] mt-0.5">
                  勾选本笔记本资料库中的文件直接附加到本次对话，无需重复上传
                </p>
              </div>
              <Dialog.Close asChild>
                <button
                  type="button"
                  aria-label="关闭资料选择"
                  className="p-1.5 rounded-full hover:bg-[var(--md-sys-color-surface-container-high)] shrink-0"
                  title="关闭"
                >
                  <X className="w-4 h-4" />
                </button>
              </Dialog.Close>
            </div>

            <div className="px-4 pt-3 pb-2 shrink-0">
              <div className="flex items-center gap-2 px-3 py-2 rounded-xl bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] focus-within:border-[var(--md-sys-color-primary)]">
                <Search className="w-3.5 h-3.5 text-[var(--md-sys-color-on-surface-variant)] shrink-0" />
                <input
                  type="text"
                  value={existingQuery}
                  onChange={(e) => setExistingQuery(e.target.value)}
                  placeholder="搜索资料名称或类型..."
                  className="w-full bg-transparent text-xs outline-none placeholder:text-[var(--md-sys-color-on-surface-variant)]/70"
                />
              </div>
            </div>

            <div className="flex-1 overflow-y-auto px-4 pb-3 space-y-1.5">
              {filteredSources.length === 0 ? (
                <div className="py-10 text-center text-xs text-[var(--md-sys-color-on-surface-variant)]">
                  未找到匹配的已上传资料
                </div>
              ) : (
                filteredSources.map((src) => {
                  const selected = pendingSourceIds.includes(src.id);
                  return (
                    <button
                      key={src.id}
                      type="button"
                      onClick={() => togglePendingSource(src.id)}
                      className={`w-full text-left px-3 py-2.5 rounded-2xl border flex items-center justify-between gap-2.5 transition-colors ${
                        selected
                          ? 'bg-[var(--md-sys-color-primary-container)]/50 border-[var(--md-sys-color-primary)]/60 text-[var(--md-sys-color-on-surface)]'
                          : 'bg-[var(--md-sys-color-surface-container-low)] border-[var(--md-sys-color-outline-variant)]/70 hover:bg-[var(--md-sys-color-surface-container)]'
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span className="w-8 h-8 rounded-xl bg-[var(--md-sys-color-surface-container)] flex items-center justify-center shrink-0">
                          {renderSourceKindIcon(src.kind)}
                        </span>
                        <div className="min-w-0">
                          <div className="text-jj-12-5 font-medium truncate">
                            <InlineMath text={src.title} />
                          </div>
                          <div className="text-jj-10-5 text-[var(--md-sys-color-on-surface-variant)] flex items-center gap-1.5">
                            <span className="uppercase font-mono">{src.kind}</span>
                            {src.sizeBytes ? (
                              <>
                                <span>·</span>
                      <span>{formatFileSize(src.sizeBytes, 0)}</span>
                              </>
                            ) : null}
                          </div>
                        </div>
                      </div>
                      <span
                        className={`w-5 h-5 rounded-full border flex items-center justify-center shrink-0 transition-colors ${
                          selected
                            ? 'bg-[var(--md-sys-color-primary)] border-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-primary)]'
                            : 'border-[var(--md-sys-color-outline-variant)]'
                        }`}
                      >
                        {selected && <Check className="w-3 h-3" />}
                      </span>
                    </button>
                  );
                })
              )}
            </div>

            <div className="px-4 py-3 border-t border-[var(--md-sys-color-outline-variant)] flex items-center justify-between gap-2 shrink-0 bg-[var(--md-sys-color-surface-container-lowest)]">
              <span className="text-jj-11 text-[var(--md-sys-color-on-surface-variant)]">
                已勾选 {pendingSourceIds.length} 份（单次最多附加 8 个）
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setExistingPickerOpen(false)}
                  className="px-3.5 py-1.5 rounded-full text-xs border border-[var(--md-sys-color-outline-variant)] hover:bg-[var(--md-sys-color-surface-container-high)]"
                >
                  取消
                </button>
                <button
                  type="button"
                  onClick={() => void confirmExistingSources()}
                  className="px-4 py-1.5 rounded-full text-xs font-medium bg-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-primary)] hover:opacity-90"
                >
                  确认附加
                </button>
              </div>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>

      {/* Subtle frosted pill telemetry strip directly below the composer */}
      {showTelemetry && (
        <div className="flex justify-center px-2">
          <div className="inline-flex items-center justify-center gap-x-4 gap-y-1 flex-wrap px-4 py-1 rounded-full bg-[var(--md-sys-color-surface)]/95 border border-[var(--md-sys-color-outline-variant)]/75 shadow-sm text-jj-11 font-mono text-[var(--md-sys-color-on-surface-variant)] select-none">
            <span className="inline-flex items-center gap-1">
              <Gauge className="w-3 h-3 opacity-80" />
              <span>
                {telemetry.turnCount} 轮 {telemetry.stepCount} 步 ·{' '}
                {Math.round(telemetry.tokensPerSec)} tok/s
              </span>
            </span>
            <span className="inline-flex items-center gap-1">
              <Database className="w-3 h-3 opacity-80" />
              <span>
                {formatTokens(telemetry.totalTokens)} tok · 缓存命中{' '}
                {Math.round(telemetry.cacheHitPct)}%
              </span>
            </span>
            <span className="inline-flex items-center gap-1.5" title="上下文窗口占用率">
              <svg width="14" height="14" viewBox="0 0 14 14" className="-rotate-90">
                <circle
                  cx="7"
                  cy="7"
                  r={r}
                  fill="none"
                  stroke="currentColor"
                  strokeOpacity="0.25"
                  strokeWidth="1.6"
                />
                <circle
                  cx="7"
                  cy="7"
                  r={r}
                  fill="none"
                  stroke={pct >= 75 ? STATUS_COLORS.usageWarning : 'var(--md-sys-color-primary)'}
                  strokeWidth="1.6"
                  strokeDasharray={circ}
                  strokeDashoffset={dashOffset}
                  strokeLinecap="round"
                />
              </svg>
              <span>{pct < 1 ? '<1%' : `${Math.round(pct)}%`}</span>
            </span>
          </div>
        </div>
      )}
    </div>
  );
};
