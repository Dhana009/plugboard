// The OS job that runs `/relay collect` with no session open: a launchd agent on macOS, a systemd user timer on
// Linux, a Task Scheduler task on Windows, each named plugboard-relay-collect (docs/design/relay-inbox-v1.md, "Who
// collects"). The idea of a timer job that runs the collector every few minutes is second-nature's (its launchd
// collector, plugin/shares/launchd), DJ's own plugin; this file only builds the job's text and the commands, with
// no file or process of its own (register.tsx writes and runs them).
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
}

/**
 * What the job runs: a local command, with no model call (`total_cost_usd` 0) only while relay is loaded. With relay
 * removed, or its command not registered, `claude -p` sends this text to the model every run, so `/relay schedule off`
 * must come before removing relay (README, "Who reads a bot"). `--max-budget-usd` caps what one such run can spend.
 */
export const COMMAND_ARGS = ['-p', '--no-session-persistence', '--max-budget-usd', '0.05', '/relay collect'] as const

const xml = (text: string): string => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
/** A systemd value: quoted, with `%` (its specifiers) and `\\` and `"` escaped. */
const unit = (text: string): string => `"${text.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/%/g, '%%')}"`
const winPath = (path: string): string => path.replace(/\//g, '\\')

/** Where each system keeps the job's file. */
export function jobPaths(platform: Platform, home: string, dir: string): string[] {
  if (platform === 'macos') return [`${home}/Library/LaunchAgents/${JOB_NAME}.plist`]
  if (platform === 'linux') return [`${home}/.config/systemd/user/${JOB_NAME}.service`, `${home}/.config/systemd/user/${JOB_NAME}.timer`]
  return [`${dir}/${JOB_NAME}.cmd`, `${dir}/${JOB_NAME}.vbs`]
}

export function jobFor(input: JobInput): Job {
  const [first, second] = jobPaths(input.platform, input.home, input.dir)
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
      ...[input.claude, ...COMMAND_ARGS].map(arg => `    <string>${xml(arg)}</string>`),
      '  </array>',
      '  <key>EnvironmentVariables</key>',
      '  <dict>',
      `    <key>${COLLECT_ENV}</key><string>1</string>`,
      `    <key>PATH</key><string>${xml(input.path)}</string>`,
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
    return {
      files: [{ path: plist, text }],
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
      `WorkingDirectory=${unit(input.dir)}`,
      `ExecStart=${[input.claude, ...COMMAND_ARGS].map(unit).join(' ')}`,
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
    return {
      files: [{ path: first ?? '', text: service }, { path: second ?? '', text: timer }],
      on: [['systemctl', '--user', 'daemon-reload'], ['systemctl', '--user', 'enable', '--now', `${JOB_NAME}.timer`]],
      off: [['systemctl', '--user', 'disable', '--now', `${JOB_NAME}.timer`], ['systemctl', '--user', 'daemon-reload']],
    }
  }
  // Task Scheduler opens a console window for a .cmd every run; wscript (a windowless host) starts it hidden instead,
  // through a two-line .vbs whose Run asks for window style 0 (hidden). Checked as text only, not on a real Windows machine.
  const script = first ?? ''
  const hidden = second ?? ''
  const text = [
    '@echo off',
    `set ${COLLECT_ENV}=1`,
    `cd /d "${winPath(input.dir)}"`,
    `"${winPath(input.claude)}" ${COMMAND_ARGS.map(arg => `"${arg}"`).join(' ')} >NUL 2>>"${winPath(errors)}"`,
    '',
  ].join('\r\n')
  const vbs = [
    "' plugboard relay: runs the collect job with no window (Task Scheduler starts this file with wscript).",
    `CreateObject("WScript.Shell").Run """${winPath(script).replace(/"/g, '""')}""", 0, True`,
    '',
  ].join('\r\n')
  return {
    files: [{ path: script, text }, { path: hidden, text: vbs }],
    on: [['schtasks', '/Create', '/F', '/TN', JOB_NAME, '/SC', 'MINUTE', '/MO', String(seconds / 60), '/TR', `wscript.exe //B //Nologo "${winPath(hidden)}"`]],
    off: [['schtasks', '/Delete', '/F', '/TN', JOB_NAME]],
  }
}
