import { useEffect, useState } from 'react';

export function useDiagramPreview<T>(value: T): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = window.setTimeout(() => setDebounced(value), 180);
    return () => window.clearTimeout(timer);
  }, [value]);
  return debounced;
}
