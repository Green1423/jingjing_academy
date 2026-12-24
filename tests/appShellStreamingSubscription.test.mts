import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

test('App shell subscribes to derived stage visibility instead of the streaming document snapshot', () => {
  const source = fs.readFileSync(new URL('../src/App.tsx', import.meta.url), 'utf8');
  const start = source.indexOf('useAcademyStore(');
  const end = source.indexOf('const [shortcutsOpen', start);
  assert.ok(start > 0 && end > start);
  const head = source.slice(start, end);
  assert.doesNotMatch(head, /\bdoc:\s*s\.doc\b/);
  assert.doesNotMatch(head, /\btoastMessage\b|\bretryPrompt\b/);
  assert.doesNotMatch(head, /\bhallVisible:|\bactiveSessionId:\s*s\.activeSessionId|\bmainlineHallOpen:\s*s\.mainlineHallOpen/);
  assert.match(head, /stageActive:\s*Boolean\(session && session\.activeStage !== 'none'\) && !hallVisible/);
  assert.match(head, /const hallVisible = Boolean\([\s\S]*?isMainlineWithBranches\(s\.doc, session\.id\)/);
  const body = source.slice(end);
  assert.doesNotMatch(body, /\bdoc\./);
  assert.match(body, /\{stageActive && <TelemetryBar \/>\}/);
});

test('StepAutoController subscribes to derived stage/completion fields and stream-stable doc counters, not doc', () => {
  const source = fs.readFileSync(new URL('../src/components/StepAutoController.tsx', import.meta.url), 'utf8');
  const start = source.indexOf('useShallow((s) => {');
  const end = source.indexOf('const lastHandledKeyRef', start);
  assert.ok(start > 0 && end > start);
  const selector = source.slice(start, end);
  assert.doesNotMatch(selector, /\bdoc:\s*s\.doc\b/);
  assert.match(selector, /activeSessionIsBranch:\s*isStepBranchSession\(activeSession\)/);
  assert.match(selector, /isCompletedNow:\s*isStepCompletedNow\(s\.doc, s\.activeStepIndex, s\.lessonCompleted\)/);
  assert.match(selector, /lectureDeck: s\.stepMode && activeStage === 'slide' \? s\.doc\.slideDeck : null/);
  assert.match(selector, /lectureSteps: s\.stepMode && activeStage === 'slide' \? s\.doc\.steps : null/);
  assert.match(selector, /slideAutoAdvanceAllowed = useMemo\([\s\S]*?slideReadiness\([\s\S]*?\.ready\)[\s\S]*?\[activeStage, lectureDeck, lectureSteps\]/);
  assert.doesNotMatch(selector, /slideReadiness\(s\.doc\)/);
  assert.match(selector, /docId:\s*s\.doc\.id,\s*docRevision:\s*s\.doc\.revision,\s*docStepsLength:\s*s\.doc\.steps\.length/);
  assert.match(source, /\}, \[docId, activeSessionId, viewMode, docRevision, activeStage, stepMode,\s*prefetchEnabled, prefetchConfigKey, prefetchHold, activeStepIndex, docStepsLength\]\);/);
  assert.match(source, /live\.doc\.id !== docId/);
  assert.match(source, /useShallow\(\(s\) => \{[\s\S]*?setAutoAdvanceCountdownSec:\s*s\.setAutoAdvanceCountdownSec,\s*\};\s*\}\)/);
});

test('UnifiedComposer derives approval placement and keeps stable source identity without subscribing to doc', () => {
  const source = fs.readFileSync(new URL('../src/components/UnifiedComposer.tsx', import.meta.url), 'utf8');
  const start = source.indexOf('useShallow((s) => {', source.indexOf('export const UnifiedComposer'));
  const end = source.indexOf('const [recording', start);
  assert.ok(start > 0 && end > start);
  const selector = source.slice(start, end);
  assert.doesNotMatch(selector, /\bdoc:\s*s\.doc\b/);
  assert.match(selector, /docId:\s*s\.doc\.id,\s*sources:\s*s\.doc\.sources,\s*approvalStage,/);
  assert.match(selector, /const approvalStage = s\.viewMode === 'session'[\s\S]*?\.find\(\(session\) => session\.id === s\.activeSessionId\)\?\.activeStage\s*:\s*undefined;/);
  const body = source.slice(end);
  assert.doesNotMatch(body, /\bdoc\b/);
  assert.match(body, /\}, \[docId\]\);/);
  assert.match(body, /convertNotebookSourceToComposerAttachment\(docId, src\)/);
  assert.match(body, /const allSources = sources \?\? \[\];/);
});

