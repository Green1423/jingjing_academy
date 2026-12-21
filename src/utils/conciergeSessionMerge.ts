/** Add sessions created by Rust to the live notebook without replacing local rows. */
export function mergeIncomingSessions<T extends { id: string }>(
  current: readonly T[] | undefined,
  incoming: readonly T[] | undefined,
): T[] {
  const base = current ?? [];
  const additions = (incoming ?? []).filter((candidate) => !base.some((existing) => existing.id === candidate.id));
  return additions.length > 0 ? [...base, ...additions] : [...base];
}
