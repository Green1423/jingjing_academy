/** Add sessions created by Rust to the live notebook without replacing local rows. */
export function mergeIncomingSessions<T extends { id: string }>(
  current: readonly T[] | undefined,
  incoming: readonly T[] | undefined,
  initialIds: ReadonlySet<string> = new Set(),
): T[] {
  const base = current ?? [];
  const seen = new Set(base.map((session) => session.id));
  const additions = (incoming ?? []).filter(({ id }) => {
    if (initialIds.has(id) || seen.has(id)) return false;
    seen.add(id);
    return true;
  });
  return additions.length > 0 ? [...base, ...additions] : [...base];
}
