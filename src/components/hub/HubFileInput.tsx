import { ATTACHMENT_ACCEPT } from '@/utils/attachmentPolicy';
import type { HubSourceImport } from './useHubSourceImport';

interface HubFileInputProps {
  inputRef: HubSourceImport['fileInputRef'];
  onFilesSelected: HubSourceImport['handleHubFilesSelected'];
}

/** Persistent native/WebView file uploader mounted directly on Hub. */
export function HubFileInput({ inputRef, onFilesSelected }: HubFileInputProps) {
  return (
    <input
      ref={inputRef}
      type="file"
      multiple
      accept={ATTACHMENT_ACCEPT}
      hidden
      onChange={(e) => {
        void onFilesSelected(e.target.files);
        e.target.value = '';
      }}
    />
  );
}
