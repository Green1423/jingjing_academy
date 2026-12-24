export type AlgebraInputResult<T> =
  | { ok: true; objects: T[]; primaryId: string; message: string }
  | { ok: false; error: string };

/** A parameter created implicitly gets its first row when the user actually defines it. */
export function mergeAlgebraObjects<T extends { id: string; kind: string; algebraInput?: string }>(
  current: T[], changes: T[],
): T[] {
  const pending = new Map(changes.map(o => [o.id, o]));
  const merged: T[] = [];
  for (const obj of current) {
    const update = pending.get(obj.id);
    if (!obj.algebraInput && update?.algebraInput && (obj.kind === 'slider' || obj.kind === 'slider3d')) continue;
    merged.push(update ?? obj);
    pending.delete(obj.id);
  }
  return merged.concat([...pending.values()]);
}

/** One submitted definition belongs to its primary object, never to generated geometry or parameters. */
export function finishAlgebraInput<T extends { id: string }>(
  raw: string,
  result: AlgebraInputResult<T>,
  sliders: (T & { name: string })[],
): AlgebraInputResult<T> {
  if (!result.ok || !result.objects.length) return result;
  const objects = result.objects.map(obj => obj.id === result.primaryId ? { ...obj, algebraInput: raw.trim() } : obj);
  if (!sliders.length) return { ...result, objects };
  return {
    ...result,
    objects: [...sliders, ...objects],
    message: result.message + ' · 已自动添加参数滑动条：' + sliders.map(s => s.name).join('、'),
  };
}
