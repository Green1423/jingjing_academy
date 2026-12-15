import { PinTagNode } from '@/components/PinTagNode';
import { CompanionFocusNode } from './CompanionFocusNode';
import { StudyCardNode } from './StudyCardNode';

/** Node type registry consumed by the canvas' <ReactFlow nodeTypes={…} />. */
export const nodeTypes = {
  studyCard: StudyCardNode,
  pinTag: PinTagNode,
  companionFocus: CompanionFocusNode,
};
