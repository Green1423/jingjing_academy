import { MathText } from '@/components/DeferredInlineMath';
import { useRef, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { BookMarked, Check, FileText, FileUp, Loader2, MessageSquarePlus, Plus, X } from 'lucide-react';
import { useAcademyStore } from '@/store/useAcademyStore';
import { attachmentError } from '@/utils/attachmentPolicy';
import { AttachmentList, useAttachmentDraft } from './AttachmentDraft';
import { ComposerWithDraft } from './UnifiedComposer';
import { FileDropOverlay } from './FileDropOverlay';
import { useFileDropTarget } from './useFileDropTarget';

interface DraftSource {
  title: string;
  kind: 'note' | 'url';
  content: string;
}

const field = 'block w-full rounded-2xl border border-[var(--md-sys-color-outline)] bg-[var(--md-sys-color-surface-container-low)] px-3 py-2.5 text-sm font-normal text-[var(--md-sys-color-on-surface)] placeholder:text-[var(--md-sys-color-on-surface-variant)] focus:border-[var(--md-sys-color-primary)]';
const modeButton = 'jj-state-layer flex min-h-12 min-w-0 items-center justify-center gap-1.5 rounded-2xl border border-[var(--md-sys-color-outline-variant)] px-2 py-2 text-xs font-medium sm:text-sm aria-pressed:border-[var(--md-sys-color-primary)] aria-pressed:bg-[var(--md-sys-color-primary-container)] aria-pressed:text-[var(--md-sys-color-on-primary-container)]';
const quietButton = 'jj-btn-lg inline-flex items-center justify-center gap-1.5 rounded-full px-2 text-xs font-medium text-[var(--md-sys-color-primary)] hover:bg-[var(--md-sys-color-surface-container-high)] disabled:opacity-40';

export function NewNotebookView() {
  const { createNotebookFromWizard, openNotebookHub, canReturn } = useAcademyStore(
    useShallow(s => ({
      createNotebookFromWizard: s.createNotebookFromWizard,
      openNotebookHub: s.openNotebookHub,
      canReturn: s.notebooks.length > 0,
    })),
  );
  const [startMode, setStartMode] = useState<'materials' | 'empty'>('empty');
  const [notebookName, setNotebookName] = useState('');
  const [requirement, setRequirement] = useState('');
  const [sources, setSources] = useState<DraftSource[]>([]);
  const [showPasteBox, setShowPasteBox] = useState(false);
  const [srcTitle, setSrcTitle] = useState('');
  const [srcContent, setSrcContent] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [composerKey, setComposerKey] = useState(0);
  const submitLock = useRef(false);
  const draft = useAttachmentDraft(() => {
    setStartMode('materials');
    setError('');
  });
  const { dragActive, dropProps } = useFileDropTarget({
    disabled: submitting,
    onFiles: draft.ingestFiles,
  });

  const materials = startMode === 'materials';
  const content = srcContent.trim();
  const pending: DraftSource | null = content ? {
    title: srcTitle.trim() || `参考资料 ${sources.length + 1}`,
    kind: /^https?:\/\//i.test(content) ? 'url' : 'note',
    content,
  } : null;
  const hasMaterials = draft.attachments.length > 0 || sources.length > 0 || !!pending;
  const canCreate = !draft.processing && !draft.failed && (!materials || hasMaterials);
  const empty = !materials && !requirement.trim();
  const dirty = !!(notebookName || requirement || materials || error);

  function clearMaterials() {
    setStartMode('empty');
    draft.clear();
    setSources([]);
    setShowPasteBox(false);
    setSrcTitle('');
    setSrcContent('');
    setError('');
  }

  function addSource() {
    if (!pending) return;
    setSources(items => [...items, pending]);
    setSrcTitle('');
    setSrcContent('');
  }

  async function handleSubmit() {
    if (submitLock.current || !canCreate) return;
    submitLock.current = true;
    setSubmitting(true);
    setError('');
    const finalSources = pending ? [...sources, pending] : sources;
    const goal = requirement.trim();
    const title = notebookName.trim() || Array.from(goal).slice(0, 16).join('') ||
      draft.attachments[0]?.name.replace(/\.[^.]+$/, '') || finalSources[0]?.title || '新学习笔记本';
    try {
      await createNotebookFromWizard({
        title, startMode, sources: finalSources, requirement: goal,
        attachments: draft.files.map(({ attachment, file }) => ({ ...attachment!, originalFile: file })),
      });
    } catch (cause) {
      setError(`创建失败，已保留填写内容。\n${attachmentError(cause)}`);
    } finally {
      submitLock.current = false;
      setSubmitting(false);
    }
  }

  return (
    <div className="relative h-full w-full min-w-0 bg-[var(--md-sys-color-surface)]"
      data-testid="new-notebook-view" {...dropProps}
      onChangeCapture={() => { if (error) setError(''); }}
      onPaste={event => {
        if (!event.clipboardData.files.length) return;
        event.preventDefault();
        if (!submitting) draft.ingestFiles(event.clipboardData.files);
      }}
    >
      <div className="jj-new-nb-scroll h-full overflow-y-auto px-4 py-5 md:px-8 md:py-10">
        <div className="jj-new-nb-layout mx-auto grid max-w-2xl items-start gap-4 md:gap-5">
          <div className="jj-new-nb-column min-w-0 space-y-4">
            <div className="flex items-center gap-2">
              <div className="jj-new-nb-icon grid size-10 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-jj-violet to-jj-plum-deep text-[var(--md-sys-color-on-dark)]">
                <BookMarked className="size-5" />
              </div>
              <h1 className="jj-new-nb-title flex-1 text-xl font-semibold tracking-tight md:text-2xl">新建笔记本</h1>
              {dirty && (
                <button type="button" disabled={submitting} className={quietButton} onClick={() => {
                  clearMaterials();
                  setNotebookName('');
                  setRequirement('');
                  setComposerKey(key => key + 1);
                }}>清空</button>
              )}
              {canReturn && (
                <button type="button" disabled={submitting} className={quietButton} onClick={openNotebookHub} aria-label="返回">
                  <X className="size-5" />
                </button>
              )}
            </div>
            <label className="grid gap-1.5 text-xs font-medium text-[var(--md-sys-color-on-surface-variant)]">
              <span>笔记本名称（可选）</span>
              <input type="text" value={notebookName} disabled={submitting}
                onChange={e => setNotebookName(e.target.value)}
                placeholder={empty ? '新学习笔记本' : '留空时按学习目标或资料命名'} className={field} />
            </label>
            <div role="group" aria-label="新建笔记本的起始方式" className="jj-start-options grid grid-cols-2 gap-2">
              <button type="button" className={modeButton} disabled={submitting}
                aria-pressed={startMode === 'empty'} onClick={clearMaterials}>
                {!materials ? <Check className="size-4 shrink-0" /> : <MessageSquarePlus className="size-4 shrink-0" />}
                <span>从空对话开始</span>
              </button>
              <button type="button" className={modeButton} disabled={submitting}
                aria-pressed={startMode === 'materials'} onClick={() => setStartMode('materials')}>
                {materials ? <Check className="size-4 shrink-0" /> : <FileUp className="size-4 shrink-0" />}
                <span>从已有资料开始</span>
              </button>
            </div>
            {materials && (
              <section aria-label="原始资料" className="space-y-2 rounded-2xl border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-low)] p-3">
                <div className="flex flex-wrap items-center justify-between gap-1">
                  <button type="button" disabled={submitting} onClick={() => draft.fileInputRef.current?.click()}
                    className="jj-btn-lg inline-flex items-center gap-2 rounded-full bg-[var(--md-sys-color-secondary-container)] px-4 text-sm font-medium text-[var(--md-sys-color-on-secondary-container)]">
                    <FileUp className="size-4" />选择文件
                  </button>
                  <button type="button" className={quietButton} disabled={submitting}
                    aria-expanded={showPasteBox} onClick={() => {
                      if (showPasteBox) addSource();
                      setShowPasteBox(!showPasteBox);
                    }}>
                    <FileText className="size-4" />{showPasteBox ? '收起' : '粘贴文本或网址'}
                  </button>
                </div>
                <p className="text-xs leading-relaxed text-[var(--md-sys-color-on-surface-variant)]">
                  可多选、拖入或粘贴文件。无法解析的文件会保留原件。
                </p>
              </section>
            )}
          </div>

          <div className="jj-new-nb-column min-w-0 space-y-4">
            {materials && (
              <div className="space-y-2 empty:hidden">
                <AttachmentList draft={draft} saving={submitting} />
                {sources.map((source, index) => (
                  <div key={index} className="flex items-center gap-2 rounded-xl bg-[var(--md-sys-color-surface-container-high)] px-2 text-xs">
                    <FileText className="size-4 shrink-0" />
                    <span className="flex-1 truncate" title={source.content}><MathText text={source.title} /></span>
                    <button type="button" disabled={submitting} className={quietButton}
                      aria-label={`移除 ${source.title}`} onClick={() => setSources(items => items.filter(item => item !== source))}>
                      <X className="size-4" />
                    </button>
                  </div>
                ))}
                {showPasteBox && (
                  <div className="space-y-2">
                    <input value={srcTitle} disabled={submitting} className={field} aria-label="资料名称"
                      placeholder="资料名称（可选）" onChange={e => setSrcTitle(e.target.value)} />
                    <textarea rows={3} value={srcContent} disabled={submitting} aria-label="资料正文或网址"
                      className={field} placeholder="粘贴文字或网址，创建时自动保存" onChange={e => setSrcContent(e.target.value)} />
                    <button type="button" disabled={submitting || !pending} className={quietButton} onClick={addSource}>
                      <Plus className="size-4" />再添加一份
                    </button>
                  </div>
                )}
              </div>
            )}
            <div className="space-y-2">
              <p id="new-notebook-submit-hint" className="text-xs leading-relaxed text-[var(--md-sys-color-on-surface-variant)]">
                {draft.failed ? '请重试或移除处理失败的附件。'
                  : materials && !hasMaterials && !draft.processing ? '请先添加文件、文本或网址。'
                  : empty ? '填写目标可让学习管家规划课程，也可以留空。'
                  : '创建后，学习管家会根据已填内容规划课程。'}
              </p>
              {error && <p role="alert" className="whitespace-pre-wrap break-all text-xs text-[var(--md-sys-color-error)]">{error}</p>}
              <ComposerWithDraft key={composerKey} draft={draft} value={requirement} onChange={setRequirement}
                onSubmit={handleSubmit} isRunning={submitting}
                showTelemetry={false} showPermissionPreset={false} compact
                placeholder="学习目标（可选），例如两周掌握概率论基础"
                creation={{ canCreate, renderSubmitAction: canSubmit => (
                  <button type="submit" data-testid="new-notebook-create" disabled={!canSubmit}
                    aria-describedby="new-notebook-submit-hint" aria-busy={submitting || draft.processing}
                    className="jj-state-layer inline-flex items-center gap-1.5 rounded-full bg-[var(--md-sys-color-primary)] px-4 text-sm font-medium text-[var(--md-sys-color-on-primary)] disabled:opacity-40">
                    {(submitting || draft.processing) && <Loader2 className="size-4 animate-spin" />}
                    {submitting ? '正在创建…' : draft.processing ? '处理资料中…' : error ? '重试创建' : empty ? '创建空笔记本' : '创建笔记本'}
                  </button>
                ) }}
              />
            </div>
          </div>
        </div>
      </div>
      {dragActive && <FileDropOverlay title="松手添加资料" hint="创建后保存到新笔记本" />}
    </div>
  );
}
