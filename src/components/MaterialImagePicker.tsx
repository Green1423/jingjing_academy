import { useLayoutEffect, useRef, useState, type ReactElement } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import * as Menu from '@radix-ui/react-dropdown-menu';
import { SafeDropdownContent } from './ui/SafeMenuContent';
import { FolderOpen, Image, Link2, X } from 'lucide-react';
import { useAcademyStore } from '@/store/useAcademyStore';
import { convertNotebookSourceToComposerAttachment } from '@/utils/attachments';
import { parseImageDataUrl } from '@/utils/imageDataUrl';
import type { NotebookSource } from '@/types/models';

function MaterialImagePicker({ onPick, onClose }: {
  onPick: (file: File) => void;
  onClose: () => void;
}) {
  const sources = useAcademyStore(s => s.doc.sources);
  const notebook = useAcademyStore(s => s.doc.id);
  const [pending, setPending] = useState('');
  const [error, setError] = useState('');
  const generation = useRef(0);
  useLayoutEffect(() => () => { generation.current++; }, [notebook]);
  const images = sources.filter(s => s.kind === 'image' || s.mimeType?.startsWith('image/'));
  const pick = async (source: NotebookSource) => {
    if (pending) return;
    const id = ++generation.current;
    setPending(source.id);
    setError('');
    try {
      const raw = source.content.startsWith('data:image/') ? source.content :
        (await convertNotebookSourceToComposerAttachment(notebook, { ...source, kind: 'image' })).dataUrl;
      if (id !== generation.current) return;
      if (!raw || !/^data:image\/[\w.+-]+;base64,/i.test(raw)) throw new Error();
      const {base64Data, mediaType} = parseImageDataUrl(raw);
      const decoded = atob(base64Data);
      const bytes = new Uint8Array(decoded.length);
      for (let i = 0; i < decoded.length; i++) bytes[i] = decoded.charCodeAt(i);
      const img = new window.Image();
      img.src = raw;
      await img.decode();
      if (id !== generation.current) return;
      if (!useAcademyStore.getState().doc.sources.some(s => s.id === source.id)) throw new Error();
      onPick(new File([bytes], source.title, { type: mediaType }));
      onClose();
    } catch {
      if (id === generation.current) setError('无法读取这张图片，请重试或选择其他图片。');
    } finally {
      if (id === generation.current) setPending('');
    }
  };
  return <Dialog.Root open onOpenChange={open => { if (!open) onClose(); }}>
    <Dialog.Portal>
      <Dialog.Overlay className="fixed inset-0 z-50 bg-[var(--md-sys-color-scrim)]/55" />
      <Dialog.Content data-slot="dialog-content" className="fixed left-1/2 top-1/2 z-50 w-[min(440px,94vw)] max-h-[88dvh] overflow-y-auto overscroll-contain -translate-x-1/2 -translate-y-1/2 rounded-3xl bg-[var(--md-sys-color-surface-container-low)] p-4 text-sm shadow-xl">
        <div className="flex items-center justify-between">
          <Dialog.Title className="font-semibold">从学习资料插入图片</Dialog.Title>
          <Dialog.Close className="p-2" aria-label="关闭图片选择"><X size={16} /></Dialog.Close>
        </div>
        <Dialog.Description className="mb-2 text-xs text-[var(--md-sys-color-on-surface-variant)]">
          {images.length ? '选择当前笔记本中的图片' : '笔记本中还没有图片，请先将图片导入学习资料。'}
        </Dialog.Description>
        {images.map(s => <button type="button" key={s.id} disabled={!!pending} onClick={() => void pick(s)}
          className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left hover:bg-[var(--md-sys-color-secondary-container)] disabled:opacity-60">
          <Image size={17} className="shrink-0" /><span className="break-all">{s.title}</span>
          {pending === s.id && <span className="shrink-0">读取中…</span>}
        </button>)}
        {error && <p role="alert" className="text-[var(--md-sys-color-error)]">{error}</p>}
      </Dialog.Content>
    </Dialog.Portal>
  </Dialog.Root>;
}

const item = 'flex items-center gap-2 cursor-pointer rounded-lg px-3 py-2.5 text-xs data-[highlighted]:bg-[var(--md-sys-color-secondary-container)] data-[highlighted]:text-[var(--md-sys-color-on-secondary-container)]';

/** Keep the native picker inside the user's selection event, including on touch WebViews. */
export function ImageSourceMenu({ children, onLocal, onPick, onLink }: {
  children: ReactElement;
  onLocal: () => void;
  onPick: (file: File) => void;
  onLink?: () => void;
}) {
  const [materials, setMaterials] = useState(false);
  return <>
    <Menu.Root modal={false}>
      <Menu.Trigger asChild>{children}</Menu.Trigger>
      <Menu.Portal>
        <SafeDropdownContent sideOffset={6} align="start" aria-label="图片来源" data-slot="dropdown-menu-content"
          className="z-[60] min-w-40 rounded-2xl border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container)] p-1 shadow-xl">
          <Menu.Item className={item} onSelect={onLocal}><FolderOpen size={16} />从本机选择</Menu.Item>
          <Menu.Item className={item} onSelect={() => setMaterials(true)}><Image size={16} />从学习资料选择</Menu.Item>
          {onLink && <Menu.Item className={item} onSelect={onLink}><Link2 size={16} />通过图片链接</Menu.Item>}
        </SafeDropdownContent>
      </Menu.Portal>
    </Menu.Root>
    {materials && <MaterialImagePicker onPick={onPick} onClose={() => setMaterials(false)} />}
  </>;
}
