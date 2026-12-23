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
import { MathBoard3DObjectMenuItems } from './items/MathBoard3DObjectMenuItems';
import {
  CanvasEdgeMenuItems,
  ExamPaperMenuItems,
  ExamQuestionMenuItems,
  FlashcardMenuItems,
  NoteHeadingMenuItems,
  ScheduleMenuItems,
  SessionFileMenuItems,
  StepMenuItems,
} from './items/AdditionalMenuItems';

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
    prefillComposer,
    quoteToComposer,
    saveToCanvasCard,
    switchMathMode,
    startLessonNow,
    startRenamingSession,
    adjustSlideBlockFont,
    deleteSlideBlock,
    addBlankSlideAfter,
    duplicateSlideAt,
    deleteSlideAt,
    openSessionFile,
    deleteSessionFileFromMenu,
    jumpToStepFromMenu,
    toggleCanvasEdgeHighlight,
    deleteCanvasEdge,
    startMovingMindmapNode,
  } = controller;

  const inSession = store.viewMode === 'session';
  const meta = controller.menu?.meta ?? {
    math3dShowGrid: true,
    math3dShowAxes: true,
    math3dShowLabels: true,
    math3dObjectCount: 0,
    flashcardCount: 0,
    hasActiveFlashcard: false,
    activeFlashcardTerm: '',
    activeNoteTitle: 'Markdown 笔记',
    rootMindmapId: '',
  };

  switch (target.kind) {
    case 'selection':
      return (
        <SelectionMenuItems
          target={target}
          inSession={inSession}
          onAsk={handleOpenTextAskFromMenu}
          onClose={closeMenu}
          showToast={store.showToast}
          speakText={store.speakText}
          quoteToComposer={quoteToComposer}
          saveToCanvasCard={saveToCanvasCard}
        />
      );

    case 'mathboard3d-object':
      return (
        <MathBoard3DObjectMenuItems
          target={target}
          onClose={closeMenu}
          showToast={store.showToast}
          askTutor={askTutor}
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

    case 'canvas-edge':
      return (
        <CanvasEdgeMenuItems
          target={target}
          onClose={closeMenu}
          showToast={store.showToast}
          toggleHighlight={toggleCanvasEdgeHighlight}
          deleteEdge={deleteCanvasEdge}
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
          onMove={startMovingMindmapNode}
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
          showToast={store.showToast}
          addPromptToComposer={controller.addFocusLessonPromptToComposer}
          startLessonNow={startLessonNow}
        />
      );

    case 'topic':
      return (
        <TopicMenuItems
          target={target}
          onClose={closeMenu}
          showToast={store.showToast}
          addPromptToComposer={controller.addFocusLessonPromptToComposer}
          startLessonNow={startLessonNow}
        />
      );

    case 'chat-message':
      return (
        <ChatMessageMenuItems
          target={target}
          inSession={inSession}
          onClose={closeMenu}
          showToast={store.showToast}
          speakText={store.speakText}
          quoteToComposer={quoteToComposer}
          saveToCanvasCard={saveToCanvasCard}
          askTutor={askTutor}
        />
      );

    case 'session-file':
      return (
        <SessionFileMenuItems
          target={target}
          onClose={closeMenu}
          showToast={store.showToast}
          openFile={openSessionFile}
          deleteFile={deleteSessionFileFromMenu}
        />
      );

    case 'step':
      return (
        <StepMenuItems
          target={target}
          onClose={closeMenu}
          showToast={store.showToast}
          jumpToStep={(stepIndex) => void jumpToStepFromMenu(stepIndex)}
          totalSteps={store.totalSteps}
          moveStep={store.moveStep}
          deleteStep={store.deleteStep}
        />
      );

    case 'flashcard':
      return (
        <FlashcardMenuItems
          target={target}
          onClose={closeMenu}
          showToast={store.showToast}
          speakText={store.speakText}
          askTutor={askTutor}
        />
      );

    case 'note-heading':
      return (
        <NoteHeadingMenuItems
          target={target}
          onClose={closeMenu}
          showToast={store.showToast}
          askTutor={askTutor}
        />
      );

    case 'exam-paper':
      return (
        <ExamPaperMenuItems
          target={target}
          onClose={closeMenu}
          showToast={store.showToast}
          openPaper={(paperId) => store.openExamBank(paperId)}
          sendExamFollowUp={store.sendExamFollowUp}
        />
      );

    case 'exam-question':
      return (
        <ExamQuestionMenuItems
          target={target}
          onClose={closeMenu}
          showToast={store.showToast}
          sendExamFollowUp={store.sendExamFollowUp}
        />
      );

    case 'schedule':
      return (
        <ScheduleMenuItems
          target={target}
          onClose={closeMenu}
          showToast={store.showToast}
          toggleSchedule={store.toggleStudySchedule}
          deleteSchedule={store.deleteStudySchedule}
        />
      );

    case 'stage-empty':
      return (
        <StageEmptyMenuItems
          target={target}
          state={meta}
          chatDrawerOpen={store.chatDrawerOpen}
          undoDisabled={store.undoDisabled}
          redoDisabled={store.redoDisabled}
          slideFrameCount={store.slideFrameCount}
          onClose={closeMenu}
          setMarqueeMode={store.setMarqueeMode}
          addQuickNoteCard={store.addQuickNoteCard}
          addMindmapChild={store.addMindmapChild}
          autoLayoutCanvas={store.autoLayoutCanvas}
          undoDocument={store.undoDocument}
          redoDocument={store.redoDocument}
          addBlankSlideAfter={addBlankSlideAfter}
          setChatDrawerOpen={store.setChatDrawerOpen}
          switchMathMode={switchMathMode}
          compactNow={store.compactNow}
          askTutor={askTutor}
          speakText={store.speakText}
          prefillComposer={prefillComposer}
        />
      );

    default:
      return (
        <GeneralMenuItems
          viewMode={store.viewMode}
          zone={target.zone}
          hasComposerDraft={Boolean(store.composerDraft.trim())}
          onClose={closeMenu}
          compactNow={store.compactNow}
          setSettingsOpen={store.setSettingsOpen}
          setSidebarOpen={store.setSidebarOpen}
          setChatDrawerOpen={store.setChatDrawerOpen}
          openNewNotebookWizard={store.openNewNotebookWizard}
          importNotebookFromFile={store.importNotebookFromFile}
          openCreateModal={store.openCreateModal}
          openExamBank={store.openExamBank}
          openWrongBook={store.openWrongBook}
          openNotebookHub={store.openNotebookHub}
          openConciergeSession={store.openConciergeSession}
          exportNotebook={() => store.exportNotebook()}
          clearComposerDraft={() => store.setComposerDraft('')}
          askTutor={askTutor}
        />
      );
  }
}
