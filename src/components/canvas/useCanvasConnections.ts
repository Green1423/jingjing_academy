import { useCallback, useMemo, useState } from 'react';
import type { Connection, Edge } from '@xyflow/react';
import type { AcademyStore } from '@/store/types';
import type { CanvasDocument } from '@/types/models';
import { buildCanvasEdges } from './canvasFlow';
import { useFreshIds } from '@/utils/motion';

interface UseCanvasConnectionsParams {
  doc: CanvasDocument;
  mutateDocument: AcademyStore['mutateDocument'];
  showToast: AcademyStore['showToast'];
}

/**
 * Connection creation, the selected edge id and the derived React Flow edge
 * list (handles, selection highlight, label colors).
 */
export function useCanvasConnections({
  doc,
  mutateDocument,
  showToast,
}: UseCanvasConnectionsParams) {
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null);
  const freshEdgeIds = useFreshIds(doc.edges.map((edge) => edge.id));

  const handleConnect = useCallback(
    (conn: Connection) => {
      if (!conn.source || !conn.target || conn.source === conn.target) return;
      const edgeId = `edge-${Date.now().toString(36)}`;
      mutateDocument((d) => ({
        ...d,
        edges: [
          ...d.edges,
          {
            id: edgeId,
            source: conn.source!,
            target: conn.target!,
            label: '推导关系',
            highlighted: false,
            animated: false,
          },
        ],
      }));
      setSelectedEdgeId(edgeId);
      showToast('已建立卡片连线，点击连线可修改标签');
    },
    [mutateDocument, showToast],
  );

  const selectedEdge = doc.edges.find((e) => e.id === selectedEdgeId) ?? null;

  const edges: Edge[] = useMemo(
    () => buildCanvasEdges(doc, selectedEdgeId, freshEdgeIds),
    [doc.edges, doc.cards, doc.paperTheme, selectedEdgeId, freshEdgeIds],
  );

  return { selectedEdgeId, setSelectedEdgeId, selectedEdge, edges, handleConnect };
}
