import type { AppContextMenuController } from './useAppContextMenuController';
import type { ContextTarget } from './types';
import { SelectionMenuItems } from './items/SelectionMenuItems';
import { CanvasCardMenuItems } from './items/CanvasCardMenuItems';
import { MindmapNodeMenuItems } from './items/MindmapNodeMenuItems';
import { SlideBlockMenuItems, SlideFrameMenuItems } from './items/SlideMenuItems';
import {
  FocusLessonMenuItems,
  NotebookMenuItems,
  SessionMenuItems,
  SourceMenuItems,
  TopicMenuItems,
} from './items/LibraryMenuItems';
import { ChatMessageMenuItems } from './items/ChatMessageMenuItems';
import { StageEmptyMenuItems } from './items/StageEmptyMenuItems';
import { GeneralMenuItems } from './items/GeneralMenuItems';

interface ContextMenuContentProps {
  target: ContextTarget;
  controller: AppContextMenuController;
}

export function ContextMenuContent({ target, controller }: ContextMenuContentProps) {
  const {
    store,
    closeMenu,
    handleOpenTextAskFromMenu,
    askTutor,
    startRenamingSession,
    adjustSlideBlockFont,
    deleteSlideBlock,
    addBlankSlideAfter,
    duplicateSlideAt,
    deleteSlideAt,
  } = controller;

  switch (target.kind) {
    case 'selection':
      return (
        <SelectionMenuItems
          target={target}
          onAsk={handleOpenTextAskFromMenu}
          onClose={closeMenu}
          showToast={store.showToast}
          speakText={store.speakText}
        />
      );

    case 'canvas-card':
      return (
        <CanvasCardMenuItems
          target={target}
          onClose={closeMenu}
          showToast={store.showToast}
          setEditingCardId={store.setEditingCardId}
          toggleCardDigestion={store.toggleCardDigestion}
          askTutor={askTutor}
          deleteCanvasCard={store.deleteCanvasCard}
        />
      );

    case 'mindmap-node':
      return (
        <MindmapNodeMenuItems
          target={target}
          onClose={closeMenu}
          showToast={store.showToast}
          addMindmapChild={store.addMindmapChild}
          askTutor={askTutor}
          deleteMindmapNode={store.deleteMindmapNode}
        />
      );

    case 'slide-block':
      return (
        <SlideBlockMenuItems
          target={target}
          onClose={closeMenu}
          askTutor={askTutor}
          adjustSlideBlockFont={adjustSlideBlockFont}
          deleteSlideBlock={deleteSlideBlock}
        />
      );

    case 'slide-frame':
      return (
        <SlideFrameMenuItems
          target={target}
          onClose={closeMenu}
          addBlankSlideAfter={addBlankSlideAfter}
          duplicateSlideAt={duplicateSlideAt}
          deleteSlideAt={deleteSlideAt}
        />
      );

    case 'source':
      return (
        <SourceMenuItems
          target={target}
          onClose={closeMenu}
          showToast={store.showToast}
          openMaterialViewer={store.openMaterialViewer}
          openConciergeSession={store.openConciergeSession}
          sendConciergePrompt={store.sendConciergePrompt}
          deleteNotebookSource={store.deleteNotebookSource}
        />
      );

    case 'session':
      return (
        <SessionMenuItems
          target={target}
          onClose={closeMenu}
          openSession={store.openSession}
          startRenamingSession={startRenamingSession}
          deleteSession={store.deleteSession}
        />
      );

    case 'notebook':
      return (
        <NotebookMenuItems
          target={target}
          confirmDeleteId={controller.confirmDeleteId}
          onClose={closeMenu}
          selectNotebook={store.selectNotebook}
          deleteNotebook={store.deleteNotebook}
          exportNotebook={store.exportNotebook}
          setConfirmDeleteId={controller.setConfirmDeleteId}
        />
      );

    case 'focus-lesson':
      return (
        <FocusLessonMenuItems
          target={target}
          onClose={closeMenu}
          addPromptToComposer={controller.addFocusLessonPromptToComposer}
        />
      );

    case 'topic':
      return (
        <TopicMenuItems
          target={target}
          onClose={closeMenu}
          addPromptToComposer={controller.addFocusLessonPromptToComposer}
        />
      );

    case 'chat-message':
      return (
        <ChatMessageMenuItems
          target={target}
          onClose={closeMenu}
          showToast={store.showToast}
          speakText={store.speakText}
        />
      );

    case 'stage-empty':
      return (
        <StageEmptyMenuItems
          target={target}
          chatDrawerOpen={store.chatDrawerOpen}
          undoDisabled={store.docUndoStack.length === 0}
          redoDisabled={store.docRedoStack.length === 0}
          slideFrameCount={store.doc.slideDeck.frames.length}
          onClose={closeMenu}
          setMarqueeMode={store.setMarqueeMode}
          addQuickNoteCard={store.addQuickNoteCard}
          autoLayoutCanvas={store.autoLayoutCanvas}
          undoDocument={store.undoDocument}
          redoDocument={store.redoDocument}
          addBlankSlideAfter={addBlankSlideAfter}
          setChatDrawerOpen={store.setChatDrawerOpen}
          compactNow={store.compactNow}
        />
      );

    default:
      return (
        <GeneralMenuItems
          viewMode={store.viewMode}
          onClose={closeMenu}
          compactNow={store.compactNow}
          setSettingsOpen={store.setSettingsOpen}
        />
      );
  }
}
