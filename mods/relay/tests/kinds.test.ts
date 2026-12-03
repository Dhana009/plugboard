import { expect, test } from 'claude-code/testing'

import { label, pickTitle } from '../hooks/format'
import { waitNotice } from '../hooks/kinds'

// Guards: the owner's phone buzzes for every tool call, or for the same wait again and again, instead of once when
// Claude is really stuck on them; or a real wait sends nothing.
test('R21: one notice per wait, a permission prompt as "permission", any other wait as "question"', async () => {
  const prompt = waitNotice({ status: 'waiting', waitingFor: 'permission prompt' }, undefined)
  expect(prompt).toEqual({ now: 'permission prompt', tell: { kind: 'permission', detail: '' } })
  expect(waitNotice({ status: 'waiting', waitingFor: 'permission prompt' }, prompt.now)).toEqual({ now: 'permission prompt' })
  expect(waitNotice({ status: 'busy' }, prompt.now)).toEqual({ now: undefined })
  expect(waitNotice({ status: 'idle' }, undefined)).toEqual({ now: undefined })
  expect(waitNotice({ status: 'waiting', waitingFor: 'input needed' }, undefined).tell).toEqual({ kind: 'question', detail: '' })
  expect(waitNotice({ status: 'waiting', waitingFor: 'dialog open' }, 'permission prompt').tell).toEqual({ kind: 'question', detail: 'Open: dialog open' })
})

// Guards: with several chats running, the owner cannot tell which one a message came from.
test('R2: the label is [project · chat title], the person\'s own title before Claude\'s', async () => {
  const transcript = [
    '{"type":"ai-title","aiTitle":"Old title","sessionId":"s"}',
    '{"type":"user","message":"..."}',
    '{"type":"ai-title","aiTitle":"Relay \\"feedback\\" work","sessionId":"s"}',
  ].join('\n')
  expect(pickTitle(transcript)).toBe('Relay "feedback" work')
  expect(pickTitle(`${transcript}\n{"type":"custom-title","customTitle":"My chat","sessionId":"s"}`)).toBe('My chat')
  expect(pickTitle('{"type":"user"}')).toBeUndefined()
  expect(label({ project: 'relay-try', session: 's', title: 'My chat' })).toBe('[relay-try · My chat]')
  expect(label({ project: 'relay-try', session: 's' })).toBe('[relay-try]')
})
