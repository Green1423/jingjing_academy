import { lazy, memo, Suspense } from 'react';

const RichTitle = lazy(() => import('./MathMarkdown').then(m => ({ default: m.InlineMath })));

// The shell, navigation and composer mostly show plain labels. Preserve the
// same span and let React escape them without loading the formula engine.
export const InlineMath = memo(function InlineMath({ text }: { text: string }) {
  const plain = <span className="prose-math break-words">{text}</span>;
  if (!/[$\\`*~\[]/.test(text)) return plain;
  return <Suspense fallback={plain}><RichTitle text={text} /></Suspense>;
});
