import React, { useEffect, useRef, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import {
  ArrowLeft,
  Camera,
  DraftingCompass,
  FileUp,
  FolderPlus,
  GitFork,
  Image as ImageIcon,
  Layers,
  LayoutGrid,
  Loader2,
  NotebookPen,
  Presentation,
  Sparkles,
  Trash2,
  Upload,
  Video,
  X,
} from 'lucide-react';
import { useAcademyStore } from '@/store/useAcademyStore';
import type { NotebookSource, PaperPattern } from '@/types/models';
import { compressImageFile, type CompressedImageResult } from '@/utils/imageCompress';
import { isTauriRuntime } from '@/api/kernel';
import { requestCamera } from '@/utils/requestCamera';
import { useViewportProfile } from '@/hooks/useViewportProfile';
import { InlineMath } from '@/components/DeferredInlineMath';

type ModalTab = 'menu' | 'canvas' | 'mindmap' | 'note' | 'math' | 'slide' | 'import' | 'photo';

const PAPER_OPTIONS: { id: PaperPattern; label: string }[] = [
  { id: 'dot', label: '点阵' },
  { id: 'grid', label: '网格' },
  { id: 'lined', label: '横线' },
  { id: 'blank', label: '空白' },
];

export const CreateResourceModal: React.FC = () => {
  const { createModalOpen,
    createModalTab,
    createModalScope,
    closeCreateModal,
    docId,
    docTitle,
    docPaperPattern,
    docPaperTheme,
    createBlankCanvasSession,
    createMathBoardSession,
    createSessionFile,
    createSessionNote,
    importNativeStudyFiles,
    addNotebookSource,
    openMaterialViewer,
    createNotesFromPhotos,
    showToast, } = useAcademyStore(
    useShallow((s) => ({ createModalOpen: s.createModalOpen, createModalTab: s.createModalTab, createModalScope: s.createModalScope, closeCreateModal: s.closeCreateModal, docId: s.doc.id, docTitle: s.doc.title, docPaperPattern: s.doc.paperPattern, docPaperTheme: s.doc.paperTheme, createBlankCanvasSession: s.createBlankCanvasSession, createMathBoardSession: s.createMathBoardSession, createSessionFile: s.createSessionFile, createSessionNote: s.createSessionNote, importNativeStudyFiles: s.importNativeStudyFiles, addNotebookSource: s.addNotebookSource, openMaterialViewer: s.openMaterialViewer, createNotesFromPhotos: s.createNotesFromPhotos, showToast: s.showToast })),
  );

  const [tab, setTab] = useState<ModalTab>(createModalTab);
  const { isUltraShort, isPhoneLike } = useViewportProfile();
  const [more, setMore] = useState(false);
  const [startingCamera, setStartingCamera] = useState(false);
  const cameraRequest = useRef<AbortController | null>(null);
  const [title, setTitle] = useState('');
  const [paperPattern, setPaperPattern] = useState<PaperPattern>('dot');
  const [busy, setBusy] = useState(false);

  // Import text material state
  const [pasteTitle, setPasteTitle] = useState('');
  const [pasteKind, setPasteKind] = useState<NotebookSource['kind']>('note');
  const [pasteContent, setPasteContent] = useState('');

  // Photo-to-notes state
  const [photos, setPhotos] = useState<CompressedImageResult[]>([]);
  const [photoTitle, setPhotoTitle] = useState('');
  const [photoStage, setPhotoStage] = useState<'canvas' | 'mindmap' | 'flashcard'>('canvas');
  const [photoInstruction, setPhotoInstruction] = useState('');
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);

  const cameraInputRef = useRef<HTMLInputElement>(null);
  const galleryInputRef = useRef<HTMLInputElement>(null);
  const webFileInputRef = useRef<HTMLInputElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const restoreFocusRef = useRef<HTMLElement | null>(null);
  const sessionScope = createModalScope === 'session';
  const trimmedTitle = title.trim();

  const stopCamera = () => {
    cameraRequest.current?.abort();
    cameraRequest.current = null;
    setStartingCamera(false);
    if (videoRef.current) videoRef.current.srcObject = null;
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) track.stop();
      streamRef.current = null;
    }
    setCameraActive(false);
    setCameraError(null);
  };

  useEffect(() => {
    if (createModalOpen) {
      stopCamera();
      setMore(false);
      setTab(createModalTab);
      setTitle('');
      setPaperPattern(docPaperPattern);
      setBusy(false);
      setCameraError(null);
    } else {
      stopCamera();
    }
  }, [createModalOpen, createModalTab, docPaperPattern]);

  React.useLayoutEffect(() => {
    if (!createModalOpen || tab !== 'photo') stopCamera();
    return () => stopCamera();
  }, [createModalOpen, tab, docId]);

  useEffect(() => {
    const video = videoRef.current;
    const stream = streamRef.current;
    if (!cameraActive || !stream || !video) return;
    video.srcObject = stream;
    void video.play().catch(() => {
      if (streamRef.current !== stream) return;
      stopCamera();
      setCameraError('无法播放取景画面，请重试或从相册选择');
    });
    const ended = () => {
      if (streamRef.current !== stream) return;
      stopCamera();
      setCameraError('相机已断开，请重新取景');
    };
    const tracks = stream.getVideoTracks();
    tracks.forEach(track => track.addEventListener('ended', ended));
    return () => {
      tracks.forEach(track => track.removeEventListener('ended', ended));
      video.srcObject = null;
    };
  }, [cameraActive]);

  // 打开期间：锁定背景滚动；初始焦点移入对话框；关闭时恢复滚动与原有焦点。
  useEffect(() => {
    if (!createModalOpen) return;
    const active = document.activeElement;
    restoreFocusRef.current = active instanceof HTMLElement ? active : null;
    const prevBodyOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const frame = window.requestAnimationFrame(() => {
      const panel = panelRef.current;
      if (!panel || panel.contains(document.activeElement)) return;
      const preferred = panel.querySelector<HTMLElement>(
        'input:not([type="file"]):not([disabled]):not([readonly]), textarea:not([disabled]), select:not([disabled]), button:not([disabled])',
      );
      try {
        (preferred ?? panel).focus({ preventScroll: true });
      } catch {
        // 忽略不可聚焦的瞬时节点
      }
    });
    return () => {
      window.cancelAnimationFrame(frame);
      document.body.style.overflow = prevBodyOverflow;
      const previous = restoreFocusRef.current;
      restoreFocusRef.current = null;
      if (previous && previous.isConnected) {
        try {
          previous.focus({ preventScroll: true });
        } catch {
          // 原触发器可能已不在当前视图
        }
      }
    };
  }, [createModalOpen]);

  // 打开时 tab 会从上次停留的页签切回目标页签，或在对话内切页；被聚焦的旧按钮随之卸载会让焦点掉回 body。
  // 此时把焦点重新放进对话框（已有 autoFocus 输入框接管焦点时不打扰）。
  useEffect(() => {
    if (!createModalOpen) return;
    const panel = panelRef.current;
    if (!panel || panel.contains(document.activeElement)) return;
    if (document.activeElement && document.activeElement !== document.body) return;
    const preferred = panel.querySelector<HTMLElement>(
      'input:not([type="file"]):not([disabled]):not([readonly]), textarea:not([disabled]), select:not([disabled]), button:not([disabled])',
    );
    try {
      (preferred ?? panel).focus({ preventScroll: true });
    } catch {
      // 忽略不可聚焦的瞬时节点
    }
  }, [createModalOpen, tab]);

  // Escape 关闭 + 简易焦点陷阱（Tab 在对话框内循环）。
  useEffect(() => {
    if (!createModalOpen) return;
    const FOCUSABLE_SELECTOR =
      'button:not([disabled]), input:not([disabled]):not([type="file"]), textarea:not([disabled]), select:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])';
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (e.defaultPrevented) return;
        e.preventDefault();
        stopCamera();
        closeCreateModal();
        return;
      }
      if (e.key !== 'Tab') return;
      const panel = panelRef.current;
      if (!panel) return;
      const focusables = Array.from(panel.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
        (el) => el.getClientRects().length > 0 && el.getAttribute('aria-hidden') !== 'true',
      );
      if (focusables.length === 0) {
        e.preventDefault();
        panel.focus();
        return;
      }
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      const active = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      if (e.shiftKey) {
        if (!active || active === first || !panel.contains(active)) {
          e.preventDefault();
          last.focus();
        }
      } else if (!active || active === last || !panel.contains(active)) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [createModalOpen, closeCreateModal]);

  if (!createModalOpen) return null;

  const handleClose = () => {
    stopCamera();
    closeCreateModal();
  };

  const handleCreateFile = async (stage: 'canvas' | 'mindmap' | 'note' | 'math' | 'slide') => {
    const fileName = trimmedTitle;
    if (!fileName) return;
    setBusy(true);
    try {
      if (sessionScope) {
        if (stage === 'note') {
          const noteId = await createSessionNote(fileName);
          if (!noteId) return;
        } else {
          await createSessionFile(stage, fileName);
        }
      } else if (stage === 'math') {
        await createMathBoardSession(fileName);
      } else {
        await createBlankCanvasSession(fileName, { stage, paperPattern });
      }
      handleClose();
    } catch (error) {
      showToast(`创建文件失败：${String(error)}`);
    } finally {
      setBusy(false);
    }
  };

  const handleNativeImport = async () => {
    setBusy(true);
    try {
      if (isTauriRuntime()) {
        const added = await importNativeStudyFiles(docId);
        if (added.length > 0 && useAcademyStore.getState().doc.id === docId && useAcademyStore.getState().createModalOpen) {
          handleClose();
          openMaterialViewer(added[0].id);
        }
      } else {
        webFileInputRef.current?.click();
      }
    } finally {
      setBusy(false);
    }
  };

  const handleWebImportFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setBusy(true);
    try {
      const added = await useAcademyStore.getState().uploadStudyFiles(Array.from(files), docId);
      if (added.length && useAcademyStore.getState().doc.id === docId) handleClose();
    } catch (e) {
      showToast(`导入失败：${String(e)}`);
    } finally {
      setBusy(false);
    }
  };

  const handlePasteSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!pasteTitle.trim() || !pasteContent.trim()) return;
    addNotebookSource(pasteTitle.trim(), pasteKind, pasteContent.trim());
    setPasteTitle('');
    setPasteContent('');
    handleClose();
  };

  const handlePickPhotos = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setBusy(true);
    try {
      const next: CompressedImageResult[] = [];
      const failed: string[] = [];
      // Let the decoder handle gallery items with missing or generic Android MIME types.
      for (const file of Array.from(files)) {
        const name = file.name || `photo-${Date.now().toString(36)}.jpg`;
        try {
          next.push(await compressImageFile(file, name, 1440, 0.86));
        } catch {
          failed.push(name);
        }
      }
      if (next.length) setPhotos(prev => [...prev, ...next]);
      if (failed.length) {
        showToast(`无法识别为照片的文件可通过「导入文件」保存原件。\n${failed.join('、')}`);
      }
    } finally {
      setBusy(false);
    }
  };

  const startLiveCamera = async () => {
    setCameraError(null);
    if (!navigator.mediaDevices?.getUserMedia) {
      cameraInputRef.current?.click();
      return;
    }
    if (cameraRequest.current || streamRef.current) return;
    const request = new AbortController();
    cameraRequest.current = request;
    setStartingCamera(true);
    try {
      const stream = await requestCamera(() => navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' }, width: { ideal: 1600 } },
        audio: false,
      }), request.signal);
      if (request.signal.aborted) {
        stream.getTracks().forEach(track => track.stop());
        return;
      }
      streamRef.current = stream;
      setCameraActive(true);
    } catch (error) {
      if (!request.signal.aborted) {
        setCameraError(error instanceof Error && error.message.includes('超时')
          ? error.message : '无法打开相机，请检查权限后重试，或从相册选择');
      }
    } finally {
      if (cameraRequest.current === request) {
        cameraRequest.current = null;
        setStartingCamera(false);
      }
    }
  };

  const captureLiveFrame = async () => {
    const video = videoRef.current;
    if (!video || !video.videoWidth || !video.videoHeight) return;
    const canvas = document.createElement('canvas');
    const scale = Math.min(1, 1440 / Math.max(video.videoWidth, video.videoHeight));
    canvas.width = Math.round(video.videoWidth * scale);
    canvas.height = Math.round(video.videoHeight * scale);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.88);
    const [, base64Data = ''] = dataUrl.split(';base64,');
    setPhotos((prev) =>
      [
        ...prev,
        {
          dataUrl,
          mediaType: 'image/jpeg',
          base64Data,
          width: canvas.width,
          height: canvas.height,
          name: `camera-${Date.now().toString(36)}.jpg`,
        },
      ],
    );
    stopCamera();
    showToast('已拍摄 1 张照片');
  };

  const handleSubmitPhotos = async () => {
    if (photos.length === 0 || !photoTitle.trim()) return;
    setBusy(true);
    try {
      stopCamera();
      await createNotesFromPhotos({
        title: photoTitle.trim() || undefined,
        photos,
        targetStage: photoStage,
        instruction: photoInstruction.trim() || undefined,
      });
      setPhotos([]);
      setPhotoTitle('');
      setPhotoInstruction('');
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      {/* Visually hidden inputs (sr-only instead of display:none for Android WebView compatibility) */}
      <input
        ref={cameraInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        className="sr-only"
        onChange={(e) => {
          void handlePickPhotos(e.target.files);
          e.target.value = '';
        }}
      />
      <input
        ref={galleryInputRef}
        type="file"
        accept="image/*"
        multiple
        className="sr-only"
        onChange={(e) => {
          void handlePickPhotos(e.target.files);
          e.target.value = '';
        }}
      />
      <input
        ref={webFileInputRef}
        type="file"
        multiple
        hidden
        onChange={(e) => {
          void handleWebImportFiles(e.target.files);
          e.target.value = '';
        }}
      />

      <div
        onClick={handleClose}
        className="jj-overlay no-print fixed inset-0 z-50 bg-[var(--md-sys-color-scrim)]/60 flex items-center justify-center p-3 sm:p-4"
      >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="create-resource-modal-title"
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
        className="jj-create-panel w-full max-w-xl max-h-[88dvh] flex flex-col rounded-3xl bg-[var(--md-sys-color-surface-container-low)] border border-[var(--md-sys-color-outline-variant)] shadow-2xl overflow-hidden outline-none"
      >
        {/* Header */}
        <div className="jj-create-header px-5 py-4 border-b border-[var(--md-sys-color-outline-variant)] flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            {tab !== 'menu' && (
              <button
                type="button"
                onClick={() => {
                  stopCamera();
                  setTab('menu');
                }}
                className="size-10 shrink-0 grid place-items-center rounded-full hover:bg-[var(--md-sys-color-surface-container-high)] text-[var(--md-sys-color-on-surface-variant)]"
                title="返回选择"
                aria-label="返回选择"
              >
                <ArrowLeft className="w-4 h-4" />
              </button>
            )}
            <FolderPlus className="w-4 h-4 text-[var(--md-sys-color-primary)] shrink-0" />
            <h2 id="create-resource-modal-title" className="text-sm font-semibold truncate">
              {tab === 'menu' && (
                <>
                  {sessionScope ? '新建文件' : '新建内容 / 导入资料'}
                  {docId !== '__empty__' && <> · <InlineMath text={docTitle} /></>}
                </>
              )}
              {tab === 'canvas' && '新建空画布'}
              {tab === 'mindmap' && '新建思维导图'}
              {tab === 'note' && '新建 Markdown 笔记'}
              {tab === 'slide' && '新建幻灯片笔记'}
              {tab === 'math' && '新建数学画板'}
              {tab === 'import' && '导入学习资料'}
              {tab === 'photo' && '拍照转笔记'}
            </h2>
          </div>
          <button
            type="button"
            onClick={handleClose}
            className="size-10 shrink-0 grid place-items-center rounded-full hover:bg-[var(--md-sys-color-surface-container-high)] text-[var(--md-sys-color-on-surface-variant)]"
            aria-label="关闭新建内容窗口"
            title="关闭 (Esc)"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="jj-create-body flex-1 min-h-0 overflow-y-auto overscroll-contain p-5 space-y-4">
          {tab === 'menu' && (
            <div className="jj-create-grid grid grid-cols-2 gap-3">
              <button
                type="button"
                data-testid="create-canvas-tile"
                onClick={() => {
                  setPaperPattern('dot');
                  setTab('canvas');
                }}
                className="group space-y-2 rounded-2xl border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container)] p-4 text-left hover:border-[var(--md-sys-color-primary)]/60 hover:bg-[var(--md-sys-color-surface-container-high)]"
              >
                <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)]">
                  <LayoutGrid className="h-5 w-5" aria-hidden="true" />
                </div>
                <div className="text-sm font-semibold">新建空画布</div>
              </button>

              <button
                type="button"
                data-testid="create-mindmap-tile"
                onClick={() => setTab('mindmap')}
                className="group space-y-2 rounded-2xl border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container)] p-4 text-left hover:border-[var(--md-sys-color-primary)]/60 hover:bg-[var(--md-sys-color-surface-container-high)]"
              >
                <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-[var(--md-sys-color-tertiary-container)] text-[var(--md-sys-color-tertiary)]">
                  <GitFork className="h-5 w-5" aria-hidden="true" />
                </div>
                <div className="text-sm font-semibold">新建思维导图</div>
              </button>

              <button
                type="button"
                data-testid="create-note-tile"
                onClick={() => setTab('note')}
                className="group space-y-2 rounded-2xl border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container)] p-4 text-left hover:border-[var(--md-sys-color-primary)]/60 hover:bg-[var(--md-sys-color-surface-container-high)]"
              >
                <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)]">
                  <NotebookPen className="h-5 w-5" aria-hidden="true" />
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-sm font-semibold">{isPhoneLike ? '新建笔记' : '新建 Markdown 笔记'}</span>
                  <span className="rounded-full bg-[var(--md-sys-color-primary-container)] px-1.5 py-0.5 text-jj-10 font-medium text-[var(--md-sys-color-on-primary-container)]">.md</span>
                </div>
              </button>

              <button
                type="button"
                data-testid="create-mathboard-tile"
                onClick={() => setTab('math')}
                className="group space-y-2 rounded-2xl border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container)] p-4 text-left hover:border-[var(--md-sys-color-primary)]/60 hover:bg-[var(--md-sys-color-surface-container-high)]"
              >
                <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)]">
                  <DraftingCompass className="h-5 w-5" aria-hidden="true" />
                </div>
                <div className="text-sm font-semibold">新建数学画板</div>
              </button>

              <button
                type="button"
                data-testid="create-slide-tile"
                onClick={() => setTab('slide')}
                className="group space-y-2 rounded-2xl border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container)] p-4 text-left hover:border-[var(--md-sys-color-primary)]/60 hover:bg-[var(--md-sys-color-surface-container-high)]"
              >
                <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)]">
                  <Presentation className="h-5 w-5" aria-hidden="true" />
                </div>
                <div className="text-sm font-semibold">新建幻灯片笔记</div>
              </button>

              {!sessionScope && isPhoneLike && (
                <button
                  type="button"
                  aria-expanded={more}
                  className="col-span-2 min-h-10 rounded-2xl text-xs font-medium text-[var(--md-sys-color-primary)] bg-[var(--md-sys-color-surface-container-high)]"
                  onClick={() => setMore(value => !value)}
                >
                  {more ? '收起更多操作' : '更多 · 导入资料与拍照'}
                </button>
              )}
              {!sessionScope && (!isPhoneLike || more) && (
                <>
                  <button
                    type="button"
                    onClick={() => setTab('import')}
                    data-testid="create-import-tile"
                    className="group space-y-2 rounded-2xl border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container)] p-4 text-left hover:border-[var(--md-sys-color-primary)]/60 hover:bg-[var(--md-sys-color-surface-container-high)]"
                  >
                    <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-primary)]">
                      <FileUp className="h-5 w-5" aria-hidden="true" />
                    </div>
                    <div className="text-sm font-semibold">导入学习资料</div>
                  </button>
                  <button
                    type="button"
                    onClick={() => setTab('photo')}
                    data-testid="create-photo-tile"
                    className="group space-y-2 rounded-2xl border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container)] p-4 text-left hover:border-[var(--md-sys-color-primary)]/60 hover:bg-[var(--md-sys-color-surface-container-high)]"
                  >
                    <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-[var(--md-sys-color-tertiary-container)] text-[var(--md-sys-color-tertiary)]">
                      <Camera className="h-5 w-5" aria-hidden="true" />
                    </div>
                    <div className="text-sm font-semibold">拍照转笔记</div>
                  </button>
                </>
              )}
            </div>
          )}

          {(tab === 'canvas' || tab === 'mindmap' || tab === 'note' || tab === 'math' || tab === 'slide') && (
            <div className="space-y-4">
              <div className="space-y-1.5">
                <label
                  htmlFor="create-resource-name"
                  className="flex items-center gap-1.5 text-xs font-medium text-[var(--md-sys-color-on-surface-variant)]"
                >
                  {docId === '__empty__' ? '文件名（同时创建同名笔记本）' : '文件名'}
                  <span className="text-[var(--md-sys-color-error)]" aria-hidden="true">*</span>
                  <span className="sr-only">（必填）</span>
                </label>
                <input
                  id="create-resource-name"
                  data-testid="create-resource-name"
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key !== 'Enter' || e.nativeEvent.isComposing || e.nativeEvent.keyCode === 229) return;
                    e.preventDefault();
                    if (trimmedTitle && !busy) void handleCreateFile(tab);
                  }}
                  placeholder={
                    tab === 'slide' ? '例如：几何复习.slides' : tab === 'mindmap'
                      ? '例如：线性代数知识结构.mindmap'
                      : tab === 'note'
                        ? '例如：线性代数复习笔记.md'
                        : tab === 'math'
                          ? '例如：二次函数图像与性质.mathboard'
                          : '例如：量子力学自由推导画布.canvas'
                  }
                  aria-required="true"
                  required
                  maxLength={160}
                  autoFocus
                  className="w-full px-3.5 py-2.5 rounded-2xl text-sm bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] focus:border-[var(--md-sys-color-primary)] outline-none"
                />
                <p className="text-jj-10-5 text-[var(--md-sys-color-on-surface-variant)]">
                  {sessionScope
                    ? '必填。文件将创建在当前学习会话中；未写扩展名会自动补全。'
                    : '必填。未写扩展名会自动补全；创建后会打开这个新文件。'}
                </p>
              </div>


              {tab === 'canvas' && (
                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-[var(--md-sys-color-on-surface-variant)]">
                    纸张底纹
                  </label>
                  <div className="grid grid-cols-4 gap-2">
                    {PAPER_OPTIONS.map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => setPaperPattern(p.id)}
                        className={`p-2.5 rounded-2xl border flex flex-col items-center gap-1.5 transition ${
                          paperPattern === p.id
                            ? 'border-[var(--md-sys-color-primary)] bg-[var(--md-sys-color-primary-container)]/30'
                            : 'border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container)]'
                        }`}
                      >
                        <span
                          className={`w-10 h-8 rounded-xl paper-${docPaperTheme} pattern-${p.id} border border-[var(--md-sys-color-outline-variant)]`}
                        />
                        <span className="text-xs">{p.label}</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setTab('menu')}
                  className="jj-btn-md px-4 rounded-full text-xs border border-[var(--md-sys-color-outline-variant)] hover:bg-[var(--md-sys-color-surface-container-high)]"
                >
                  返回
                </button>
                <button
                  type="button"
                  data-testid={`create-resource-submit-${tab}`}
                  disabled={busy || !trimmedTitle}
                  onClick={() => void handleCreateFile(tab)}
                  className="jj-btn-md inline-flex items-center gap-1.5 px-5 rounded-full text-xs font-medium bg-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-primary)] hover:opacity-90 disabled:opacity-50"
                >
                  {busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>
                    {tab === 'slide' ? '创建并编辑幻灯片' : tab === 'mindmap'
                      ? '创建并进入导图'
                      : tab === 'note'
                        ? '创建并编辑笔记'
                        : tab === 'math'
                          ? '创建并进入数学画板'
                          : '创建并进入画布'}
                  </span>
                </button>
              </div>
            </div>
          )}

          {tab === 'import' && docId === '__empty__' && (
            <form className="space-y-3" onSubmit={async event => {
              event.preventDefault();
              if (!trimmedTitle || busy) return;
              setBusy(true);
              try {
                await useAcademyStore.getState().createNewNotebook(trimmedTitle);
                useAcademyStore.getState().openCreateModal('import', 'notebook');
              } catch (error) {
                showToast(`创建笔记本失败：${String(error)}`);
              } finally {
                setBusy(false);
              }
            }}>
              <label htmlFor="import-book-title" className="block text-xs font-medium">先为学习资料创建笔记本</label>
              <input id="import-book-title" autoFocus required maxLength={160} value={title}
                onChange={event => setTitle(event.target.value)} placeholder="笔记本名称"
                className="w-full rounded-xl border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container)] p-3 text-sm" />
              <button type="submit" disabled={busy || !trimmedTitle}
                className="min-h-10 rounded-full bg-[var(--md-sys-color-primary)] px-4 text-xs text-[var(--md-sys-color-on-primary)] disabled:opacity-50">
                {busy ? '正在创建…' : '创建并继续导入'}
              </button>
            </form>
          )}
          {tab === 'import' && docId !== '__empty__' && (
            <div className="space-y-4">
              <div className="p-4 rounded-2xl bg-[var(--md-sys-color-surface-container)] border border-dashed border-[var(--md-sys-color-outline-variant)] flex flex-col items-center text-center gap-2.5">
                <Upload className="w-6 h-6 text-[var(--md-sys-color-primary)]" />
                <div className="text-xs font-medium">
                  可选择任意格式的文件，无法解析的文件会保留原件。
                </div>
                <div className="flex flex-wrap items-center justify-center gap-2">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleNativeImport()}
                    className="jj-btn-md inline-flex items-center gap-1.5 px-4 rounded-full text-xs font-medium bg-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-primary)] hover:opacity-90"
                  >
                    {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <FileUp className="w-3.5 h-3.5" />}
                    <span>选择本地文件导入</span>
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => webFileInputRef.current?.click()}
                    className="jj-btn-md inline-flex items-center gap-1.5 px-3.5 rounded-full text-xs border border-[var(--md-sys-color-outline-variant)] hover:bg-[var(--md-sys-color-surface-container-high)]"
                  >
                    <span>通用文件 / 图片选择</span>
                  </button>
                </div>
              </div>

              <div className="relative flex items-center justify-center">
                <span className="h-px flex-1 bg-[var(--md-sys-color-outline-variant)]" />
                <span className="px-3 text-jj-11 text-[var(--md-sys-color-on-surface-variant)]">
                  或者直接粘贴文字讲义
                </span>
                <span className="h-px flex-1 bg-[var(--md-sys-color-outline-variant)]" />
              </div>

              <form onSubmit={handlePasteSubmit} className="space-y-3">
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={pasteTitle}
                    onChange={(e) => setPasteTitle(e.target.value)}
                    placeholder="资料标题（例如：第 3 章讲义摘录）"
                    className="flex-1 px-3 py-2 rounded-xl text-xs bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] outline-none focus:border-[var(--md-sys-color-primary)]"
                  />
                  <select
                    value={pasteKind}
                    onChange={(e) => setPasteKind(e.target.value as NotebookSource['kind'])}
                    className="px-3 py-2 rounded-xl text-xs bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] outline-none"
                  >
                    <option value="note">笔记/讲义</option>
                    <option value="pdf">论文/教材</option>
                    <option value="code">代码片段</option>
                    <option value="url">网页摘录</option>
                  </select>
                </div>
                <textarea
                  rows={4}
                  value={pasteContent}
                  onChange={(e) => setPasteContent(e.target.value)}
            placeholder="粘贴文本、Markdown 或公式内容..."
                  className="w-full px-3 py-2 rounded-xl text-xs bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] outline-none focus:border-[var(--md-sys-color-primary)] resize-y"
                />
                <div className="flex justify-end">
                  <button
                    type="submit"
                    disabled={!pasteTitle.trim() || !pasteContent.trim()}
                    className="px-4 py-2 rounded-full text-xs font-medium bg-[var(--md-sys-color-secondary-container)] text-[var(--md-sys-color-on-secondary-container)] disabled:opacity-40"
                  >
                    保存为学习资料
                  </button>
                </div>
              </form>
            </div>
          )}

          {tab === 'photo' && (
            <div className="space-y-4">
              {/* Camera / Gallery action row */}
              {startingCamera ? (
                <div className="flex items-center gap-2 rounded-2xl bg-[var(--md-sys-color-surface-container)] px-3 py-1 text-xs">
                  <Loader2 aria-hidden="true" className="size-4 animate-spin text-[var(--md-sys-color-primary)]" />
                  <span role="status" className="flex-1">正在等待相机授权…</span>
                  <button type="button" className="min-h-10 px-2 text-[var(--md-sys-color-primary)]" onClick={stopCamera}>取消取景</button>
                </div>
              ) : cameraActive ? (
                <div className="relative rounded-2xl overflow-hidden bg-[var(--md-sys-color-scrim)] border border-[var(--md-sys-color-outline-variant)]">
                  <video ref={videoRef} autoPlay playsInline muted className="w-full max-h-[min(16rem,50dvh)] object-contain" />
                  <div className="absolute bottom-3 inset-x-0 flex items-center justify-center gap-3">
                    <button
                      type="button"
                      onClick={() => void captureLiveFrame()}
                      className="px-5 py-2 rounded-full text-xs font-semibold bg-[var(--md-sys-color-surface-container-lowest)] text-[var(--md-sys-color-on-surface)] shadow-xl hover:opacity-90 inline-flex items-center gap-1.5"
                    >
                      <Camera className="w-4 h-4" />
                      <span>快门拍照</span>
                    </button>
                    <button
                      type="button"
                      onClick={stopCamera}
                      className="px-3.5 py-2 rounded-full text-xs bg-[var(--md-sys-color-scrim)]/65 text-[var(--md-sys-color-on-dark)] border border-jj-paper/25"
                    >
                      取消取景
                    </button>
                  </div>
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <button
                    type="button"
                    onClick={() => cameraInputRef.current?.click()}
                    className="min-h-11 flex items-center justify-center gap-1.5 px-2 py-2 rounded-2xl text-xs font-medium bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)] hover:opacity-90"
                  >
                    <Camera className="w-4 h-4" />
                    <span>系统相机拍照</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void startLiveCamera()}
                    className="min-h-11 flex items-center justify-center gap-1.5 px-2 py-2 rounded-2xl text-xs font-medium bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] hover:bg-[var(--md-sys-color-surface-container-high)]"
                  >
                    <Video className="w-4 h-4 text-[var(--md-sys-color-primary)]" />
                    <span>实时摄像头取景</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => galleryInputRef.current?.click()}
                    className="min-h-11 flex items-center justify-center gap-1.5 px-2 py-2 rounded-2xl text-xs font-medium bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] hover:bg-[var(--md-sys-color-surface-container-high)]"
                  >
                    <ImageIcon className="w-4 h-4 text-[var(--md-sys-color-tertiary)]" />
                    <span>从相册 / 本地选图</span>
                  </button>
                </div>
              )}

              {cameraError && (
                <div role="alert" className="text-jj-11-5 text-[var(--md-sys-color-tertiary)] bg-[var(--md-sys-color-tertiary-container)] border border-[var(--md-sys-color-tertiary)]/30 rounded-xl px-3 py-2">
                  {cameraError}
                </div>
              )}

              {/* Photo previews */}
              {photos.length > 0 && (
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {photos.map((p, idx) => (
                    <div
                      key={`${p.name}-${idx}`}
                      className="relative group rounded-xl overflow-hidden border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-scrim)]/25 aspect-[4/3]"
                    >
                      <img src={p.dataUrl} alt={p.name} className="w-full h-full object-cover" />
                      <button
                        type="button"
                        onClick={() => setPhotos((prev) => prev.filter((_, i) => i !== idx))}
                        className="absolute top-1.5 right-1.5 p-1 rounded-full bg-[var(--md-sys-color-scrim)]/70 text-[var(--md-sys-color-on-dark)] hover:bg-[var(--md-sys-color-error-container)] hover:text-[var(--md-sys-color-on-error-container)] transition-colors"
                        title="移除此照片"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  ))}
                </div>
              )}

              {/* Output format */}
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-[var(--md-sys-color-on-surface-variant)]">
                  转换目标形态
                </label>
                <div className="grid grid-cols-3 gap-2">
                  {(
                    [
                      { id: 'canvas', label: '自由画布笔记', icon: LayoutGrid },
                      { id: 'mindmap', label: '思维导图', icon: GitFork },
                      { id: 'flashcard', label: '知识小卡', icon: Layers },
                    ] as const
                  ).map((opt) => {
                    const Icon = opt.icon;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        aria-pressed={photoStage === opt.id}
                        onClick={() => setPhotoStage(opt.id)}
                        className={`flex items-center justify-center gap-1.5 py-2.5 px-2 rounded-2xl text-xs font-medium border transition-colors ${
                          photoStage === opt.id
                            ? 'border-[var(--md-sys-color-primary)] bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)]'
                            : 'border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container)]'
                        }`}
                      >
                        <Icon className="w-3.5 h-3.5" />
                        <span>{opt.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-2">
                <div className="space-y-1">
                  <label
                    htmlFor="create-photo-name"
                    className="flex items-center gap-1 text-jj-10-5 font-medium text-[var(--md-sys-color-on-surface-variant)]"
                  >
                    笔记文件名
                    <span className="text-[var(--md-sys-color-error)]" aria-hidden="true">*</span>
                    <span className="sr-only">（必填）</span>
                  </label>
                  <input
                    id="create-photo-name"
                    data-testid="create-photo-name"
                    type="text"
                    value={photoTitle}
                    onChange={(e) => setPhotoTitle(e.target.value)}
                    aria-required="true"
                    required
                    placeholder="必填，例如：第三单元错题整理"
                    className="w-full px-3.5 py-2 rounded-xl text-xs bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] outline-none focus:border-[var(--md-sys-color-primary)]"
                  />
                </div>
                <textarea
                  aria-label="补充整理要求"
                  rows={isUltraShort ? 1 : 2}
                  value={photoInstruction}
                  onChange={(e) => setPhotoInstruction(e.target.value)}
                  placeholder="补充整理要求（可选）：如“提取板书公式并补全推导”“识别错题并逐步骤讲解”"
                  className="w-full px-3.5 py-2 rounded-xl text-xs bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] outline-none focus:border-[var(--md-sys-color-primary)] resize-none"
                />
                <div className="flex flex-wrap gap-1.5">
                  {['整理板书与公式推导', '拍题识别并逐步解析', '提炼重点考点与易错点'].map((chip) => (
                    <button
                      key={chip}
                      type="button"
                      onClick={() => setPhotoInstruction(chip)}
                      className="px-2.5 py-1 rounded-full text-jj-11 bg-[var(--md-sys-color-surface-container)] hover:bg-[var(--md-sys-color-surface-container-high)] border border-[var(--md-sys-color-outline-variant)] text-[var(--md-sys-color-on-surface-variant)]"
                    >
                      {chip}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    stopCamera();
                    setTab('menu');
                  }}
                  className="jj-btn-md px-4 rounded-full text-xs border border-[var(--md-sys-color-outline-variant)]"
                >
                  返回
                </button>
                <button
                  type="button"
                  data-testid="create-photo-submit"
                  disabled={busy || photos.length === 0 || !photoTitle.trim()}
                  onClick={() => void handleSubmitPhotos()}
                  className="jj-btn-md inline-flex items-center gap-1.5 px-5 rounded-full text-xs font-medium bg-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-primary)] hover:opacity-90 disabled:opacity-40"
                >
                  {busy ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Sparkles className="w-3.5 h-3.5" />
                  )}
                  <span>开始识图并生成笔记 ({photos.length})</span>
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
      </div>
    </>
  );
};
