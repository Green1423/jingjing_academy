import { useMemo, useState } from 'react';
import type { CanvasCard } from '@/types/models';

/** Toolbar search query + the set of matching card ids (title or markdown). */
export function useCanvasSearch(cards: CanvasCard[]) {
  const [searchQuery, setSearchQuery] = useState('');
  const searchMatches = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return new Set<string>();
    return new Set(
      cards
        .filter(
          (c) => c.title.toLowerCase().includes(q) || c.markdown.toLowerCase().includes(q),
        )
        .map((c) => c.id),
    );
  }, [cards, searchQuery]);

  return { searchQuery, setSearchQuery, searchMatches };
}
