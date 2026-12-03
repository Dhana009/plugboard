import { expect, test } from 'claude-code/testing'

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
