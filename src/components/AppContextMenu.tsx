import { placeContextMenu } from '@/components/ui/SafeMenuContent';
import { useLayoutEffect, useState, type FC } from 'react';
import { ContextMenuContent } from './contextmenu/ContextMenuContent';
import { RenameSessionPopover } from './contextmenu/RenameSessionPopover';
import { MoveMindmapNodePopover } from './contextmenu/MoveMindmapNodePopover';
import { TextAskPopover } from './contextmenu/TextAskPopover';
import { useAppContextMenuController } from './contextmenu/useAppContextMenuController';

/**
 * Object-Specific Right-Click Context Menu ("右键分对象设计"):
 * Resolves the exact target object or scene directly under the pointer and renders ONLY the actions
 * designed for that context — with a clear header badge, viewport-safe clamping and spring pop-in.
 */
export const AppContextMenu: FC = () => {
  const controller = useAppContextMenuController();
  const {
    store,
    menu,
    menuRef,
    renamingSession,
    setRenamingSession,
    renamingNotebook,
    setRenamingNotebook,
    movingMindmapNode,
    setMovingMindmapNode,
    textQuestion,
    setTextQuestion,
    submitting,
    handleSubmitTextAsk,
  } = controller;
  const { pendingTextAsk, closeTextAsk, renameSession, renameNotebook } = store;
  const [coords, setCoords] = useState<{ left: number; top: number; origin: string }>({
    left: 0,
    top: 0,
    origin: 'top left',
  });

  useLayoutEffect(() => {
    if (!menu) return;
    const el = menuRef.current;
    if (!el) return;
    const position = () => setCoords(placeContextMenu(el, menu.rawX, menu.rawY));
    position();
    if (menu.target.kind !== 'slide-block' && menu.target.kind !== 'slide-frame') return;
    const observer = new ResizeObserver(position);
    observer.observe(el);
    return () => observer.disconnect();
  }, [menu, menuRef]);

  return (
    <>
      {menu && (
        <div
          key={`${menu.x}-${menu.y}-${menu.target.kind}`}
          ref={menuRef}
          role="menu"
          style={{
            left: coords.left,
            top: coords.top,
            transformOrigin: coords.origin,
          }}
          className="no-print ui-motion-pop jj-menu-stagger overflow-y-auto overscroll-contain fixed z-[90] w-[244px] max-w-[calc(100vw-20px)] p-1.5 rounded-2xl bg-[var(--md-sys-color-surface-container-high)]/96 border border-[var(--md-sys-color-outline-variant)] shadow-2xl space-y-0.5"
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

      {/* Inline Rename Notebook Popover (triggered from Notebook right-click menu) */}
      {renamingNotebook && (
        <RenameSessionPopover
          session={renamingNotebook}
          setSession={setRenamingNotebook}
          onRename={(id, title) => {
            void renameNotebook(id, title);
          }}
          heading="重命名笔记本"
          inputLabel="笔记本名称"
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
