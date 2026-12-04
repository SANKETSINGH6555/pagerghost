---
inclusion: always
---

# PagerGhost — Structure Steering

## Directory Architecture (enforced)

New code goes in the module that owns it. Do not create parallel layouts.

```
src/
  protocol/
    pocsag.ts          # pure 32-bit POCSAG codeword encoding (BCH(31,21) + parity)
  triage/
    sbarEngine.ts      # deterministic offline SBAR clinical shorthand parsing
  storage/
    offlineQueue.ts   # message queue / persistence (localStorage), offline-first
  audio/
    piezoSynth.ts      # Web Audio dual-tone piezo chirp synthesis (only AudioContext owner)
  components/          # React components (pager LCD, buttons, SBAR pager view)
  tests/               # unit + property-based tests (*.pbt.test.ts alongside)
```

## Rules

- `src/protocol`, `src/triage`, `src/storage` contain **zero React
  imports** — they are pure logic layers and must stay UI-free and
  side-effect-free.
- Components import from logic layers, never the reverse.
- `src/audio/piezoSynth.ts` is the ONLY module allowed to touch
  `AudioContext`.
- Test files for a module live in `src/tests/` named after the module:
  `pocsag.pbt.test.ts`, `sbarEngine.pbt.test.ts`, `offlineQueue.pbt.test.ts`.
- Public entry stays at repo root (`index.html`, `src/main.tsx`,
  `src/App.tsx`).
- Keep files focused: one responsibility per module; split before a file
  exceeds ~300 lines.
