import React from 'react';
import { FileText } from 'lucide-react';
import type { MessageAttachmentPreview } from '@/types/models';

interface MessageAttachmentsRowProps {
  attachments?: MessageAttachmentPreview[];
  compact?: boolean;
}

/**
 * Renders attached photos (rounded square thumbnails) and file chips
 * inside user message bubbles across SessionView, ChatDrawer, and NotebookHubView.
 */
export const MessageAttachmentsRow: React.FC<MessageAttachmentsRowProps> = ({
  attachments,
  compact = false,
}) => {
  if (!attachments || attachments.length === 0) return null;

  return (
    <div className={`flex flex-wrap items-center gap-1.5 ${compact ? 'mb-1.5' : 'mb-2'}`}>
      {attachments.map((att, idx) =>
        att.kind === 'image' && att.dataUrl ? (
          <img
            key={`${att.name}-${idx}`}
            src={att.dataUrl}
            alt={att.name}
            title={att.name}
            className={`${
              compact ? 'w-14 h-14 rounded-xl' : 'w-20 h-20 rounded-2xl'
            } object-cover border border-jj-paper/15 shadow-xs bg-[var(--md-sys-color-scrim)]/20`}
          />
        ) : (
          <span
            key={`${att.name}-${idx}`}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-[var(--md-sys-color-scrim)]/15 border border-jj-paper/10 text-jj-11-5 max-w-[200px]"
            title={att.name}
          >
            <FileText className="w-3.5 h-3.5 shrink-0 opacity-85" />
            <span className="truncate">{att.name}</span>
          </span>
        ),
      )}
    </div>
  );
};
