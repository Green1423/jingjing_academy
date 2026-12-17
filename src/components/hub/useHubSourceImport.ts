import { useRef, useState } from 'react';
import type { FormEvent } from 'react';
import type { AcademyStore } from '@/store/types';
import type { NotebookSource } from '@/types/models';

/**
 * Owns the Hub's "add study material" flows: native file upload, pasted
 * note/URL form, the add-source dialog, and the legacy content preview dialog.
 */
export function useHubSourceImport(
  addNotebookSource: AcademyStore['addNotebookSource'],
  uploadStudyFiles: AcademyStore['uploadStudyFiles'],
) {
  const [sourceModalOpen, setSourceModalOpen] = useState(false);
  const [modalMode, setModalMode] = useState<'file' | 'paste'>('file');
  const [previewSource, setPreviewSource] = useState<NotebookSource | null>(null);
  const [srcTitle, setSrcTitle] = useState('');
  const [srcKind, setSrcKind] = useState<'note' | 'url' | 'pdf'>('note');
  const [srcContent, setSrcContent] = useState('');
  const [importing, setImporting] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const triggerHubFileUpload = () => {
    fileInputRef.current?.click();
  };

  const handleHubFilesSelected = async (files: FileList | File[] | null) => {
    if (!files || files.length === 0) return;
    setImporting(true);
    try {
      const res = await uploadStudyFiles(Array.from(files));
      if (res.length > 0) setSourceModalOpen(false);
    } finally {
      setImporting(false);
    }
  };

  const handleAddSource = (e: FormEvent) => {
    e.preventDefault();
    if (!srcTitle.trim()) return;
    addNotebookSource(srcTitle, srcKind, srcContent);
    setSrcTitle('');
    setSrcContent('');
    setSourceModalOpen(false);
  };

  const openPasteModal = () => {
    setModalMode('paste');
    setSourceModalOpen(true);
  };

  return {
    sourceModalOpen,
    setSourceModalOpen,
    modalMode,
    setModalMode,
    previewSource,
    setPreviewSource,
    srcTitle,
    setSrcTitle,
    srcKind,
    setSrcKind,
    srcContent,
    setSrcContent,
    importing,
    fileInputRef,
    triggerHubFileUpload,
    handleHubFilesSelected,
    handleAddSource,
    openPasteModal,
  };
}

export type HubSourceImport = ReturnType<typeof useHubSourceImport>;
