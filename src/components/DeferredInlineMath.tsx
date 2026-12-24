import { lazy, memo, Suspense } from 'react';
import { mayContainMath } from '@/utils/mathText';

const RichTitle = lazy(() => import('./MathMarkdown').then(m => ({ default: m.InlineMath })));

const RichText = lazy(() => import('./MathMarkdown').then(m => ({ default: m.MathText })));

// Formerly plain labels must not acquire Markdown links inside buttons or dialogs.
export const MathText = memo(function MathText({ text }: { text: string }) {
  if (!mayContainMath(text)) return text;
  return <Suspense fallback={text}><RichText text={text} /></Suspense>;
});

// The shell, navigation and composer mostly show plain labels. Preserve the
// same span and let React escape them without loading the formula engine.
export const InlineMath = memo(function InlineMath({ text }: { text: string }) {
  const plain = <span className="prose-math break-words">{text}</span>;
  if (!mayContainMath(text) && !/[`*~\[]/.test(text)) return plain;
  return <Suspense fallback={plain}><RichTitle text={text} /></Suspense>;
});
