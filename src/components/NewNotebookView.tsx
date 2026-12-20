import React, { useRef, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import {
  BookMarked,
  Check,
  FileText,
  FileUp,
  FolderOpen,
  Loader2,
  MessageSquarePlus,
  Plus,
  Sparkles,
  X,
  AlertTriangle,
  RefreshCw,
} from 'lucide-react';
import { useAcademyStore } from '@/store/useAcademyStore';
import { UnifiedComposer } from '@/components/UnifiedComposer';
import { InlineMath } from '@/components/MathMarkdown';
import type { ComposerAttachment } from '@/types/models';
import { processFileToComposerAttachment } from '@/utils/attachments';
import { FileDropOverlay } from '@/components/FileDropOverlay';
import { useFileDropTarget } from '@/components/useFileDropTarget';

interface DraftSource {
  id: string;
  title: string;
  kind: 'note' | 'url' | 'pdf';
  content: string;
}
interface FailedAttachment {
  id: string;
  name: string;
  reason: string;
  file: File;
}

/**
 * Dedicated New Notebook Onboarding Page:
 * 1. Asks user whether to start from existing materials ("从已有资料开始") or an empty conversation ("从空对话开始").
 * 2. Provides a standard AI composer below for the user to state requirements/goals for this new notebook.
 */
export const NewNotebookView: React.FC = () => {
  const { createNotebookFromWizard, openNotebookHub, notebooks } = useAcademyStore(
    useShallow((s) => ({ createNotebookFromWizard: s.createNotebookFromWizard, openNotebookHub: s.openNotebookHub, notebooks: s.notebooks })),
  );

  const [startMode, setStartMode] = useState<'materials' | 'empty'>('empty');
  const [notebookName, setNotebookName] = useState('');
  const [requirement, setRequirement] = useState('');
  const [sources, setSources] = useState<DraftSource[]>([]);
  const [pickedAttachments, setPickedAttachments] = useState<ComposerAttachment[]>([]);
  const [showPasteBox, setShowPasteBox] = useState(false);

  // Inline quick source inputs when "从已有资料开始" is chosen
  const [srcTitle, setSrcTitle] = useState('');
  const [srcContent, setSrcContent] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [processingFiles, setProcessingFiles] = useState(0);
  const [failedAttachments, setFailedAttachments] = useState<FailedAttachment[]>([]);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // 用户已提供的有效输入：名称、资料（含尚未点「加入资料列表」的粘贴框内容）或学习要求。
  // 只要其中任意一项存在，就允许空着要求框创建；全部为空时禁用主按钮并说明原因。
  const hasWizardContent =
    notebookName.trim().length > 0 ||
    requirement.trim().length > 0 ||
    (startMode === 'materials' &&
      (pickedAttachments.length > 0 || sources.length > 0 || srcContent.trim().length > 0));

  const handlePickNativeFiles = () => {
    fileInputRef.current?.click();
  };

  const handleAddInlineSource = () => {
    const cleanTitle = srcTitle.trim() || `参考资料 ${sources.length + 1}`;
    const cleanContent = srcContent.trim();
    if (!cleanContent) return;
    setSources((prev) => [
      ...prev,
      {
        id: `dsrc-${Date.now().toString(36)}`,
        title: cleanTitle,
        kind: /^https?:\/\//i.test(cleanContent) ? 'url' : 'note',
        content: cleanContent,
      },
    ]);
    setSrcTitle('');
    setSrcContent('');
  };

  const addNativeFiles = async (files: File[]) => {
    if (files.length === 0) return;
    setStartMode('materials');
    setProcessingFiles((count) => count + files.length);
    const addedAttachments: ComposerAttachment[] = [];
    const failures: FailedAttachment[] = [];
    try {
      for (const file of files) {
        const failureId = `f-${file.name}-${file.size}-${file.lastModified}`;
        try {
          const att = await processFileToComposerAttachment(file, false);
          addedAttachments.push(att);
          setFailedAttachments((prev) => prev.filter((item) => item.id !== failureId));
        } catch (error) {
          failures.push({
            id: failureId,
            name: file.name,
            reason: error instanceof Error ? error.message : String(error),
            file,
          });
        }
      }
      // Batch per-drop state updates instead of re-rendering once per file.
      if (addedAttachments.length > 0) {
        setPickedAttachments((prev) => [...prev, ...addedAttachments]);
      }
      if (failures.length > 0) {
        setFailedAttachments((prev) => [
          ...prev.filter((item) => !failures.some((failure) => failure.id === item.id)),
          ...failures,
        ]);
      }
    } finally {
      setProcessingFiles((count) => Math.max(0, count - files.length));
    }
  };

  const handleFilePick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (files && files.length > 0) await addNativeFiles(Array.from(files));
    e.target.value = '';
  };

  const { dragActive, dropProps } = useFileDropTarget({
    disabled: submitting || processingFiles > 0,
    onFiles: addNativeFiles,
  });

  const handleSubmit = async (attachments: ComposerAttachment[] = []) => {
    if (submitting || processingFiles > 0) return;
    const allAttachments =
      startMode === 'materials' ? [...pickedAttachments, ...attachments] : attachments;
    if (!hasWizardContent && allAttachments.length === 0) return;
    const finalSources = [...sources];
    if (startMode === 'materials' && srcContent.trim()) {
      finalSources.push({
        id: `dsrc-${Date.now().toString(36)}`,
        title: srcTitle.trim() || '学习资料',
        kind: /^https?:\/\//i.test(srcContent.trim()) ? 'url' : 'note',
        content: srcContent.trim(),
      });
    }

    const reqText = requirement.trim();
    const firstAttachmentName = allAttachments[0]?.name.replace(/\.[^.]+$/, '');
    const inferredTitle =
      notebookName.trim() ||
      (reqText
        ? reqText.slice(0, 16)
        : finalSources[0]?.title.replace(/\.[^.]+$/, '') ||
          firstAttachmentName ||
          '新学习笔记本');

    setSubmitting(true);
    try {
      await createNotebookFromWizard({
        title: inferredTitle,
        startMode,
        sources: startMode === 'materials' ? finalSources : [],
        filePaths: [],
        attachments: allAttachments,
        requirement: reqText,
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="w-full h-full flex flex-col overflow-hidden bg-[var(--md-sys-color-surface)] relative"
      data-testid="new-notebook-view"
      {...dropProps}
    >
      <div className="flex-1 overflow-y-auto px-4 py-6 md:px-8 md:py-10">
        <div className="max-w-2xl mx-auto space-y-6">
          {/* Header */}
          <div className="flex items-start justify-between gap-3">
            <div className="space-y-2">
              <div className="w-11 h-12 rounded-xl bg-gradient-to-br from-jj-violet to-jj-plum-deep border border-white/15 shadow-md flex items-center justify-center relative overflow-hidden">
                <div className="absolute left-0 inset-y-0 w-1.5 bg-[var(--md-sys-color-scrim)]/25" />
                <BookMarked className="w-5 h-5 text-[var(--md-sys-color-inverse-on-surface)]/95" />
              </div>
              <h1 className="text-2xl md:text-3xl font-semibold tracking-tight">新建笔记本</h1>
              <p className="text-xs md:text-jj-13-5 text-[var(--md-sys-color-on-surface-variant)]">
                选择起点方式并填写名称、资料或学习目标；也可以直接创建，稍后再告诉「系统学习管家」你的学习方向
              </p>
            </div>
            {notebooks.length > 0 && (
              <button
                type="button"
                onClick={openNotebookHub}
                className="p-2 rounded-full text-[var(--md-sys-color-on-surface-variant)] hover:bg-[var(--md-sys-color-surface-container-high)]"
                title="返回"
                aria-label="返回"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          {/* Optional Notebook Title */}
          <input
            type="text"
            value={notebookName}
            onChange={(e) => setNotebookName(e.target.value)}
            placeholder="笔记本名称（可选，留空将按你的要求自动命名）"
            className="w-full px-4 py-2.5 rounded-2xl text-sm bg-[var(--md-sys-color-surface-container-low)] border border-[var(--md-sys-color-outline-variant)] focus:border-[var(--md-sys-color-primary)] outline-none transition-colors"
          />

          {/* Step 1: Choose starting mode */}
          <div className="space-y-2.5">
            <div className="text-xs font-medium text-[var(--md-sys-color-on-surface-variant)]">
              你想如何开始这个新笔记本？
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => setStartMode('materials')}
                className={`relative text-left p-4 rounded-2xl border transition space-y-2 ${
                  startMode === 'materials'
                    ? 'bg-[var(--md-sys-color-primary-container)]/35 border-[var(--md-sys-color-primary)] shadow-md'
                    : 'bg-[var(--md-sys-color-surface-container-low)] border-[var(--md-sys-color-outline-variant)] hover:bg-[var(--md-sys-color-surface-container)]'
                }`}
              >
                <div className="flex items-center justify-between">
                  <div className="w-9 h-9 rounded-xl bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)] flex items-center justify-center">
                    <FileUp className="w-4 h-4" />
                  </div>
                  {startMode === 'materials' && (
                    <span className="w-5 h-5 rounded-full bg-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-primary)] flex items-center justify-center">
                      <Check className="w-3 h-3" />
                    </span>
                  )}
                </div>
                <div className="text-jj-14-5 font-semibold">从已有资料开始</div>
                <p className="text-xs text-[var(--md-sys-color-on-surface-variant)] leading-relaxed">
          添加学习资料
                </p>
              </button>

              <button
                type="button"
                onClick={() => setStartMode('empty')}
                className={`relative text-left p-4 rounded-2xl border transition space-y-2 ${
                  startMode === 'empty'
                    ? 'bg-[var(--md-sys-color-primary-container)]/35 border-[var(--md-sys-color-primary)] shadow-md'
                    : 'bg-[var(--md-sys-color-surface-container-low)] border-[var(--md-sys-color-outline-variant)] hover:bg-[var(--md-sys-color-surface-container)]'
                }`}
              >
                <div className="flex items-center justify-between">
                  <div className="w-9 h-9 rounded-xl bg-[var(--md-sys-color-surface-container-high)] text-[var(--md-sys-color-primary)] flex items-center justify-center">
                    <MessageSquarePlus className="w-4 h-4" />
                  </div>
                  {startMode === 'empty' && (
                    <span className="w-5 h-5 rounded-full bg-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-primary)] flex items-center justify-center">
                      <Check className="w-3 h-3" />
                    </span>
                  )}
                </div>
                <div className="text-jj-14-5 font-semibold">从空对话开始</div>
                <p className="text-xs text-[var(--md-sys-color-on-surface-variant)] leading-relaxed">
                  无需准备资料，直接与学习管家沟通想学的方向与目标，管家会为你规划进度并按需开启讲解会话。
                </p>
              </button>
            </div>
          </div>

          {/* Materials Picker Area (Native multi-file first + optional paste) */}
          {startMode === 'materials' && (
            <div className="p-4 rounded-2xl bg-[var(--md-sys-color-surface-container-low)] border border-[var(--md-sys-color-outline-variant)] space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium">添加本地学习资料文件</span>
                <button
                  type="button"
                  onClick={() => setShowPasteBox((v) => !v)}
                  className="text-jj-11 text-[var(--md-sys-color-primary)] hover:underline"
                >
                  {showPasteBox ? '收起文本粘贴' : '或粘贴文本/网址'}
                </button>
              </div>

              <button
                type="button"
                onClick={() => void handlePickNativeFiles()}
                className="w-full py-6 px-4 rounded-2xl border-2 border-dashed border-[var(--md-sys-color-outline-variant)] hover:border-[var(--md-sys-color-primary)] bg-[var(--md-sys-color-surface-container)]/40 flex flex-col items-center gap-1.5 text-xs text-[var(--md-sys-color-on-surface-variant)] hover:text-[var(--md-sys-color-on-surface)] transition-colors"
              >
                <FolderOpen className="w-6 h-6 text-[var(--md-sys-color-primary)]" />
                <span className="text-jj-13 font-medium text-[var(--md-sys-color-on-surface)]">
                  选择本地文件（PDF / Word / PPT / Markdown / 代码 / 图片）
                </span>
                <span>支持多选，自动复制到笔记本 Vault 并供 AI 读取分析</span>
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept=".pdf,.md,.txt,.markdown,.json,.csv,.docx,.pptx,.py,.ts,.js,.png,.jpg,.jpeg,.webp"
                multiple
                onChange={(e) => void handleFilePick(e)}
                className="hidden"
              />

              {showPasteBox && (
                <div className="space-y-2 pt-1">
                  <input
                    type="text"
                    value={srcTitle}
                    onChange={(e) => setSrcTitle(e.target.value)}
                    placeholder="资料名称（如：概率论第一章讲义）"
                    className="w-full px-3 py-2 rounded-xl text-xs bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] outline-none focus:border-[var(--md-sys-color-primary)]"
                  />
                  <textarea
                    rows={3}
                    value={srcContent}
                    onChange={(e) => setSrcContent(e.target.value)}
                    placeholder="粘贴教材摘录、论文段落或网页链接..."
                    className="w-full px-3 py-2 rounded-xl text-xs bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] outline-none focus:border-[var(--md-sys-color-primary)] resize-none"
                  />
                  <div className="flex justify-end">
                    <button
                      type="button"
                      disabled={!srcContent.trim()}
                      onClick={handleAddInlineSource}
                      className="inline-flex items-center gap-1 px-3 py-1 rounded-full text-xs font-medium bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)] disabled:opacity-40"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>加入资料列表</span>
                    </button>
                  </div>
                </div>
              )}

              {(pickedAttachments.length > 0 || sources.length > 0 || failedAttachments.length > 0) && (
                <div className="space-y-1.5 pt-2 border-t border-[var(--md-sys-color-outline-variant)]">
                  {pickedAttachments.map((att) => (
                    <div
                      key={att.id}
                      className="flex items-center justify-between gap-2 px-3 py-1.5 rounded-xl bg-[var(--md-sys-color-surface-container)] text-xs"
                    >
                      <span className="flex items-center gap-2 min-w-0">
                        <FileUp className="w-3.5 h-3.5 text-[var(--md-sys-color-primary)] shrink-0" />
                        <span className="truncate font-medium" title={att.name}>
                          {att.name}
                        </span>
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          setPickedAttachments((prev) => prev.filter((x) => x.id !== att.id))
                        }
                        className="p-1 rounded-full hover:text-[var(--md-sys-color-error)]"
                        aria-label={`移除 ${att.name}`}
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </div>
                  ))}
                  {sources.map((s) => (
                    <div
                      key={s.id}
                      className="flex items-center justify-between gap-2 px-3 py-1.5 rounded-xl bg-[var(--md-sys-color-surface-container)] text-xs"
                    >
                      <span className="flex items-center gap-2 min-w-0">
                        <FileText className="w-3.5 h-3.5 text-[var(--md-sys-color-primary)] shrink-0" />
                        <span className="truncate"><InlineMath text={s.title} /></span>
                      </span>
                      <button
                        type="button"
                        onClick={() => setSources((prev) => prev.filter((x) => x.id !== s.id))}
                        className="p-1 rounded-full hover:text-[var(--md-sys-color-error)]"
                        aria-label={`移除 ${s.title}`}
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </div>
                  ))}
                  {failedAttachments.map((failure) => (
                    <div
                      key={failure.id}
                      role="alert"
                      data-testid="attachment-failed"
                      className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-[var(--md-sys-color-error-container)] text-[var(--md-sys-color-on-error-container)] text-xs"
                    >
                      <span className="flex items-center gap-2 min-w-0">
                        <AlertTriangle className="w-4 h-4 text-[var(--md-sys-color-error)] shrink-0" />
                        <span className="min-w-0">
                          <span className="block truncate font-medium" title={failure.name}>{failure.name}</span>
                          <span className="block text-jj-11 opacity-85">未能读取：{failure.reason}</span>
                        </span>
                      </span>
                      <span className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            setFailedAttachments((prev) => prev.filter((item) => item.id !== failure.id));
                            void addNativeFiles([failure.file]);
                          }}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-full hover:bg-[var(--md-sys-color-surface-container-lowest)]/20"
                          aria-label={`重试读取 ${failure.name}`}
                        >
                          <RefreshCw className="w-3 h-3" />重试
                        </button>
                        <button
                          type="button"
                          onClick={() => setFailedAttachments((prev) => prev.filter((item) => item.id !== failure.id))}
                          className="p-1 rounded-full hover:bg-[var(--md-sys-color-surface-container-lowest)]/20"
                          aria-label={`移除失败文件 ${failure.name}`}
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Bottom Standard AI Composer for New Notebook Requirements */}
      <div className="px-4 md:px-8 pb-4 pt-2 border-t border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface)] shrink-0">
        <div className="max-w-2xl mx-auto">
          <UnifiedComposer
            value={requirement}
            onChange={setRequirement}
            onSubmit={handleSubmit}
            isRunning={submitting || processingFiles > 0}
            showTelemetry={false}
            showPermissionPreset={false}
            allowEmptySubmit={hasWizardContent}
            placeholder={
              startMode === 'materials'
                ? '告诉学习管家你希望基于这些资料怎么规划学习（例：先帮我梳理核心框架，安排进度和抽查计划）...'
                : '告诉学习管家你对这个新笔记本的要求（例：从零学深度学习，希望规划路线并先开一节直觉入门）...'
            }
            renderFooterAction={({ submit, canSubmit, isRunning }) => (
              <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                <p
                  id="new-notebook-submit-hint"
                  className="text-jj-11-5 leading-relaxed text-[var(--md-sys-color-on-surface-variant)]"
                >
                  {hasWizardContent
                    ? '可直接创建笔记本；也可以先在上方补充学习要求。'
                    : '填写笔记本名称、添加学习资料，或输入学习要求后即可创建。'}
                </p>
                <button
                  type="button"
                  data-testid="new-notebook-create"
                  disabled={!canSubmit || submitting || processingFiles > 0}
                  aria-describedby="new-notebook-submit-hint"
                  onClick={submit}
                  className="inline-flex items-center gap-1.5 px-5 py-2 rounded-full text-xs md:text-jj-13 font-medium bg-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-primary)] hover:opacity-90 disabled:opacity-40 disabled:cursor-not-allowed transition-opacity shadow-sm shrink-0"
                >
                  {isRunning ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Sparkles className="w-4 h-4" />
                  )}
                  <span>
                    {processingFiles > 0
                      ? '正在处理资料...'
                      : isRunning
                        ? '正在创建...'
                        : '创建笔记本'}
                  </span>
                </button>
              </div>
            )}
          />
        </div>
      </div>
      {dragActive && (
        <FileDropOverlay
          title="松手导入新笔记本资料"
          hint="松开鼠标即可把文件加入附件与资料列表，创建后自动保存到新笔记本"
        />
      )}
    </div>
  );
};
