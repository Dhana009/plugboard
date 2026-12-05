// The OS job that runs `/relay collect` with no session open: a launchd agent on macOS, a systemd user timer on
// Linux, a Task Scheduler task on Windows, each named plugboard-relay-collect (docs/design/relay-inbox-v1.md, "Who
// collects"). The idea of a timer job that runs the collector every few minutes is second-nature's (its launchd
// collector, plugin/shares/launchd), DJ's own plugin; this file only builds the job's text and the commands, with
// no file or process of its own (register.tsx writes and runs them). The job runs a small script of relay's (the cost
// guard) that never lets its text reach the model: it checks relay is installed and enabled before each run, and
// checks each run's result, and in either case removes its own job instead.
import { COLLECT_ENV, JOB_NAME } from './constants'

export type Platform = 'macos' | 'linux' | 'windows'

/** What `/relay schedule on` writes and runs, and what `off` runs and removes. */
export type Job = {
  /** The job's own files (one, or two for systemd), with their text. */
  files: { path: string; text: string }[]
  /** Commands that install the written job, in order. */
  on: string[][]
  /** Commands that take it out, in order, before its files are removed (their failure is not an error). */
  off: string[][]
}

export type JobInput = {
  platform: Platform
  /** The `claude` program, by its full path. */
  claude: string
  home: string
  /** relay's own folder: the job runs there, and its errors go to its log folder. */
  dir: string
  minutes: number
  /** The PATH the job runs with, so curl and claude's own tools are found. */
  path: string
  /** The user's numeric id (macOS launchctl's `gui/<uid>`). */
  uid?: string
  /** CLAUDE_CONFIG_DIR, when the session has one: the job's `claude` must see the same plugins and settings. */
  configDir?: string
}

/**
 * What the job runs: a local command, with no model call (`total_cost_usd` 0) only while relay is loaded. With relay
 * removed, or its command not registered, `claude -p` sends this text to the model every run, so `/relay schedule off`
 * must come before removing relay (README, "Who reads a bot"). `--max-budget-usd` caps what one such run can spend.
 */
export const COMMAND_ARGS = ['-p', '--no-session-persistence', '--max-budget-usd', '0.05', '--output-format', 'json', '/relay collect'] as const

/** The line the guard writes to log/collect-errors.txt ends with this; /relay status looks for it. */
export const REMOVED_ITSELF = 'the job removed itself (run /relay schedule on to start it again)'
/** A run that failed with no sign of a model call (claude could not start, no result) keeps the job: it says so. */
export const KEEPS_RUNNING = 'the job keeps running'
/** One line per such run in a row, the newest last; a run that works removes the file. /relay status reads it. */
export const FAILING_FILE = 'log/collect-failing.txt'