test('TopBar subscribes only to selected titles, stage, branch metadata, and derived hall availability', () => {
  const source = fs.readFileSync(new URL('../src/components/TopBar.tsx', import.meta.url), 'utf8');
  const start = source.indexOf('useShallow((s) => {', source.indexOf('export const TopBar'));
  const end = source.indexOf('const [renamingTitle', start);
  assert.ok(start > 0 && end > start);
  const selector = source.slice(start, end);
  assert.doesNotMatch(selector, /\bdoc:\s*s\.doc\b/);
  assert.match(selector, /docTitle:\s*s\.doc\.title,\s*docStepsLength:\s*s\.doc\.steps\.length/);
  assert.match(selector, /activeSessionTitle:\s*activeSession\?\.title \?\? null/);
  assert.match(selector, /branchParentId,\s*branchParentTitle:\s*branchParent\?\.title \?\? null/);
  assert.match(selector, /hallAvailable:\s*Boolean\(activeSession && isMainlineWithBranches\(s\.doc, activeSession\.id\)\)/);
  const body = source.slice(end);
  assert.doesNotMatch(body, /\bdoc\.|\bactiveSession\b|\bbranchParent\b/);
  assert.match(body, /const hallVisible = hallAvailable && mainlineHallOpen;/);
  assert.match(body, /if \(branchParentId\) void openSession\(branchParentId, \{ preserveChrome: true \}\);/);
});

test('CreateResourceModal is mounted but subscribes only to notebook id/title/paper fields', () => {
  const source = fs.readFileSync(new URL('../src/components/CreateResourceModal.tsx', import.meta.url), 'utf8');
  const start = source.indexOf('useShallow((s) =>');
  const end = source.indexOf('const [tab', start);
  assert.ok(start > 0 && end > start);
  const selector = source.slice(start, end);
  assert.doesNotMatch(selector, /\bdoc:\s*s\.doc\b/);
  assert.match(selector, /docId:\s*s\.doc\.id,\s*docTitle:\s*s\.doc\.title,\s*docPaperPattern:\s*s\.doc\.paperPattern,\s*docPaperTheme:\s*s\.doc\.paperTheme/);
  const body = source.slice(end);
  assert.match(body, /setPaperPattern\(docPaperPattern\)/);
  assert.match(body, /\[createModalOpen, createModalTab, docPaperPattern\]/);
  assert.match(body, /importNativeStudyFiles\(docId\)/);
  assert.match(body, /<InlineMath text=\{docTitle\} \/>/);
  assert.match(body, /paper-\$\{docPaperTheme\} pattern-/);
});

