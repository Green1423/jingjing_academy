import { useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { BookOpen, Check, Copy, Search, X } from 'lucide-react';
import { useCopyFeedback } from '@/hooks/useCopyFeedback';
import { findManualGuides, manualStages, stageManualPages, type ManualStage } from '@/utils/stageManual';

interface Props {
  initialStage: ManualStage;
  onClose: () => void;
  restoreFocus: () => void;
}

export default function StageManual({ initialStage, onClose, restoreFocus }: Props) {
  const [stage, setStage] = useState(initialStage);
  const [query, setQuery] = useState('');
  const [copyError, setCopyError] = useState('');
  const { copiedId, handleCopy } = useCopyFeedback(stage);
  const results = findManualGuides(stage, query);
  const searching = Boolean(query.trim());
  const changePage = (id: ManualStage) => {
    setStage(id);
    setQuery('');
    setCopyError('');
  };

  return (
    <Dialog.Root open onOpenChange={open => { if (!open) onClose(); }}>
      <Dialog.Portal>
        <Dialog.Overlay className="jj-overlay fixed inset-0 z-[100] bg-[var(--md-sys-color-scrim)]/55" />
        <Dialog.Content data-slot="dialog-content" data-testid="stage-manual"
          onCloseAutoFocus={event => { event.preventDefault(); restoreFocus(); }}
          className="jj-modal-pop fixed inset-0 z-[101] m-auto flex h-[min(42rem,92dvh)] w-[min(52rem,94vw)] flex-col overflow-hidden rounded-3xl border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface)] text-[var(--md-sys-color-on-surface)] shadow-2xl">
          <header className="flex shrink-0 items-center gap-2 px-3 py-1 sm:px-5">
            <BookOpen aria-hidden className="size-5 text-[var(--md-sys-color-primary)]" />
            <Dialog.Title className="text-base font-semibold">舞台手册</Dialog.Title>
            <Dialog.Description className="sr-only">选择舞台阅读操作说明，或输入关键词搜索全部手册。</Dialog.Description>
            <Dialog.Close asChild>
              <button type="button" aria-label="关闭舞台手册" className="ml-auto grid size-12 place-items-center rounded-full hover:bg-[var(--md-sys-color-surface-container-high)]">
                <X aria-hidden className="size-5" />
              </button>
            </Dialog.Close>
          </header>

          <div className="flex shrink-0 items-center gap-2 border-b border-[var(--md-sys-color-outline-variant)] px-3 pb-2 sm:px-5">
            <select aria-label="选择舞台手册" value={stage} onChange={e => changePage(e.target.value as ManualStage)}
              className="min-h-11 w-[40%] min-w-0 truncate rounded-xl bg-[var(--md-sys-color-surface-container-high)] px-2 text-sm sm:hidden">
              {manualStages.map(id => <option key={id} value={id}>{stageManualPages[id].title}</option>)}
            </select>
            <div className="flex min-w-0 flex-1 items-center gap-2 rounded-full bg-[var(--md-sys-color-surface-container)] pl-3">
              <Search className="size-4 shrink-0 text-[var(--md-sys-color-on-surface-variant)]" aria-hidden />
              <input type="search" aria-label="搜索全部舞台手册" value={query}
                onChange={event => setQuery(event.target.value)} placeholder="搜索全部手册"
                className="h-11 min-w-0 flex-1 rounded-full bg-transparent pr-2 text-sm" />
            </div>
          </div>

          <div className="flex min-h-0 flex-1">
            <nav aria-label="手册目录" className="hidden w-44 shrink-0 overflow-y-auto overscroll-contain border-r border-[var(--md-sys-color-outline-variant)] p-2 sm:block">
              {manualStages.map(id => (
                <button type="button" key={id} data-testid={'manual-page-' + id}
                  aria-current={!searching && id === stage ? 'page' : undefined}
                  onClick={() => changePage(id)}
                  className="min-h-12 w-full rounded-xl px-3 text-left text-sm hover:bg-[var(--md-sys-color-surface-container-high)] aria-[current=page]:bg-[var(--md-sys-color-secondary-container)] aria-[current=page]:font-semibold aria-[current=page]:text-[var(--md-sys-color-on-secondary-container)]">
                  {stageManualPages[id].title}
                </button>
              ))}
            </nav>
            <article key={stage + ':' + query} data-testid="manual-article" tabIndex={0}
              className="min-w-0 flex-1 space-y-4 overflow-y-auto overscroll-contain touch-pan-y p-4 wrap-anywhere sm:px-6">
              <h2 aria-live="polite" className="text-lg font-semibold text-[var(--md-sys-color-primary)]">
                {searching ? '找到 ' + results.length + ' 条说明' : stageManualPages[stage].title}
              </h2>
              {!results.length && (
                <div className="space-y-2 text-sm">
                  <p>试试「向量」「翻页」或「插图」。</p>
                  <button type="button" onClick={() => setQuery('')} className="min-h-11 rounded-full bg-[var(--md-sys-color-secondary-container)] px-4 text-[var(--md-sys-color-on-secondary-container)]">
                    返回{stageManualPages[stage].title}
                  </button>
                </div>
              )}
              {results.map(guide => (
                <section key={guide.stage + guide.title} className="space-y-1.5">
                  <h3 className="text-sm font-semibold">
                    {searching && <span className="text-[var(--md-sys-color-primary)]">{stageManualPages[guide.stage].title} · </span>}
                    {guide.title}
                  </h3>
                  <p className="select-text text-sm leading-relaxed text-[var(--md-sys-color-on-surface-variant)]">{guide.body}</p>
                  {guide.examples?.map(example => (
                    <div key={example} className="flex items-center gap-1 rounded-xl bg-[var(--md-sys-color-surface-container)] pl-3">
                      <code className="min-w-0 flex-1 select-text text-sm">{example}</code>
                      <button type="button" aria-label={'复制示例 ' + example} title="复制示例"
                        onClick={async () => {
                          setCopyError('');
                          if (await handleCopy(example, example) === false) setCopyError(example);
                        }}
                        className="grid size-12 shrink-0 place-items-center rounded-full text-[var(--md-sys-color-primary)] hover:bg-[var(--md-sys-color-surface-container-high)]">
                        {copiedId === example ? <Check aria-hidden className="size-4" /> : <Copy aria-hidden className="size-4" />}
                      </button>
                      {copyError === example && <span role="alert" className="pr-2 text-xs">请手动复制</span>}
                    </div>
                  ))}
                </section>
              ))}
              <span role="status" className="sr-only">{copiedId && '已复制 ' + copiedId}</span>
            </article>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
