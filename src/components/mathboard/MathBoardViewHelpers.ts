import type { MathBoardObject, MathBoardPoint, MathBoardSpec } from '@/types/mathboard';
import type { MathBoardTool } from '@/utils/mathboard/engine';
import { makeMathBoardId } from '@/utils/mathboard/spec';

export const TWO_POINT_LABELS: Record<string, [string, string]> = {
  segment: ['起点', '终点'],
  line: ['第 1 个点', '第 2 个点'],
  ray: ['起点', '经过点'],
  vector: ['起点', '终点'],
  circle: ['圆心', '圆上一点'],
};

export function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

export function objectIdSet(spec: MathBoardSpec): Set<string> {
  return new Set(spec.objects.map((o) => o.id));
}

export function buildShapeObject(
  tool: MathBoardTool,
  from: string,
  to: string,
  spec: MathBoardSpec,
): MathBoardObject | null {
  const taken = objectIdSet(spec);
  switch (tool) {
    case 'segment':
      return { id: makeMathBoardId('segment', taken), kind: 'segment', from, to };
    case 'line':
      return { id: makeMathBoardId('line', taken), kind: 'line', from, to, color: 'secondary' };
    case 'ray':
      return { id: makeMathBoardId('ray', taken), kind: 'ray', from, to, color: 'tertiary' };
    case 'vector':
      return { id: makeMathBoardId('vector', taken), kind: 'vector', from, to, color: 'tertiary' };
    case 'circle':
      return { id: makeMathBoardId('circle', taken), kind: 'circle', center: from, through: to, color: 'secondary' };
    default:
      return null;
  }
}

export function downloadBlobUrl(filename: string, url: string, revoke = true): void {
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.rel = 'noopener';
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  a.remove();
  if (revoke) window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export function describePointConstruct(construct: NonNullable<MathBoardPoint['construct']>): string {
  switch (construct.type) {
    case 'midpoint':
      return `线段 ${construct.a}—${construct.b} 的中点`;
    case 'intersection':
      return `${construct.a} 与 ${construct.b} 的交点（序号 ${construct.index ?? 0}）`;
    case 'perpendicularFoot':
      return `点 ${construct.point} 到 ${construct.line} 的垂足`;
    case 'circumcenter':
      return `${construct.a}、${construct.b}、${construct.c} 的外心`;
    default:
      return '派生点';
  }
}
