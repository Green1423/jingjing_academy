import { useCallback, useEffect, useRef, useState, type SetStateAction } from 'react';

/** Submitting a definition highlights its geometry without opening the property editor. */
export function useAlgebraSelection() {
  const [selectedId, select] = useState<string | null>(null);
  const [showProperties, setShowProperties] = useState(false);
  const pending = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(pending.current), []);
  const setSelectedId = useCallback((id: SetStateAction<string | null>) => {
    window.clearTimeout(pending.current);
    select(id);
    // Functional updates only clear a deleted selection. They must not open an unrelated editor.
    if (typeof id !== 'function') setShowProperties(id !== null);
  }, []);
  const highlightInput = useCallback((id: string) => {
    window.clearTimeout(pending.current);
    select(id);
    setShowProperties(false);
  }, []);
  // Keep the hit target under the pointer until the second click. Opening the
  // inspector immediately can cover the bottom half of a long list.
  const selectEditableRow = useCallback((id: string) => {
    window.clearTimeout(pending.current);
    select(id);
    pending.current = window.setTimeout(() => setShowProperties(true), 400);
  }, []);
  return { selectedId, setSelectedId, highlightInput, selectEditableRow, showProperties };
}
