// @vendored shared/paths.ts sha256:400bb07eec77 by scripts/sync-shared.mjs: edit the source, then run `node scripts/sync-shared.mjs`; never this copy.
// Paths on macOS, Linux and Windows, for the mods' own files. No file or process of their own: pure functions.
// Windows sets USERPROFILE and usually not HOME, and its paths use `\\` and drive letters; plugboard's rule is no
// dependency on one system, so every mod finds its home folder and names its project the same way here.

/** The variables a home folder is found from; a mod reads each by its literal name (`$.env.get('HOME')`, ...). */
export type HomeEnv = { HOME?: string; USERPROFILE?: string; HOMEDRIVE?: string; HOMEPATH?: string }

/**
 * The person's home folder: HOME, else USERPROFILE (Windows sets it, and usually not HOME), else HOMEDRIVE and
 * HOMEPATH. Backslashes become `/` (Windows takes both) and a trailing one is dropped, so paths join the same
 * everywhere. '' when none is set.
 */
export function homeOf(env: HomeEnv): string {
  const drive = (env.HOMEDRIVE ?? '').trim()
  const rest = (env.HOMEPATH ?? '').trim()
  const found = [env.HOME, env.USERPROFILE, drive !== '' && rest !== '' ? `${drive}${rest}` : ''].map(value => (value ?? '').trim()).find(value => value !== '') ?? ''
  return found.replace(/\\/g, '/').replace(/\/+$/, '')
}

/** A path with `/` only and no trailing one (`C:\\work\\shop\\` → `C:/work/shop`); `/` stays `/`. */
export const slashed = (path: string): string => path.replace(/\\/g, '/').replace(/(.)\/+$/, '$1')

/** The last part of a path, split on `/` or `\\` (`C:\\work\\shop` → `shop`); '' for a root. */
export function baseNameOf(path: string): string {
  const parts = slashed(path).split('/').filter(part => part !== '')
  const last = parts.at(-1) ?? ''
  return /^[A-Za-z]:$/.test(last) ? '' : last
}

/** A full path on any system: `/x`, `~`, `C:\\x` or `C:/x`, or a Windows share `\\\\host\\x`. */
export const isFullPath = (path: string): boolean => /^(\/|~|[A-Za-z]:[\\/]|\\\\)/.test(path)

/**
 * Whether `path` is `folder` or inside it, `/` and `\\` alike. Drive paths compare without case, as Windows does
 * (`c:\\Work\\shop\\src` is inside `C:/work/shop`); others with case.
 */
export function isInside(path: string, folder: string): boolean {
  const isDrive = /^[A-Za-z]:\//.test(slashed(folder))
  const fold = (text: string): string => (isDrive ? text.toLowerCase() : text)
  const inner = fold(slashed(path))
  const outer = fold(slashed(folder))
  return inner === outer || inner.startsWith(outer.endsWith('/') ? outer : `${outer}/`)
}
