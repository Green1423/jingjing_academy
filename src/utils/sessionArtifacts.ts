import type { SessionStageData, StageKind, StudySession } from '@/types/models';

export type ArtifactStage = 'canvas' | 'mindmap' | 'slide' | 'flashcard';

export interface SessionArtifactDescriptor {
  stage: ArtifactStage;
  label: string;
}

const ARTIFACT_ORDER: ArtifactStage[] = ['canvas', 'mindmap', 'slide', 'flashcard'];
const ARTIFACT_LABELS: Record<ArtifactStage, string> = {
  canvas: '画布',
  mindmap: '思维导图',
  slide: 'Slide',
  flashcard: '词卡',
};

export function isArtifactStage(stage: StageKind | null | undefined): stage is ArtifactStage {
  return stage === 'canvas' || stage === 'mindmap' || stage === 'slide' || stage === 'flashcard';
}

function hasSlideContent(stageData: SessionStageData): boolean {
  return stageData.slideDeck.frames.some(
    (frame) =>
      frame.blocks.some((block) => {
        if (block.content.kind !== 'text') return true;
        return !block.content.markdown.includes('等待 AI 分步生成本页内容');
      }),
  );
}

function hasMindmapContent(stageData: SessionStageData): boolean {
  const root = stageData.mindmap?.root;
  if (!root) return false;
  return (
    root.children.length > 0 ||
    Boolean(root.note && root.note !== '核心主题根节点') ||
    Boolean(root.imageUrl)
  );
}

/**
 * Display files that belong to a session. A session has one live workspace per
 * stage type (`stageData` keeps all of them), and messages/launches remember
 * which forms were actually opened. This derives the artifact shelf without
 * duplicating the stage payload into a second model.
 */
export function collectSessionArtifacts(
  session: Pick<StudySession, 'messages' | 'activeStage' | 'stageData'> | null | undefined,
): SessionArtifactDescriptor[] {
  if (!session) return [];
  const seen = new Set<ArtifactStage>();
  for (const message of session.messages ?? []) {
    if (isArtifactStage(message.launchedStage)) seen.add(message.launchedStage);
  }
  if (isArtifactStage(session.activeStage)) seen.add(session.activeStage);

  const stageData = session.stageData;
  if (stageData) {
    if ((stageData.cards?.length ?? 0) > 0 || (stageData.inkStrokes?.length ?? 0) > 0) {
      seen.add('canvas');
    }
    if (hasMindmapContent(stageData)) seen.add('mindmap');
    if (hasSlideContent(stageData)) seen.add('slide');
    if (stageData.flashcardDeck) seen.add('flashcard');
  }

  return ARTIFACT_ORDER.filter((stage) => seen.has(stage)).map((stage) => ({
    stage,
    label: ARTIFACT_LABELS[stage],
  }));
}

export function stageToTeachingMode(stage: ArtifactStage): 'canvas-step' | 'mindmap-step' | 'slide-step' | 'flashcard-mode' {
  switch (stage) {
    case 'mindmap':
      return 'mindmap-step';
    case 'slide':
      return 'slide-step';
    case 'flashcard':
      return 'flashcard-mode';
    default:
      return 'canvas-step';
  }
}
