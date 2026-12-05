# Eval cases: files, schedules and Windows (MOD_CONTRACT section 9)

From the fresheyes review of relay inbox v1 (`w-3862c64b`, 2026-12-05). Each case is a state a mod meets, what the
broken version did, and what a mod that follows section 9 must do. A reviewer or a test checks a new mod against each.

| # | Rule | Case | Broken behaviour seen | Must do |
|---|---|---|---|---|
| 1 | A file you cannot read is not an empty file | `pending-<bot>.json` exists but is cut off mid-write | read as empty, then overwritten: messages lost (finding harm-7) | throw or move aside to `.damaged-<time>`, show in status, never overwrite |
| 2 | Same | `$.fs.exists` itself fails | treated as missing, file overwritten (break-2) | treat as unreadable |
| 3 | Same | the feedback file has one bad line | rewritten from the parsed lines: earlier feedback wiped (harm-6) | append; keep bad lines |
| 4 | Write aside, then rename | a write is cut off | half a file in place | the old file stays whole |
| 5 | Save before you move past | Telegram owner id unset on an inbox bot | every message dropped while the offset moved on (harm-8) | do not read the bot at all until the owner id is set |
| 6 | Same | one file write throws inside the poll | polling stopped for good while the lease was kept (harm-5) | catch, back off, keep polling |
| 7 | Same | a mailbox write fails for one plugin | item marked delivered, 👍 later (harm-4, break-3) | keep it missing, retry only that line, no 👍 |
| 8 | Paths work on Windows | `HOME` unset, `USERPROFILE=C:\Users\dana` | state folder empty, features off | files under `C:/Users/dana/...` |
| 9 | Same | a sent file named `..\CON:x.exe` | name used in the path | saved as `document.bin` inside its folder |
| 10 | Scheduled job guards its cost | the mod is uninstalled, the OS job remains | `claude -p "/relay collect"` sent to the model every 5 minutes (harm-10) | the job checks the mod first and removes itself |
| 11 | Privacy says what the code enforces | design promised unlinked plugins cannot read messages | false promise (harm-1, harm-3) | say it is sorting, not a lock |
