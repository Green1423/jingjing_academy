import type { ReactNode } from 'react';
import type { InkShapeKind } from './inkTypes';

export const SHAPE_LIST: { id: InkShapeKind; label: string; icon: ReactNode }[] = [
  {
    id: 'line',
    label: '直线',
    icon: <svg viewBox="0 0 24 24" className="w-4 h-4"><line x1="4" y1="20" x2="20" y2="4" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /></svg>,
  },
  {
    id: 'arrow',
    label: '单箭头',
    icon: <svg viewBox="0 0 24 24" className="w-4 h-4"><line x1="4" y1="20" x2="19" y2="5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /><polyline points="11,5 19,5 19,13" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>,
  },
  {
    id: 'double-arrow',
    label: '双箭头',
    icon: <svg viewBox="0 0 24 24" className="w-4 h-4"><line x1="5" y1="19" x2="19" y2="5" stroke="currentColor" strokeWidth="2" /><polyline points="12,5 19,5 19,12" fill="none" stroke="currentColor" strokeWidth="2" /><polyline points="12,19 5,19 5,12" fill="none" stroke="currentColor" strokeWidth="2" /></svg>,
  },
  {
    id: 'right-triangle',
    label: '直角三角形',
    icon: <svg viewBox="0 0 24 24" className="w-4 h-4"><polygon points="5,4 5,20 20,20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" /></svg>,
  },
  {
    id: 'triangle',
    label: '三角形',
    icon: <svg viewBox="0 0 24 24" className="w-4 h-4"><polygon points="12,4 20,19 4,19" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" /></svg>,
  },
  {
    id: 'ellipse',
    label: '椭圆',
    icon: <svg viewBox="0 0 24 24" className="w-4 h-4"><ellipse cx="12" cy="12" rx="8.5" ry="5.5" fill="none" stroke="currentColor" strokeWidth="2" /></svg>,
  },
  {
    id: 'rect',
    label: '矩形',
    icon: <svg viewBox="0 0 24 24" className="w-4 h-4"><rect x="4" y="6" width="16" height="12" rx="1.5" fill="none" stroke="currentColor" strokeWidth="2" /></svg>,
  },
  {
    id: 'parallelogram',
    label: '平行四边形',
    icon: <svg viewBox="0 0 24 24" className="w-4 h-4"><polygon points="8,6 20,6 16,18 4,18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" /></svg>,
  },
  {
    id: 'pentagon',
    label: '五边形',
    icon: <svg viewBox="0 0 24 24" className="w-4 h-4"><polygon points="12,3 20,9.5 17,19 7,19 4,9.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" /></svg>,
  },
  {
    id: 'star',
    label: '五角星',
    icon: <svg viewBox="0 0 24 24" className="w-4 h-4"><polygon points="12,3 14.8,9 21,9.7 16.3,14 17.6,20.5 12,17.2 6.4,20.5 7.7,14 3,9.7 9.2,9" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" /></svg>,
  },
];
