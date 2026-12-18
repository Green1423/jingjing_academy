/**
 * Random unique ids shared by 2D and 3D math-board objects. Domain modules map
 * their kind to a short prefix; collision retry / timestamp fallback lives here.
 */

function randomIdSuffix(): string {
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return crypto.randomUUID().replace(/-/g, '').slice(0, 8);
    }
  } catch {
    // fall through to Math.random on old/restricted runtimes
  }
  return Math.random().toString(36).slice(2, 10).padEnd(8, '0');
}

export function makeUniqueMathBoardId(prefix: string, taken?: Set<string>, maxAttempts = 20): string {
  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    const id = `${prefix}-${randomIdSuffix()}`;
    if (!taken || !taken.has(id)) return id;
  }
  return `${prefix}-${Date.now().toString(36)}${Math.floor(Math.random() * 1000)}`;
}
