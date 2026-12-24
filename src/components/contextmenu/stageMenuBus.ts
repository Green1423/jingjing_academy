import type { SlideBlockStyle } from '@/types/models';
import type { LayerOrder } from '@/utils/slideLayers';

export type SlideMenuCommand =
  | { name: 'copy' | 'cut' | 'paste' | 'edit' | 'geometry' | 'delete' | 'lock' | 'group' | 'ungroup' | 'hidePage' | 'present' | 'layers' }
  | { name: 'style'; patch: SlideBlockStyle }
  | { name: 'font'; delta: number }
  | { name: 'order'; order: LayerOrder }
  | { name: 'aid'; key: 'grid' | 'guides' | 'rulers' | 'autoAlign' }
  | { name: 'layout'; layout: 'columns' | 'rows' | 'title' };

export type StageMenuAction =
  | { type: 'mb3d:open-tab'; tab: 'algebra' | 'tools' | 'sliders' }
  | { type: 'mb3d:toggle-flag'; flag: 'showGrid' | 'showAxes' | 'showLabels' }
  | { type: 'mb3d:reset-view' }
  | { type: 'mb3d:zoom'; factor: number }
  | { type: 'mb3d:clear-objects' }
  | { type: 'mb3d:select-object'; id: string }
  | { type: 'mb3d:cycle-color'; id: string }
  | { type: 'mb3d:toggle-hidden'; id: string }
  | { type: 'mb3d:delete-object'; id: string }
  | { type: 'canvas:fit-view' }
  | { type: 'canvas:toggle-minimap' }
  | { type: 'canvas:add-text' }
  | { type: 'mindmap:fit-view' }
  | { type: 'mindmap:cycle-layout' }
  | { type: 'mindmap:toggle-minimap' }
  | { type: 'mindmap:expand-all' }
  | { type: 'mindmap:collapse-deep' }
  | { type: 'slide:toggle-overview' }
  | { type: 'slide:start-present' }
  | { type: 'slide:duplicate-current' }
  | { type: 'slide:command'; frameId: string; blockId?: string; command: SlideMenuCommand }
  | { type: 'note:set-mode'; mode: 'edit' | 'split' | 'preview' }
  | { type: 'note:toggle-outline' }
  | { type: 'note:toggle-zen' }
  | { type: 'note:copy-markdown' }
  | { type: 'flashcard:toggle-add' }
  | { type: 'flashcard:set-mode'; mode: 'meaning-quiz' | 'spelling' | 'flip' | 'plan' }
  | { type: 'flashcard:restart' }
  | { type: 'sidebar:toggle-search' }
  | { type: 'hub:ask-exam-teacher' }
  | { type: 'hub:trigger-upload' }
  | { type: 'hub:open-paste' };

const EVENT_NAME = 'jj:stage-menu-action';

export function dispatchStageMenuAction(action: StageMenuAction): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent<StageMenuAction>(EVENT_NAME, { detail: action }));
}

export function onStageMenuAction(handler: (action: StageMenuAction) => void): () => void {
  if (typeof window === 'undefined') return () => {};
  const listener = (event: Event) => {
    const custom = event as CustomEvent<StageMenuAction>;
    if (custom.detail) handler(custom.detail);
  };
  window.addEventListener(EVENT_NAME, listener);
  return () => window.removeEventListener(EVENT_NAME, listener);
}
