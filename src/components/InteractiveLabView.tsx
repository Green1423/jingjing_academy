import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import * as Dropdown from '@radix-ui/react-dropdown-menu';
import {
  ChevronDown, CodeXml, Copy, Download, Ellipsis, FlaskConical, ListChecks,
  LoaderCircle, Play, RotateCw, Square, Terminal, Trash2, type LucideIcon,
} from 'lucide-react';
import { exportArtifactWithDialog, labDelete, labList, labRead } from '@/api/kernel';
import { useCompactViewport } from '@/hooks/useViewportProfile';
import type { LabSelection } from '@/store/interactiveLab';
import { useAcademyStore } from '@/store/useAcademyStore';
import { copyTextToClipboard } from '@/utils/clipboard';
import { confirmAction } from '@/utils/confirmAction';
import { OPEN_DIALOG_SELECTOR } from '@/utils/stageShortcuts';
import { attachLabBridge, disposePreview, failedLabTest, labDocument, readLabTheme, runLabTests } from '@/utils/interactiveLab/bridge';
import { buildLabHtmlDocument } from '@/utils/interactiveLab/template';
import type { Lab, LabLog, LabManifest, LabResult } from '@/utils/interactiveLab/types';
import { LoadingStatus } from './LoadingStatus';
import './interactiveLab.css';

type Action = { name: string; icon: LucideIcon; run: () => void; disabled?: boolean; active?: boolean; warning?: boolean };

function ActionButton({ item, iconOnly }: { item: Action; iconOnly?: boolean }) {
  return <button type="button" title={item.name} aria-label={item.name} onClick={item.run}
    disabled={item.disabled} data-active={item.active} data-warning={item.warning} className="lab-action">
    <item.icon aria-hidden className="size-[18px]" />
    {!iconOnly && <span>{item.name}</span>}
  </button>;
}

function reportLines(result: LabResult) {
  return [
    (result.ok ? '自检通过' : '自检未通过') + ' · 断言通过 ' + result.passed + ' 项，失败 ' + result.failed + ' 项 · ' + result.durationMs + ' ms',
    ...result.runtimeErrors, ...result.layoutIssues,
    ...[...result.assertions, ...result.canvasChecks].map(check => (check.ok ? '✓ ' : '✕ ') + check.message),
    ...result.consoleLogs.map(line => '[' + line.level + '] ' + line.message),
  ];
}

