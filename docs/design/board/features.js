// The features on the board: one entry each. Add a feature by adding an entry; nothing else changes.
// label: the need it answers, shown on its jack (the name goes small under it).
// needs: the words people use when they need it (matched against what they type).
window.PLUGBOARD = {
  repo: 'Dhana009/plugboard',
  features: [
    {
      id: 'plugboard', label: 'One panel for it all', name: 'plugboard hub', repo: 'Dhana009/plugboard', market: 'plugboard', plugin: 'mods-hub',
      line: 'One panel for every feature: what needs you, quick settings, recent notices.',
      does: ['/hub opens one panel beside your chat', 'every feature you plug in gets its settings there, one press each', 'problems show as cards with their fix'],
      needs: ['panel', 'dashboard', 'one place', 'settings', 'switches', 'notifications', 'notices', 'phone', 'away', 'silent', 'hub', 'everything', 'overview', 'status'],
    },
    {
      id: 'onsamepage', label: 'Clear replies', name: 'onsamepage', repo: 'Dhana009/onsamepage', market: 'onsamepage', plugin: 'onsamepage', isPrivate: true,
      line: 'You and Claude on the same page, every reply.',
      does: ['you set how long and how deep replies are, and the style of explaining', 'every reply says what kind it is and what it needs from you', 'marks on replies so you know Claude understood'],
      needs: ['shorter replies', 'short', 'replies', 'reply', 'explain', 'explaining', 'understand', 'persona', 'style', 'depth', 'tone', 'clear', 'confusing', 'what do you need', 'same page'],
    },
    {
      id: 'say-it-once', label: 'Stops forgetting', name: 'say-it-once', repo: 'Dhana009/say-it-once', market: 'say-it-once', plugin: 'say-it-once',
      line: 'Claude stops forgetting what you agreed when a long chat is compacted.',
      does: ['at 50% full Claude picks a safe moment to write a handoff', 'hard stop at 70%: the handoff is written', 'after compaction it reloads the handoff, nothing agreed is lost'],
      needs: ['forget', 'forgets', 'forgot', 'remember', 'memory', 'compact', 'compaction', 'context', 'long chat', 'handoff', 'agreed', 'repeat myself', 'lost'],
    },
    {
      id: 'unfold', label: 'Finds your notes', name: 'unfold', repo: 'Dhana009/unfold', market: 'unfold', plugin: 'unfold',
      line: 'A knowledge bank of one-idea files that agents read through a map first.',
      does: ['turn your notes into one-idea files with sources', 'agents read a short map, then open only the file they need', 'answers say where each idea came from and how much to trust it'],
      needs: ['notes', 'knowledge', 'bank', 'find', 'search', 'docs', 'documentation', 'ideas', 'learn', 'study', 'sources', 'wiki', 'my notes'],
    },
    {
      id: 'truescribe', label: 'Writes to standard', name: 'truescribe', repo: 'Dhana009/truescribe', market: 'truescribe', plugin: 'truescribe',
      line: 'Document standards agents follow every time, checked until they meet them.',
      does: ['decision records in MADR 4.0.0', 'design documents and characters for agents', 'a check sends a document back until it meets its standard'],
      needs: ['decision', 'decision record', 'adr', 'design doc', 'document', 'write', 'writing', 'template', 'standard', 'format', 'character', 'persona doc', 'review'],
    },
  ],
}
