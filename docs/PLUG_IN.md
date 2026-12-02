# Plug in from your own repository

**For:** the author (person or agent) of a Claude Code plugin that lives in its own repository, such as unfold or
truescribe, and wants to show up in plugboard's panel. **Owner:** Dhana009 · **Last checked:** 2026-12-02 against
mods-hub 1.2.1.

Your plugin keeps working on its own. With plugboard installed it also gets: its settings as one-press switches on the
panel's Home, its problems as cards with a fix button, a tab of its own if you want one, and notices that reach the
person's phone when they are away. The full checklist is [MOD_CONTRACT.md](MOD_CONTRACT.md); this page is the short
path for a plugin outside this repository.

## 1. Install plugboard

```
/plugin marketplace add Dhana009/plugboard
/plugin install mods-hub@plugboard
```

Then `/reload-plugins`, and `/hub` opens the panel. Keep these names exactly as they are: the plugin `mods-hub`, its
API `$.mods`, its panel id `claude-mods`.

## 2. Copy three files by hand

`scripts/sync-shared.mjs` copies only into plugins inside this repository (`mods/<name>/`). From your own repository,
copy from a checkout of plugboard:

| From plugboard | Into your plugin | Why |
|---|---|---|
| `shared/hub-client.ts`, the lines from `// #region hub-client` to `// #endregion hub-client` | the top level of your hooks file, with `import type { EngineInterface } from 'claude-code'` | the calls below; each falls back when plugboard is not installed. Paste, never import: the engine refuses a module that passes `$` to an imported function |
| `mods/mods-hub/types/index.d.ts` | `types/mods-hub.d.ts` | the types of `$.mods` |
| `shared/render-safe.ts` | `hooks/shared/render-safe.ts` | only if you draw a tab |

When plugboard changes these files, copy them again.

## 3. Say hello

Once, in `session.start`:

```ts
on('session.start', async ($, e, next) => {
  await hubHello($, { version: '1.0.0' })
  return next(e)
})
```

With a tab of your own: `hubHello($, { version: '1.0.0' }, { id: 'unfold', title: 'Unfold', order: 50, command: 'unfold' })`,
then draw it as [MOD_CONTRACT.md](MOD_CONTRACT.md) section 7 shows.

## 4. Your settings, on the panel, for free

Every field in your `plugin.json` `userConfig` shows on Home under your plugin's name as soon as you have said hello
(decision [0003](decisions/0003-hub-home-patch-at-the-desk.md)). Nothing else to write.

```json
"userConfig": {
  "replyShape": { "type": "string", "title": "Reply shape", "description": "How long replies are.", "options": ["Short", "Normal", "Long"], "default": "Short" },
  "marks": { "type": "boolean", "title": "Marks", "description": "A mark on each reply.", "default": true },
  "depth": { "type": "number", "title": "Depth", "description": "How deep to explain, 1 to 5.", "default": 3 }
}
```

| Field | On the panel |
|---|---|
| `boolean` | `[ Off ] [ On ]` |
| `string` with up to 3 `options` | one button each |
| `string` with more `options` | one button that steps through them |
| `number` | `[ − ] 3 [ + ]` |
| other `string` | its value and "change it in /config"; a name with token, secret, password, key, auth or webhook shows `••• set` |

Your plugin reads the values as it always does, from `register(on, options)`; a change on the panel reloads it with the
new value, as `/config` does.

## 5. Tell the person through plugboard

```ts
await hubNotify($, { level: 'error', title: 'Index failed', body: 'bank/notes: 3 files unreadable' })
```

Levels: `info`, `success`, `warning`, `error`, `critical` (breaks Silent and Night). An `error` or `critical` shows
on Home as a card for an hour, with **Open** when you have a tab. Without plugboard it is a toast.

## 6. Check

- `claude plugin validate .` passes.
- Your tests pass with plugboard installed and without it.
- `/hub` shows your plugin's name and settings on Home.

## Credit

plugboard is built on [claude-mods](https://github.com/Plagemes/claude-mods) by Plagemes (MIT). The files you copy in
step 2 are theirs, changed by plugboard where [CREDITS.md](../CREDITS.md) says: keep their copyright line with them.

If something here does not match what you see, the code wins: open an issue on https://github.com/Dhana009/plugboard.
