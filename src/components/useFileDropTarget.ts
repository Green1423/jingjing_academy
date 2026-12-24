import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { DragEvent as ReactDragEvent } from 'react';

interface FileDropTargetOptions {
  /** Ignore drags while a submit/upload is in flight. */
  disabled?: boolean;
  /** A hover hint only. Recheck the actual files on drop. */
  canPreview?: (data: DataTransfer) => boolean;
  onFiles: (files: File[]) => void | Promise<void>;
}

function hasFileDrag(event: ReactDragEvent<HTMLElement>): boolean {
  return Array.from(event.dataTransfer?.types ?? []).includes('Files');
}

/**
 * Shared HTML5 file drop surface for file and notebook imports.
 * The depth counter prevents child drag-leave events from flickering the
 * release-to-import dialog; the callback is kept in a ref so parents don't
 * need to memoize inline handlers just to keep the drop props stable.
 */
export function useFileDropTarget({ disabled = false, canPreview, onFiles }: FileDropTargetOptions) {
  const [dragActive, setDragActive] = useState(false);
  const dragDepthRef = useRef(0);
  const onFilesRef = useRef(onFiles);
  onFilesRef.current = onFiles;
  useEffect(() => {
    if (!disabled) return;
    dragDepthRef.current = 0;
    setDragActive(false);
  }, [disabled]);

  const handleDragEnter = useCallback(
    (event: ReactDragEvent<HTMLElement>) => {
      if (!hasFileDrag(event)) return;
      event.preventDefault();
      event.stopPropagation();
      if (disabled) return;
      dragDepthRef.current += 1;
      setDragActive(canPreview?.(event.dataTransfer) ?? true);
    },
    [disabled, canPreview],
  );
  const handleDragOver = useCallback(
    (event: ReactDragEvent<HTMLElement>) => {
      if (!hasFileDrag(event)) return;
      event.preventDefault();
      event.stopPropagation();
      event.dataTransfer.dropEffect = disabled || (canPreview && !canPreview(event.dataTransfer)) ? 'none' : 'copy';
    },
    [disabled, canPreview],
  );
  const handleDragLeave = useCallback(
    (event: ReactDragEvent<HTMLElement>) => {
      if (!dragDepthRef.current && !hasFileDrag(event)) return;
      event.stopPropagation();
      if (disabled) return;
      dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
      if (dragDepthRef.current === 0) setDragActive(false);
    },
    [disabled],
  );
  const handleDrop = useCallback(
    (event: ReactDragEvent<HTMLElement>) => {
      if (!hasFileDrag(event)) return;
      event.preventDefault();
      event.stopPropagation();
      if (disabled) return;
      dragDepthRef.current = 0;
      setDragActive(false);
      const files = Array.from(event.dataTransfer.files ?? []);
      if (files.length > 0) void onFilesRef.current(files);
    },
    [disabled],
  );
  const dropProps = useMemo(
    () => ({
      onDragEnter: handleDragEnter,
      onDragOver: handleDragOver,
      onDragLeave: handleDragLeave,
      onDrop: handleDrop,
    }),
    [handleDragEnter, handleDragOver, handleDragLeave, handleDrop],
  );
  return { dragActive, dropProps };
}
