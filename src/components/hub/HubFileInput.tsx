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
      accept=".pdf,.md,.markdown,.txt,.docx,.pptx,.xlsx,.csv,.json,.yaml,.yml,.py,.ts,.tsx,.js,.rs,.c,.cpp,.java,.html,image/*"
      className="sr-only"
      onChange={(e) => {
        void onFilesSelected(e.target.files);
        e.target.value = '';
      }}
    />
  );
}
