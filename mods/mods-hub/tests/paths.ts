// Paths in the hub's tests, the same on macOS, Linux and Windows.
/**
 * The test engine hands an `fs.*` hook the path it resolved: on Windows `/home/me/x` arrives as `D:\\home\\me\\x` (or under
 * the working folder, if read as relative). A fake
 * file system keys its files by the path with `/` only and no drive letter, so a test finds `/home/me/x` on every
 * system (Windows CI found the fakes missing every file written there).
 */
export const norm = (path: string): string => {
  const slashed = path.replace(/\\/g, '/').replace(/^[A-Za-z]:(?=\/)/, '')
  // Seen as relative (no drive), the path may come with the working folder in front: cut back to the test's home.
  const at = slashed.indexOf('/home/me/')
  return at > 0 ? slashed.slice(at) : slashed
}

/** A Map of files keyed by `norm`ed paths, whichever spelling a hook or a test uses. */
export class PathMap<V> extends Map<string, V> {
  override get(path: string): V | undefined {
    return super.get(norm(path))
  }
  override has(path: string): boolean {
    return super.has(norm(path))
  }
  override set(path: string, value: V): this {
    return super.set(norm(path), value)
  }
  override delete(path: string): boolean {
    return super.delete(norm(path))
  }
}
