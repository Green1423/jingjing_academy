import type { ReactNode } from 'react';
import type { InkStroke } from '@/types/models';
import { buildSmoothPath } from './inkGeometry';
import { renderShapeElement } from './inkShapeElement';

export function renderInkStroke(st: InkStroke): ReactNode {
  if (st.tool === 'shape') {
    return <g key={st.id}>{renderShapeElement(st)}</g>;
  }
  if (st.shape === 'line' && st.points.length >= 2) {
    const [x1, y1] = st.points[0];
    const [x2, y2] = st.points[st.points.length - 1];
    const sw = st.tool === 'highlighter' ? st.widthMm * 2.4 : Math.max(1.4, st.widthMm * 2.8);
    return (
      <line
        key={st.id}
        x1={x1}
        y1={y1}
        x2={x2}
        y2={y2}
        stroke={st.color}
        strokeWidth={sw}
        strokeOpacity={st.opacity}
        strokeLinecap={st.tool === 'highlighter' ? 'butt' : 'round'}
      />
    );
  }
  const sw = st.tool === 'highlighter' ? st.widthMm * 2.4 : Math.max(1.4, st.widthMm * 2.8);
  return (
    <path
      key={st.id}
      d={buildSmoothPath(st.points)}
      fill="none"
      stroke={st.color}
      strokeWidth={sw}
      strokeOpacity={st.opacity}
      strokeLinecap={st.tool === 'highlighter' ? 'butt' : 'round'}
      strokeLinejoin="round"
    />
  );
}