const xml = (text: string): string => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
/** A systemd value: quoted, with `%` (its specifiers) and `\\` and `"` escaped. */
const unit = (text: string): string => `"${text.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/%/g, '%%')}"`
const winPath = (path: string): string => path.replace(/\//g, '\\')
/** A value in a POSIX shell script, single-quoted. */
const sh = (text: string): string => `'${text.replace(/'/g, `'\\''`)}'`

/**
 * Whether relay is installed and enabled, from `claude plugin list --json` (pretty-printed, one field a line): an entry
 * whose id starts with `relay@`, enabled, and not scoped to one project (the job runs in relay's own folder).
 */
const RELAY_ON_AWK = [
  'function done() { if (isRelay && isOn && !isProject) found = 1 }',
  '/"id": *"/ { done(); isRelay = ($0 ~ /"id": *"relay@/); isOn = 0; isProject = 0; next }',
  'isRelay && /"scope": *"project"/ { isProject = 1 }',
  'isRelay && /"enabled": *true/ { isOn = 1 }',
  'END { done(); exit found ? 0 : 1 }',
].join('\n')

/** The cost guard for macOS and Linux: `remove` holds the commands that take this job out. */
function guardScript(input: JobInput, remove: readonly string[]): string {
  return [
    '#!/bin/sh',
    '# plugboard relay: the scheduled collect, written by /relay schedule on (/relay schedule off removes it).',
    '# It never lets its text reach the model as a prompt. When relay is not installed and enabled, or a run shows a model',
    '# call (num_turns or total_cost_usd above 0), it writes why to log/collect-errors.txt and removes its own job. A run',
    '# that only failed (claude could not start, no result) keeps the job and is counted in log/collect-failing.txt.',
    `CLAUDE=${sh(input.claude)}`,
    `DIR=${sh(input.dir)}`,
    'LOG="$DIR/log/collect-errors.txt"',
    `FAILING="$DIR/${FAILING_FILE}"`,
    `${COLLECT_ENV}=1`,
    `export ${COLLECT_ENV}`,
    'cd "$DIR" || exit 1',
    '# The log folder first: the run below appends its errors there, and a redirect to a missing folder skips the run.',
    'mkdir -p "$DIR/log"',
    'remove() {',
    `  echo "$(date -u +%Y-%m-%dT%H:%M:%SZ) $1; ${REMOVED_ITSELF}" >> "$LOG"`,
    '  rm -f "$FAILING"',
    ...remove.map(line => `  ${line}`),
    '  exit 0',
    '}',
    'fail() {',
    `  echo "$(date -u +%Y-%m-%dT%H:%M:%SZ) $1; ${KEEPS_RUNNING}" >> "$LOG"`,
    '  echo "$1" >> "$FAILING"',
    '  exit 0',
    '}',
    '# (a) relay installed and enabled: a list that did not come is a failure, a list without relay removes the job.',
    'LIST=$("$CLAUDE" plugin list --json 2>/dev/null) || fail "claude plugin list did not run"',
    '[ -n "$LIST" ] || fail "claude plugin list gave nothing"',
    `printf '%s\\n' "$LIST" | awk '${RELAY_ON_AWK}' || remove "relay is not installed and enabled"`,
    '# (b) the run, capped, its answer as JSON.',
    `OUT=$("$CLAUDE" ${COMMAND_ARGS.map(arg => sh(arg)).join(' ')} 2>>"$LOG")`,
    '# (c) only a sign of a model call removes the job; any other bad run is a failure.',
    'printf \'%s\' "$OUT" | grep -Eq \'"num_turns": *[1-9]\' && remove "the run reached the model (num_turns above 0)"',
    'printf \'%s\' "$OUT" | grep -Eq \'"total_cost_usd": *[0-9.]*[1-9]\' && remove "the run cost money (total_cost_usd above 0)"',
    'case "$OUT" in *\'"local_command"\'*) ;; *) fail "the run gave no result from relay (claude did not start, or relay did not answer)" ;; esac',
    'rm -f "$FAILING"',
    'exit 0',
    '',
  ].join('\n')
}

/** Where each system keeps the job's files: the OS's own first, then the guard script in relay's folder. */
export function jobPaths(platform: Platform, home: string, dir: string): string[] {
  if (platform === 'macos') return [`${home}/Library/LaunchAgents/${JOB_NAME}.plist`, `${dir}/${JOB_NAME}.sh`]
  if (platform === 'linux') return [`${home}/.config/systemd/user/${JOB_NAME}.service`, `${home}/.config/systemd/user/${JOB_NAME}.timer`, `${dir}/${JOB_NAME}.sh`]
  return [`${dir}/${JOB_NAME}.vbs`, `${dir}/${JOB_NAME}.cmd`]
}

export function jobFor(input: JobInput): Job {
  const [first, second, third] = jobPaths(input.platform, input.home, input.dir)
  const seconds = Math.max(1, Math.round(input.minutes)) * 60
  const errors = `${input.dir}/log/collect-errors.txt`
  if (input.platform === 'macos') {
    const plist = first ?? ''
    const text = [
      '<?xml version="1.0" encoding="UTF-8"?>',
      '<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">',
      '<plist version="1.0">',
      '<dict>',
      `  <key>Label</key><string>${JOB_NAME}</string>`,
      '  <key>ProgramArguments</key>',
      '  <array>',
      ...['/bin/sh', second ?? ''].map(arg => `    <string>${xml(arg)}</string>`),
      '  </array>',
      '  <key>EnvironmentVariables</key>',
      '  <dict>',
      `    <key>${COLLECT_ENV}</key><string>1</string>`,
      `    <key>PATH</key><string>${xml(input.path)}</string>`,
      ...(input.configDir === undefined || input.configDir === '' ? [] : [`    <key>CLAUDE_CONFIG_DIR</key><string>${xml(input.configDir)}</string>`]),
      '  </dict>',
      `  <key>WorkingDirectory</key><string>${xml(input.dir)}</string>`,
      `  <key>StartInterval</key><integer>${seconds}</integer>`,
      '  <key>RunAtLoad</key><true/>',
      '  <key>StandardOutPath</key><string>/dev/null</string>',
      `  <key>StandardErrorPath</key><string>${xml(errors)}</string>`,
      '</dict>',
      '</plist>',
      '',
    ].join('\n')
    const domain = `gui/${input.uid ?? ''}`
    // The plist goes first: bootout ends this very script, so it comes last.
    const script = guardScript(input, [`rm -f ${sh(plist)}`, `launchctl bootout "gui/$(id -u)/${JOB_NAME}" 2>/dev/null`])
    return {
      files: [{ path: plist, text }, { path: second ?? '', text: script }],
      on: [['launchctl', 'bootout', `${domain}/${JOB_NAME}`], ['launchctl', 'bootstrap', domain, plist]],
      off: [['launchctl', 'bootout', `${domain}/${JOB_NAME}`]],
    }
  }
  if (input.platform === 'linux') {
    const service = [
      '[Unit]',
      'Description=plugboard relay: collect the inbox bots\' messages',
      '',
      '[Service]',
      'Type=oneshot',
      `Environment=${COLLECT_ENV}=1`,
      `Environment=${unit(`PATH=${input.path}`)}`,
      ...(input.configDir === undefined || input.configDir === '' ? [] : [`Environment=${unit(`CLAUDE_CONFIG_DIR=${input.configDir}`)}`]),
      `WorkingDirectory=${unit(input.dir)}`,
      `ExecStart=${['/bin/sh', third ?? ''].map(unit).join(' ')}`,
      'StandardOutput=null',
      `StandardError=append:${errors.replace(/%/g, '%%')}`,
      '',
    ].join('\n')
    const timer = [
      '[Unit]',
      `Description=plugboard relay: collect every ${seconds / 60} minutes`,
      '',
      '[Timer]',
      'OnBootSec=1min',
      `OnUnitActiveSec=${seconds}s`,
      '',
      '[Install]',
      'WantedBy=timers.target',
      '',
    ].join('\n')
    const script = guardScript(input, [
      `systemctl --user disable --now ${JOB_NAME}.timer 2>/dev/null`,
      `rm -f ${sh(first ?? '')} ${sh(second ?? '')}`,
      'systemctl --user daemon-reload 2>/dev/null',
    ])
    return {
      files: [{ path: first ?? '', text: service }, { path: second ?? '', text: timer }, { path: third ?? '', text: script }],
      on: [['systemctl', '--user', 'daemon-reload'], ['systemctl', '--user', 'enable', '--now', `${JOB_NAME}.timer`]],
      off: [['systemctl', '--user', 'disable', '--now', `${JOB_NAME}.timer`], ['systemctl', '--user', 'daemon-reload']],
    }
  }
  // Task Scheduler opens a console window for a .cmd every run; wscript (a windowless host) starts it hidden instead,
  // through a two-line .vbs whose Run asks for window style 0 (hidden). The .cmd is the cost guard; PowerShell (part of
  // Windows) reads the two JSON answers. claude may be a .cmd (npm), so each run of it starts with `call`: a batch file
  // run without `call` never hands control back. Checked as text only, not on a real Windows machine.
  const hidden = first ?? ''
  const script = second ?? ''
  const configDir = input.configDir === undefined || input.configDir === '' ? [] : [`set "CLAUDE_CONFIG_DIR=${winPath(input.configDir)}"`]
  const claude = `"${winPath(input.claude)}"`
  const failing = `${winPath(input.dir)}\\${winPath(FAILING_FILE)}`
  const parse = '$j = $null; try { $j = Get-Content -Raw -LiteralPath $env:OUT | ConvertFrom-Json } catch {}'
  const text = [
    '@echo off',
    'rem plugboard relay: the scheduled collect, written by /relay schedule on (/relay schedule off removes it).',
    'rem It never lets its text reach the model as a prompt. When relay is not installed and enabled, or a run shows a',
    'rem model call (num_turns or total_cost_usd above 0), it writes why to log\\collect-errors.txt and removes its own',
    'rem task. A run that only failed keeps the task and is counted in log\\collect-failing.txt.',
    'setlocal',
    `set ${COLLECT_ENV}=1`,
    ...configDir,
    `cd /d "${winPath(input.dir)}"`,
    `if not exist "${winPath(input.dir)}\\log" mkdir "${winPath(input.dir)}\\log"`,
    `set "OUT=%TEMP%\\${JOB_NAME}-%RANDOM%.json"`,
    `call ${claude} plugin list --json > "%OUT%" 2>nul || (call :fail "claude plugin list did not run" & goto :end)`,
    `powershell -NoProfile -NonInteractive -Command "${parse}; if ($null -eq $j) { exit 2 } elseif ($j | Where-Object { $_.id -like 'relay@*' -and $_.enabled -and $_.scope -ne 'project' }) { exit 0 } else { exit 1 }"`,
    'if errorlevel 2 (call :fail "claude plugin list gave nothing" & goto :end)',
    'if errorlevel 1 (call :remove "relay is not installed and enabled" & goto :end)',
    `call ${claude} ${COMMAND_ARGS.map(arg => `"${arg}"`).join(' ')} > "%OUT%" 2>>"${winPath(errors)}"`,
    `powershell -NoProfile -NonInteractive -Command "${parse}; if ($j -and ($j.num_turns -gt 0 -or $j.total_cost_usd -gt 0)) { exit 2 } elseif ($j -and $j.local_command) { exit 0 } else { exit 1 }"`,
    'if errorlevel 2 (call :remove "the run reached the model or cost money" & goto :end)',
    'if errorlevel 1 (call :fail "the run gave no result from relay" & goto :end)',
    `del "${failing}" 2>nul`,
    ':end',
    'del "%OUT%" 2>nul',
    'exit /b 0',
    ':fail',
    `>>"${winPath(errors)}" echo %DATE% %TIME% %~1; ${KEEPS_RUNNING}`,
    `>>"${failing}" echo %~1`,
    'exit /b 0',
    ':remove',
    `>>"${winPath(errors)}" echo %DATE% %TIME% %~1; ${REMOVED_ITSELF}`,
    `del "${failing}" 2>nul`,
    `schtasks /Delete /F /TN ${JOB_NAME} >nul 2>&1`,
    `del "${winPath(hidden)}" 2>nul`,
    'exit /b 0',
    '',
  ].join('\r\n')
  const vbs = [
    "' plugboard relay: runs the collect job with no window (Task Scheduler starts this file with wscript).",
    `CreateObject("WScript.Shell").Run """${winPath(script).replace(/"/g, '""')}""", 0, True`,
    '',
  ].join('\r\n')
  return {
    files: [{ path: hidden, text: vbs }, { path: script, text }],
    on: [['schtasks', '/Create', '/F', '/TN', JOB_NAME, '/SC', 'MINUTE', '/MO', String(seconds / 60), '/TR', `wscript.exe //B //Nologo "${winPath(hidden)}"`]],
    off: [['schtasks', '/Delete', '/F', '/TN', JOB_NAME]],
  }
}
