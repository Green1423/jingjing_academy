import { firstMediaFence } from '../../utils/diagram/kinds.ts';

export function slideMarkdownDiagramKind(markdown: string) {
  const kind = firstMediaFence(markdown)?.kind;
  return kind && kind !== 'mathboard' ? kind : null;
}

/** Math board snapshots need the same media layout as charts and Mermaid diagrams. */
export function slideMarkdownHasDiagram(markdown: string) {
  return firstMediaFence(markdown) !== null;
}
