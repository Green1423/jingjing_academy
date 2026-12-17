import React from 'react';
import { type NodeProps } from '@xyflow/react';
import { CompanionAvatar } from '@/components/CompanionAvatar';
import type { CompanionFocusFlowNode } from './types';

export const CompanionFocusNode: React.FC<NodeProps<CompanionFocusFlowNode>> = ({ data }) => (
  <div className="nodrag nopan nowheel pointer-events-auto">
    <CompanionAvatar
      pose={data.pose}
      isThinking={data.isThinking}
      bubble={null}
      hideBubble
      onOpenDrawer={data.onOpenDrawer}
      size={data.stepMode ? 'lg' : 'md'}
      bubbleSide="right"
    />
  </div>
);
