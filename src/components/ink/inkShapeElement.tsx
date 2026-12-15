import type { ReactNode } from 'react';
import type { InkStroke } from '@/types/models';

export function renderShapeElement(stroke: InkStroke): ReactNode {
  if (stroke.points.length < 2) return null;
  const [x1, y1] = stroke.points[0];
  const [x2, y2] = stroke.points[stroke.points.length - 1];
  const minX = Math.min(x1, x2);
  const minY = Math.min(y1, y2);
  const w = Math.max(2, Math.abs(x2 - x1));
  const h = Math.max(2, Math.abs(y2 - y1));
  const sw = Math.max(1.5, stroke.widthMm * 2.8);
  const common = {
    fill: 'none',
    stroke: stroke.color,
    strokeWidth: sw,
    strokeOpacity: stroke.opacity,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
  };

  const arrowHead = (fromX: number, fromY: number, toX: number, toY: number) => {
    const angle = Math.atan2(toY - fromY, toX - fromX);
    const len = Math.max(10, sw * 4.2);
    const p1x = toX - len * Math.cos(angle - Math.PI / 6);
    const p1y = toY - len * Math.sin(angle - Math.PI / 6);
    const p2x = toX - len * Math.cos(angle + Math.PI / 6);
    const p2y = toY - len * Math.sin(angle + Math.PI / 6);
    return `${p1x.toFixed(1)},${p1y.toFixed(1)} ${toX.toFixed(1)},${toY.toFixed(1)} ${p2x.toFixed(1)},${p2y.toFixed(1)}`;
  };

  switch (stroke.shape) {
    case 'line':
      return <line x1={x1} y1={y1} x2={x2} y2={y2} {...common} />;
    case 'arrow':
      return (
        <g>
          <line x1={x1} y1={y1} x2={x2} y2={y2} {...common} />
          <polyline points={arrowHead(x1, y1, x2, y2)} {...common} />
        </g>
      );
    case 'double-arrow':
      return (
        <g>
          <line x1={x1} y1={y1} x2={x2} y2={y2} {...common} />
          <polyline points={arrowHead(x1, y1, x2, y2)} {...common} />
          <polyline points={arrowHead(x2, y2, x1, y1)} {...common} />
        </g>
      );
    case 'rect':
      return <rect x={minX} y={minY} width={w} height={h} rx={4} {...common} />;
    case 'ellipse':
      return <ellipse cx={minX + w / 2} cy={minY + h / 2} rx={w / 2} ry={h / 2} {...common} />;
    case 'triangle':
      return (
        <polygon
          points={`${minX + w / 2},${minY} ${minX + w},${minY + h} ${minX},${minY + h}`}
          {...common}
        />
      );
    case 'right-triangle':
      return (
        <polygon
          points={`${minX},${minY} ${minX},${minY + h} ${minX + w},${minY + h}`}
          {...common}
        />
      );
    case 'parallelogram': {
      const skew = w * 0.22;
      return (
        <polygon
          points={`${minX + skew},${minY} ${minX + w},${minY} ${minX + w - skew},${minY + h} ${minX},${minY + h}`}
          {...common}
        />
      );
    }
    case 'pentagon': {
      const cx = minX + w / 2;
      const cy = minY + h / 2;
      const rx = w / 2;
      const ry = h / 2;
      const pts = Array.from({ length: 5 }, (_, i) => {
        const a = -Math.PI / 2 + (i * 2 * Math.PI) / 5;
        return `${(cx + rx * Math.cos(a)).toFixed(1)},${(cy + ry * Math.sin(a)).toFixed(1)}`;
      }).join(' ');
      return <polygon points={pts} {...common} />;
    }
    case 'star': {
      const cx = minX + w / 2;
      const cy = minY + h / 2;
      const rx = w / 2;
      const ry = h / 2;
      const pts = Array.from({ length: 10 }, (_, i) => {
        const a = -Math.PI / 2 + (i * Math.PI) / 5;
        const rMul = i % 2 === 0 ? 1 : 0.42;
        return `${(cx + rx * rMul * Math.cos(a)).toFixed(1)},${(cy + ry * rMul * Math.sin(a)).toFixed(1)}`;
      }).join(' ');
      return <polygon points={pts} {...common} />;
    }
    default:
      return <line x1={x1} y1={y1} x2={x2} y2={y2} {...common} />;
  }
}