test('NoteEditorModal subscribes to the cards array rather than the whole streaming doc', () => {
  const source = fs.readFileSync(new URL('../src/components/NoteEditorModal.tsx', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /\bdoc:\s*s\.doc\b/);
  assert.match(source, /cards:\s*s\.doc\.cards/);
  assert.match(source, /const card = cards\.find\(\(c\) => c\.id === editingCardId\);/);
  assert.match(source, /if \(!card\) return null;/);
  // Card edits still use the latest functional store update, not the subscription.
  assert.match(source, /mutateDocument\(\(d\) => \(\{/);
});

test('SettingsView and AppearanceTab receive only paper theme/pattern primitives, not the streaming doc', () => {
  const settings = fs.readFileSync(new URL('../src/components/SettingsView.tsx', import.meta.url), 'utf8');
  assert.doesNotMatch(settings, /\bdoc:\s*s\.doc\b/);
  assert.match(settings, /docPaperTheme:\s*s\.doc\.paperTheme,\s*docPaperPattern:\s*s\.doc\.paperPattern/);
  assert.match(settings, /<AppearanceTab[\s\S]{0,260}?paperTheme=\{docPaperTheme\}\s+paperPattern=\{docPaperPattern\}/);
  const appearance = fs.readFileSync(new URL('../src/components/settings/AppearanceTab.tsx', import.meta.url), 'utf8');
  assert.doesNotMatch(appearance, /\bdoc\b/);
  assert.match(appearance, /paperTheme: PaperTheme;\s+paperPattern: PaperPattern;/);
  assert.match(appearance, /setPaperBackground\(pt, paperPattern\)/);
  assert.match(appearance, /setPaperBackground\(paperTheme, p\.id\)/);
});

test('MaterialViewerModal stays mounted but subscribes only to notebook id for viewer API calls', () => {
  const source = fs.readFileSync(new URL('../src/components/MaterialViewerModal.tsx', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /\bdoc:\s*s\.doc\b/);
  assert.match(source, /docId:\s*s\.doc\.id/);
  assert.match(source, /loadStudyMaterialView\(docId, viewingMaterialId\)/);
  assert.match(source, /notebookId: docId/);
  assert.match(source, /\[viewingMaterialId, docId, clearProgrammaticScrollLock, flushPendingAnnotationSave\]/);
});

test('StageFooter and ChatDrawer no longer rerender on every doc field during streaming', () => {
  const footer = fs.readFileSync(new URL('../src/components/StageFooter.tsx', import.meta.url), 'utf8');
  assert.match(footer, /const steps = useAcademyStore\(\(s\) => s\.doc\.steps\);/);
  assert.match(footer, /isStepCompletedNow\(\{ steps \}, activeStepIndex, lessonCompleted\)/);
  assert.doesNotMatch(footer, /const doc = useAcademyStore\(\(s\) => s\.doc\)/);
  const drawer = fs.readFileSync(new URL('../src/components/ChatDrawer.tsx', import.meta.url), 'utf8');
  assert.doesNotMatch(drawer, /\bdoc:\s*s\.doc\b/);
  assert.match(drawer, /if \(!presence\.mounted\) return null;[\s\S]*?<DrawerContent/);
  assert.match(drawer, /function DrawerContent[\s\S]*?useSessionChat\(input, setInput\)/);
  const chat = fs.readFileSync(new URL('../src/hooks/useSessionChat.ts', import.meta.url), 'utf8');
  assert.match(chat, /const activeSession = s\.doc\.sessions\?\.find/);
  assert.doesNotMatch(chat, /\b(?:doc|sessions):\s*s\.doc\b/);
  assert.doesNotMatch(drawer, /(?<!\.)\bdoc\.sessions\b/);
});

test('Sidebar, InlineSessionChat, SessionView, and StepControlBar subscribe to named stable fields, not doc', () => {
  const sidebar = fs.readFileSync(new URL('../src/components/Sidebar.tsx', import.meta.url), 'utf8');
  assert.doesNotMatch(sidebar, /\bdoc:\s*s\.doc\b/);
  assert.match(sidebar, /docId:\s*s\.doc\.id,\s*allSessions:\s*s\.doc\.sessions,\s*examPapers:\s*s\.doc\.examPapers/);
  assert.match(sidebar, /countWrongQuestions\(examPapers\)/);
  assert.doesNotMatch(sidebar, /(?<!\.)\bdoc\.(?:id|sessions|examPapers)\b/);

  const view = fs.readFileSync(new URL('../src/components/SessionView.tsx', import.meta.url), 'utf8');
  assert.doesNotMatch(view, /\bdoc:\s*s\.doc\b/);
  assert.match(view, /useSessionChat\(input, setInput, hall\)/);
  assert.match(view, /const \{ sessions, stageFileActiveIds \} = s\.doc/);
  assert.match(view, /stageFileActiveIds\?\.\[activeStage\] \?\? session\.stageData\?\.stageFileActiveIds\?\.\[activeStage\]/);
  assert.doesNotMatch(view, /\bsessions:\s*s\.doc\.sessions/);
  assert.match(view, /isMainlineWithBranches\(\{ sessions \}, activeSessionId\)/);
  assert.doesNotMatch(view, /(?<!\.)\bdoc\.(?:sessions|stageFileActiveIds)\b/);

  const bar = fs.readFileSync(new URL('../src/components/StepControlBar.tsx', import.meta.url), 'utf8');
  const selectorStart = bar.indexOf('useShallow((s) => ({');
  const selectorEnd = bar.indexOf('const [socraticAnswer', selectorStart);
  assert.ok(selectorStart > 0 && selectorEnd > selectorStart);
  const selector = bar.slice(selectorStart, selectorEnd);
  assert.doesNotMatch(selector, /\bdoc:\s*s\.doc\b/);
  assert.match(selector, /docId:\s*s\.doc\.id,\s*docRevision:\s*s\.doc\.revision,\s*steps:\s*s\.doc\.steps,\s*sessions:\s*s\.doc\.sessions,\s*slideDeck:\s*s\.doc\.slideDeck/);
  const renderDeps = bar.slice(selectorEnd);
  assert.doesNotMatch(renderDeps, /(?<!\.)\bdoc\.(?:id|revision|sessions|steps|slideDeck)\b/);
  assert.match(renderDeps, /slideReadiness\(\{ steps, slideDeck \}\)/);
  assert.match(renderDeps, /isStepCompletedNow\(\{ steps \}, activeStepIndex, lessonCompleted\)/);
});

test('MathBoardView, teaching links, branch switcher, and Concierge card use stable doc slices', () => {
  const math = fs.readFileSync(new URL('../src/components/MathBoardView.tsx', import.meta.url), 'utf8');
  assert.doesNotMatch(math, /useAcademyStore\(\(s\) => s\.doc\)/);
  assert.match(math, /const sessions = useAcademyStore\(\(s\) => s\.doc\.sessions\);/);
  assert.match(math, /const mathBoard = useAcademyStore\(\(s\) => s\.doc\.mathBoard\);/);
  assert.match(math, /const docTitle = useAcademyStore\(\(s\) => s\.doc\.title\);/);
  assert.match(math, /const steps = useAcademyStore\(\(s\) => s\.doc\.steps\);/);
  assert.match(math, /\[sessions, activeSessionId\]/);
  assert.match(math, /\[mathBoard, docTitle, activeSession\?\.title\]/);
  assert.doesNotMatch(math, /(?<!\.)\bdoc\.(?:sessions|mathBoard|title|steps)\b/);

  const links = fs.readFileSync(new URL('../src/components/TeachingBranchLinks.tsx', import.meta.url), 'utf8');
  assert.doesNotMatch(links, /useAcademyStore\(\(state\) => state\.doc\)/);
  assert.match(links, /state\.doc\.sessions/);
  assert.match(links, /state\.doc\.id/);
  assert.match(links, /sessionTurnKey\(docId, link\.sessionId\)/);

  const switcher = fs.readFileSync(new URL('../src/components/StepBranchSwitcher.tsx', import.meta.url), 'utf8');
  assert.doesNotMatch(switcher, /\bdoc:\s*s\.doc\b/);
  assert.match(switcher, /sessions:\s*s\.doc\.sessions,\s*docId:\s*s\.doc\.id/);
  assert.match(switcher, /stepBranchesFor\(\{ sessions \}, parentId, branchParentStep\)/);
  assert.match(switcher, /sessionTurnKey\(docId, branch\.id\)/);

  const card = fs.readFileSync(new URL('../src/components/StudyConciergeCard.tsx', import.meta.url), 'utf8');
  assert.doesNotMatch(card, /\bdoc:\s*s\.doc\b/);
  assert.match(card, /docId:\s*s\.doc\.id,\s*docTitle:\s*s\.doc\.title,\s*conciergeSessions:\s*s\.doc\.conciergeSessions,\s*activeCid:\s*s\.doc\.activeConciergeSessionId/);
  assert.doesNotMatch(card, /(?<!\.)\bdoc\.(?:title|id|conciergeSessions|activeConciergeSessionId)\b/);
});

test('Slide, Mindmap, NoteEditor, and StageActionControls subscribe only to their required doc slices', () => {
  const slide = fs.readFileSync(new URL('../src/components/SlideEditorView.tsx', import.meta.url), 'utf8');
  assert.doesNotMatch(slide, /\bdoc:\s*s\.doc\b/);
  assert.match(slide, /slideDeck:\s*s\.doc\.slideDeck,\s*steps:\s*s\.doc\.steps,\s*pinTags:\s*s\.doc\.pinTags/);
  assert.match(slide, /slideReadiness\(\{ slideDeck, steps \}\), \[slideDeck, steps\]/);
  assert.doesNotMatch(slide, /(?<!\.)\bdoc\.(?:slideDeck|steps|pinTags|title|id)\b/);

  const mindmap = fs.readFileSync(new URL('../src/components/MindmapView.tsx', import.meta.url), 'utf8');
  assert.doesNotMatch(mindmap, /\bdoc:\s*s\.doc\b/);
  assert.match(mindmap, /mindmap:\s*s\.doc\.mindmap,\s*pinTags:\s*s\.doc\.pinTags,\s*paperTheme:\s*s\.doc\.paperTheme,\s*paperPattern:\s*s\.doc\.paperPattern/);
  assert.match(mindmap, /useMindmapEditing\(mindmap\.root\)/);
  assert.doesNotMatch(mindmap, /(?<!\.)\bdoc\.(?:mindmap|pinTags|paperTheme|paperPattern)\b/);

  const note = fs.readFileSync(new URL('../src/components/NoteEditorView.tsx', import.meta.url), 'utf8');
  assert.doesNotMatch(note, /\bdoc:\s*s\.doc\b/);
  assert.match(note, /sessions:\s*s\.doc\.sessions,\s*sourceNotes:\s*s\.doc\.notes,\s*activeNoteId:\s*s\.doc\.activeNoteId/);
  assert.match(note, /const notes = sourceNotes \?\? \[\];/);
  assert.match(note, /mainlineHasThreeTierBranches\(\{ sessions \}, activeSessionId\)/);
  assert.doesNotMatch(note, /(?<!\.)\bdoc\.(?:sessions|notes|activeNoteId)\b/);

  const controls = fs.readFileSync(new URL('../src/components/StageActionControls.tsx', import.meta.url), 'utf8');
  assert.doesNotMatch(controls, /\bdoc:\s*s\.doc\b/);
  assert.match(controls, /docTitle:\s*s\.doc\.title/);
  assert.match(controls, /const safeName = docTitle\.replace/);
  assert.doesNotMatch(controls, /(?<!\.)\bdoc\.title\b/);
});

test('closed context menu reads live document on contextmenu instead of subscribing to streaming doc', () => {
  const controller = fs.readFileSync(new URL('../src/components/contextmenu/useAppContextMenuController.ts', import.meta.url), 'utf8');
  const start = controller.indexOf('useAcademyStore(');
  const end = controller.indexOf('const [menu', start);
  const selector = controller.slice(start, end);
  assert.doesNotMatch(selector, /\bdoc:\s*s\.doc\b/);
  assert.match(selector, /activeStage:\s*\(s\.viewMode === 'session'\s+\? \(s\.doc\.sessions \?\? \[\]\)\.find\(\(session\) => session\.id === s\.activeSessionId\)\?\.activeStage\s+: undefined\) \?\? 'none'/);
  assert.match(selector, /totalSteps:\s*s\.doc\.steps\.length,\s*slideFrameCount:\s*s\.doc\.slideDeck\.frames\.length/);
  assert.match(controller, /const fresh = useAcademyStore\.getState\(\);\s*const contextDoc = fresh\.doc;/);
  assert.match(controller, /doc: contextDoc,\s*notebooks,\s*viewMode,\s*activeStage: contextStage,/);
  assert.match(controller, /useAcademyStore\.getState\(\)\.doc\.cards\.find/);
  assert.match(controller, /await removeSlide\(idx\)/);
  const remove = fs.readFileSync(new URL('../src/components/slide/removeSlide.ts', import.meta.url), 'utf8');
  assert.match(remove, /const \{ doc, activeSessionId, showToast \} = useAcademyStore\.getState\(\);\s*const frames = doc\.slideDeck\.frames;/);
  assert.match(remove, /if \(!frame \|\| frames\.length <= 1\)/);
  assert.match(remove, /await confirmAction\([\s\S]*?state\.doc\.slideDeck\.frames !== frames/);
  const content = fs.readFileSync(new URL('../src/components/contextmenu/ContextMenuContent.tsx', import.meta.url), 'utf8');
  assert.match(content, /totalSteps=\{store\.totalSteps\}/);
  assert.match(content, /slideFrameCount=\{store\.slideFrameCount\}/);
  assert.doesNotMatch(content, /store\.doc\./);
});