function Experiment({ lab, notebookId, stopped, setStopped }: {
  lab: Lab; notebookId: string; stopped: boolean; setStopped: (value: boolean) => void;
}) {
  const compact = useCompactViewport();
  const toast = useAcademyStore(s => s.showToast);
  const frame = useRef<HTMLIFrameElement>(null);
  const [{html, nonce}, setDocument] = useState(() => labDocument(lab, 'preview'));
  const [drawer, setDrawer] = useState<'logs' | 'source' | null>(null);
  const [file, setFile] = useState<'script' | 'style' | 'tests'>('script');
  const [logs, setLogs] = useState<LabLog[]>([]);
  const [size, setSize] = useState<{width:number; height:number}>();
  const [busy, setBusy] = useState(false);
  const activeTest = useRef<AbortController | null>(null);
  const previewAction = useRef(0);
  const {title, labId, updatedAt} = lab.manifest;
  const report = useAcademyStore(s => s.labReport);
  const result = report?.labId === labId && report.updatedAt === updatedAt ? report.result : null;
  const hasError = logs.some(line => line.level === 'error') || result?.ok === false;
  const log = useCallback((line: LabLog) => setLogs(prev => [...prev.slice(-199), line]), []);
  useLayoutEffect(() => () => {
    previewAction.current++;
    activeTest.current?.abort();
  }, []);
  useLayoutEffect(() => {
    if (frame.current) return attachLabBridge(frame.current, nonce, {log, metrics:setSize});
  }, [nonce, stopped, log]);
  const dispose = useCallback(async (onCurrent: () => void) => {
    const action = ++previewAction.current;
    const selection = useAcademyStore.getState().labSelection;
    activeTest.current?.abort();
    if (frame.current) await disposePreview(frame.current, nonce);
    // Another selection or button can win while the iframe is cleaning up.
    const state = useAcademyStore.getState();
    if (action === previewAction.current && selection?.notebookId === notebookId &&
      selection.labId === labId && state.labSelection === selection &&
      state.viewMode === 'lab' && state.doc.id === notebookId) onCurrent();
  }, [notebookId, labId, nonce]);
  useLayoutEffect(() => useAcademyStore.getState().registerLabExit(dispose), [dispose]);
  function restart() {
    return dispose(() => {
      setDocument(labDocument(lab, 'preview'));
      setLogs([]);
      setSize(undefined);
      setStopped(false);
    });
  }
  function stop() {
    return dispose(() => setStopped(true));
  }
  async function test() {
    if (activeTest.current) return;
    const controller = new AbortController();
    activeTest.current = controller;
    setBusy(true);
    setDrawer('logs');
    const result = await runLabTests(lab, controller.signal).catch(e => failedLabTest(String(e)));
    if (!controller.signal.aborted) useAcademyStore.setState({labReport:{labId,updatedAt,result}});
    activeTest.current = null;
    setBusy(false);
  }
  async function save() {
    try {
      const html = buildLabHtmlDocument(lab, {theme:readLabTheme(), includeBridge:false});
      const name = title.replace(/[\\/:*?"<>|\u0000-\u001f]/g,'_').slice(0,80).trim();
      const path = await exportArtifactWithDialog('html', name || '交互实验', html);
      if (path) toast('已导出 ' + path);
    } catch (e) { toast('导出失败，' + String(e)); }
  }
  const lines = [
    ...(!busy && result ? reportLines(result) : []),
    ...logs.map(line => '[' + line.level + '] ' + line.message),
  ];
  const more: Action[] = [
    {name:'调试日志', icon:Terminal, run:() => setDrawer('logs'), active:drawer === 'logs', warning:hasError},
    {name:'源码', icon:CodeXml, run:() => setDrawer('source'), active:drawer === 'source'},
    {name:'导出 HTML', icon:Download, run:save},
  ];
  return <>
    <header className="lab-bar">
      <div className="min-w-0 flex-1">
        <h1 title={title} className="truncate text-sm font-semibold">{title}</h1>
        {(busy || hasError || result) && <div role="status" className="lab-status truncate text-xs" data-error={!busy && hasError}>
          {busy ? '测试中' : hasError ? '实验有异常' : '自检通过'}
        </div>}
      </div>
      <ActionButton iconOnly={compact} item={{name:stopped ? '运行' : '重新运行', icon:stopped ? Play : RotateCw, run:restart}} />
      <ActionButton iconOnly={compact} item={{name:'停止', icon:Square, disabled:stopped && !busy, run:stop}} />
      <ActionButton iconOnly={compact} item={{name:'运行测试', icon:ListChecks, disabled:busy, run:test}} />
      {compact ? <Dropdown.Root>
        <Dropdown.Trigger className="lab-action" aria-label="更多操作" data-warning={hasError}><Ellipsis aria-hidden className="size-5" /></Dropdown.Trigger>
        <Dropdown.Portal>
          <Dropdown.Content align="end" collisionPadding={8} sideOffset={4} className="lab-menu">
            {more.map(item => <Dropdown.Item key={item.name} onSelect={item.run} data-active={item.active} data-warning={item.warning} className="lab-action">
              <item.icon aria-hidden className="size-4" />{item.name}
            </Dropdown.Item>)}
          </Dropdown.Content>
        </Dropdown.Portal>
      </Dropdown.Root> : more.map(item => <ActionButton key={item.name} item={item} />)}
    </header>
    <div className="relative min-h-0 flex-1" data-lab-viewport onKeyDown={event => {
      if (drawer && event.key === 'Escape' && !event.defaultPrevented && !event.nativeEvent.isComposing) {
        event.preventDefault();
        setDrawer(null);
      }
    }}>
      {stopped ? <div role="status" className="grid size-full place-content-center gap-3 text-center text-sm">
        <span>预览已停止</span>
        <ActionButton item={{name:'重新运行', icon:Play, run:restart, active:true}} />
      </div> : <iframe key={nonce} ref={frame} title={title} data-testid="lab-preview"
        sandbox="allow-scripts" referrerPolicy="no-referrer" srcDoc={html} className="block size-full border-0" />}
      {drawer && <aside className="lab-drawer" aria-label={drawer === 'source' ? '源码' : '调试日志'}>
        <div className="lab-bar flex-wrap">
          {drawer === 'source' ? (['script','style','tests'] as const).map(name =>
            <button key={name} type="button" className="lab-action" data-active={file === name} onClick={() => setFile(name)}>
              {name + (name === 'style' ? '.css' : '.js')}
            </button>) : <span className="pl-2 text-xs">调试日志 {size && !stopped ? size.width + ' × ' + size.height : ''}</span>}
          <div className="flex-1" />
          <ActionButton iconOnly item={{name:'收起面板', icon:ChevronDown, run:() => setDrawer(null)}} />
        </div>
        <div className="min-h-0 flex-1 overflow-auto overscroll-contain p-4">
          {drawer === 'source' ? <pre className="lab-text">{lab[file] || '此文件为空'}</pre> : <>
            {busy && <div role="status" className="flex items-center gap-2 text-sm"><LoaderCircle className="size-4 animate-spin" />正在测试</div>}
            {!busy && !lines.length && <div className="text-sm">暂无日志</div>}
            <pre data-testid="lab-report" className="lab-text">{lines.join('\n')}</pre>
          </>}
        </div>
        <div className="flex justify-end p-2">
          <ActionButton item={{name:drawer === 'source' ? '复制源码' : '复制报错给 AI', icon:Copy,
            disabled:drawer === 'logs' && !lines.length, run:async () => {
              const content = drawer === 'source' ? lab[file] : ['请帮我检查实验「' + title + '」(' + labId + ')', ...lines].join('\n');
              toast(await copyTextToClipboard(content) ? '已复制' : '复制失败，请选择文本手动复制');
            }}} />
        </div>
      </aside>}
    </div>
  </>;
}

export default function InteractiveLabView({notebookId, labId, refresh}: LabSelection) {
  const openLab = useAcademyStore(s => s.openLab);
  useEffect(() => {
    function onEscape(event: KeyboardEvent) {
      if (event.key !== 'Escape' || event.defaultPrevented || event.isComposing || event.repeat ||
          document.querySelector(OPEN_DIALOG_SELECTOR + ', [role="menu"]')) return;
      const state = useAcademyStore.getState();
      if (state.viewMode === 'lab' && state.doc.id === notebookId) state.backFromLab();
    }
    window.addEventListener('keydown', onEscape);
    return () => window.removeEventListener('keydown', onEscape);
  }, [notebookId]);
  // Apply a refresh only once its matching source has arrived. Never remount
  // the previous script while lab_read is still in flight.
  const [loaded, setLoaded] = useState<{lab: Lab; refresh: number}>();
  const [list, setList] = useState<LabManifest[]>();
  const [error, setError] = useState('');
  const [stopped, setStopped] = useState(false);
  useEffect(() => {
    let live = true;
    setError('');
    const task = labId ? labRead(notebookId,labId).then(data => { if (live) setLoaded({lab:data, refresh}); })
      : labList(notebookId).then(data => { if (live) setList(data); });
    void task.catch(e => { if (live) setError(String(e)); });
    return () => { live = false; };
  }, [notebookId,labId,refresh]);
  async function remove(m: LabManifest) {
    if (!await confirmAction({title:'删除「' + m.title + '」？', description:'源码和测试也会删除，此操作不可撤销。', confirmLabel:'删除实验'})) return;
    if (useAcademyStore.getState().doc.id !== notebookId) return;
    try {
      await labDelete(notebookId,m.labId);
      setList(prev => prev?.filter(item => item.labId !== m.labId));
    } catch (e) { setError(String(e)); }
  }
  return (
    <section className="lab-shell" aria-label="交互实验室">
      {loaded && !error ? (
        <Experiment key={loaded.refresh} lab={loaded.lab} notebookId={notebookId}
          stopped={stopped} setStopped={setStopped} />
      ) : (
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-4">
          {error && <p role="alert" className="wrap-anywhere text-[var(--md-sys-color-error)]">{error}</p>}
          {!list && !error && <LoadingStatus label="正在读取实验" />}
          {list?.length === 0 && <div className="mx-auto grid h-full max-w-sm place-content-center gap-3 text-center">
            <FlaskConical className="mx-auto size-10 text-[var(--md-sys-color-primary)]" aria-hidden />
            <h2 className="font-semibold">还没有实验</h2>
            <p className="text-sm text-[var(--md-sys-color-on-surface-variant)]">在教学会话中告诉小鲸鱼你想动手试什么。例如，“做一个可以调节摆长的单摆实验”。</p>
          </div>}
          <ul className="mx-auto grid max-w-3xl gap-3">
            {list?.map(m => <li key={m.labId} className="flex items-center gap-2 rounded-2xl bg-[var(--md-sys-color-surface-container)] pr-2">
              <button type="button" className="min-w-0 flex-1 p-4 text-left" onClick={() => openLab(m.labId)}>
                <div className="truncate font-medium">{m.title}</div>
                {m.description && <div className="mt-1 line-clamp-2 wrap-anywhere text-sm text-[var(--md-sys-color-on-surface-variant)]">{m.description}</div>}
              </button>
              <ActionButton iconOnly item={{name:'删除实验 ' + m.title, icon:Trash2, run:() => remove(m)}} />
            </li>)}
          </ul>
        </div>
      )}
    </section>
  );
}
