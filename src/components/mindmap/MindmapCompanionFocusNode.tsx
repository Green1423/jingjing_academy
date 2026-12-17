import React from 'react';
import type { Node, NodeProps } from '@xyflow/react';
import { CompanionAvatar } from '@/components/CompanionAvatar';
import type { CompanionFocusNodeData } from './types';

export const MindmapCompanionFocusNode: React.FC<NodeProps<Node<CompanionFocusNodeData>>> = ({
  data,
}) => (
  <div className="nodrag nopan nowheel pointer-events-auto">
    <CompanionAvatar
      pose={data.pose}
      isThinking={data.isThinking}
      bubble={null}
      hideBubble
      onOpenDrawer={data.onOpenDrawer}
      size={data.stepMode ? 'lg' : 'md'}
      bubbleSide={data.bubbleSide ?? 'right'}
    />
  </div>
);
