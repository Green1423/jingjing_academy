import { sanitizeSvgIllustration } from '@/utils/svgSanitize';
import type { FlashcardItem } from '@/types/models';
import { FLASHCARD_VISUAL_COLORS, flashcardGradientStops } from '@/theme/palette';

interface FlashcardVisualProps {
  card: FlashcardItem;
}

/** Deterministic fallback SVG illustration when a card doesn't supply custom image/SVG */
export function FlashcardVisual({ card }: FlashcardVisualProps) {
  if (card.imageUrl) {
    return (
      <img
        src={card.imageUrl}
        alt={card.term}
        className="w-full h-full object-cover rounded-2xl"
        draggable={false}
      />
    );
  }
  if (card.illustrationSvg) {
    const safeSvg = sanitizeSvgIllustration(card.illustrationSvg);
    if (safeSvg) {
      return (
        <div
          className="w-full h-full flex items-center justify-center rounded-2xl overflow-hidden bg-gradient-to-br from-jj-midnight-2 to-jj-abyss p-2 [&>svg]:w-full [&>svg]:h-full [&>svg]:max-h-[170px]"
          dangerouslySetInnerHTML={{ __html: safeSvg }}
        />
      );
    }
  }
  const hue =
    Math.abs(
      card.term.split('').reduce((acc, ch) => acc * 31 + ch.charCodeAt(0), 7),
    ) % 360;
  const initials = card.term.slice(0, 2).toUpperCase();
  const [gradientStart, gradientEnd] = flashcardGradientStops(hue);
  return (
    <svg
      viewBox="0 0 240 140"
      className="w-full h-full rounded-2xl"
      role="img"
      aria-label={card.term}
    >
      <defs>
        <linearGradient id={`fcg-${card.id}`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor={gradientStart} />
          <stop offset="100%" stopColor={gradientEnd} />
        </linearGradient>
      </defs>
      <rect width="240" height="140" rx="16" fill={`url(#fcg-${card.id})`} />
      <circle cx="198" cy="28" r="42" fill={FLASHCARD_VISUAL_COLORS.bubbleStrong} />
      <circle cx="38" cy="118" r="34" fill={FLASHCARD_VISUAL_COLORS.bubbleSoft} />
      <text
        x="120"
        y="68"
        textAnchor="middle"
        fill={FLASHCARD_VISUAL_COLORS.textPrimary}
        fontSize="36"
        fontWeight="700"
        fontFamily="system-ui, sans-serif"
      >
        {initials}
      </text>
      <text
        x="120"
        y="102"
        textAnchor="middle"
        fill={FLASHCARD_VISUAL_COLORS.textSecondary}
        fontSize="12"
        fontFamily="system-ui, sans-serif"
      >
        {card.partOfSpeech ?? (card.tags[0] || '知识小卡')}
      </text>
    </svg>
  );
}
