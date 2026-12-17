import type { FC } from 'react';
import { ContextMenuContent } from './contextmenu/ContextMenuContent';
import { RenameSessionPopover } from './contextmenu/RenameSessionPopover';
import { MoveMindmapNodePopover } from './contextmenu/MoveMindmapNodePopover';
import { TextAskPopover } from './contextmenu/TextAskPopover';
import { useAppContextMenuController } from './contextmenu/useAppContextMenuController';

/**
 * Object-Specific Right-Click Context Menu ("右键分对象设计"):
 * Resolves the exact target object directly under the pointer and renders ONLY the actions
 * designed for that object type — with a clear object header badge and zero clutter.
 */
export const AppContextMenu: FC = () => {
  const controller = useAppContextMenuController();
  const {
    store,
    menu,
    menuRef,
    renamingSession,
    setRenamingSession,
    movingMindmapNode,
    setMovingMindmapNode,
    textQuestion,
    setTextQuestion,
    submitting,
    handleSubmitTextAsk,
  } = controller;
  const { pendingTextAsk, closeTextAsk, renameSession } = store;

  return (
    <>
      {menu && (
        <div
          ref={menuRef}
          style={{ left: menu.x, top: menu.y }}
          className="no-print ui-motion-pop fixed z-[90] w-[236px] p-1.5 rounded-2xl bg-[var(--md-sys-color-surface-container-high)]/95 backdrop-blur-md border border-[var(--md-sys-color-outline-variant)] shadow-2xl space-y-0.5"
        >
          <ContextMenuContent target={menu.target} controller={controller} />
        </div>
      )}

      {/* Inline Rename Session Popover (triggered from Session right-click menu) */}
      {renamingSession && (
        <RenameSessionPopover
          session={renamingSession}
          setSession={setRenamingSession}
          onRename={renameSession}
        />
      )}

      {movingMindmapNode && (
        <MoveMindmapNodePopover
          node={movingMindmapNode}
          onClose={() => setMovingMindmapNode(null)}
        />
      )}

      {/* Selected Text Ask Popover */}
      {pendingTextAsk && (
        <TextAskPopover
          pendingTextAsk={pendingTextAsk}
          question={textQuestion}
          submitting={submitting}
          onQuestionChange={setTextQuestion}
          onSubmit={handleSubmitTextAsk}
          onClose={closeTextAsk}
        />
      )}
    </>
  );
};
