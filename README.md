# PagerGhost

**MODEL PG-1990 · ALPHANUMERIC RESURRECTION CONSOLE**

PagerGhost resurrects the 1990s hospital alphanumeric pager as an AI clinical
triage console. The screen, the chirp, and the interaction model are the
pager; the brain is a deterministic offline triage engine emitting structured
SBAR briefs.

## Live Demo

**[Launch PagerGhost Live on Vercel](https://pagerghost.vercel.app)**

### 60-Second Judge Walkthrough

1. **Clinical Scenarios & Piezo Chirp:** Click **`CODE STROKE`** under **SCENARIOS** to trigger a `P1-STAT` dual-tone square-wave buzzer chirp and deliver an unread alert (`NEW MSG`).
2. **Structured SBAR Triage:** Click **`READ`** to open the expanded clinical brief (**`SITU`**, **`BKGD`**, **`ASMT`**, **`RCMD`**), use **`NEXT`** to page through sections, and click **`READ`** again (or press **`Escape`**) to return to the inbox list.
3. **RF Dead-Zone Offline Priority Queue:** Toggle **`RF LIVE`** to **`OFF`**, queue **`ROUTINE LAB`** (`P3`) followed by **`SEPTIC SHOCK`** (`P1`), observe **`QUEUED: 2`** on the RF panel, then toggle **`RF LIVE`** back **`ON`** to see `P1-STAT` drain ahead of `P3-ROUTINE`.
4. **POCSAG `BCH(31,21)` Self-Healing Inspector:** Click **`INSPECT`** on the pager chassis to view raw 32-bit binary/hex codewords, then toggle **`1-BIT REPAIR`** (`REPAIRED`) versus **`2-BIT CORRUPT`** (`CORRUPTED`).

### Spec-Driven Architecture & Verification

- **`.kiro/` Specifications:** Built end-to-end from structured requirements, design architecture, and implementation tasks inside `.kiro/`.
- **Automated Test Suite:** **167 passing unit, property-based (`fast-check`), and integration tests** (`npx vitest --run`) verifying `BCH(31,21)` single-bit syndrome repair, SBAR triage determinism, and UI interactions.
- 
## Module Layout

```
src/
  protocol/
    constants.ts        # shared POCSAG constants (leaf module)
    pocsag.ts          # core 32-bit codeword math (BCH(31,21) + parity) + re-exports
    packing.ts         # 7-bit ASCII → 20-bit chunk packing
    encode.ts          # encodeMessage: preamble + sync + address + message words
    decode.ts          # decodeFrame, syndrome table, single-bit repair
  triage/
    sbarEngine.ts      # deterministic offline SBAR shorthand parsing + tier assignment
  storage/
    offlineQueue.ts    # three-tier FIFO buffer, priority drain, dedup (500-frame bounded)
  audio/
    piezoSynth.ts      # Web Audio dual-tone piezo chirp synth (sole AudioContext owner)
  store/
    pagerStore.tsx     # useReducer state, React context, PagerProvider, usePager() hook
  components/          # React pager UI (see below)
  tests/               # unit + property-based tests per module
```

Property-based tests (fast-check, 100+ runs each, in `src/tests/`):

- `pocsag.pbt…` — see `pocsagRoundtrip.pbt.test.ts` (Property 1:
  encode→decode round trip), `pocsagRepair.pbt.test.ts` (Property 2:
  any single flipped bit 0..31 is repaired, `repairedBitIndex` matches),
  `pocsagCorruption.pbt.test.ts` (Property 3: any two flipped bits
  → `corrupted: true`, no correction attempted).

## Protocol Layer

`src/protocol/pocsag.ts` builds POCSAG codewords as pure functions:

- 32-bit layout: bit 31 message flag, bits 30..11 data, bits 10..1 the
  BCH(31,21) check bits (generator polynomial `0x769`), bit 0 even parity.
- Constants: `PREAMBLE_BITS` (576), `PREAMBLE_PATTERN` (`0b10101010`),
  `SYNC_CODEWORD` (`0x7CD215D8`), `BCH_GENERATOR` (`0x769`).
- Sanity tests live in `src/tests/pocsag.test.ts` and assert syndrome-0,
  even-parity, and field round-trip invariants.

`encodeMessage(message, address)` builds the full frame: 18× `0xAAAAAAAA`
preamble words (576 bits), sync `0x7CD215D8`, one flag-0 address codeword,
one flag-1 message codeword per 20-bit payload chunk, and a trailing idle
word. Empty or whitespace-only pages are rejected (`EMPTY MESSAGE`).
Message IDs are `msg-<counter>-<random-hex>`. Non-ASCII chars are masked
to 7 bits. Encoding tests: `src/tests/pocsagEncode.test.ts`.

`decodeFrame(codewords, messageId?)` reverses it: skips the preamble and
sync, reads the address codeword, then reassembles 7-bit characters from
the 20-bit payloads of flag-1 message codewords up to the idle terminator.
A 31-entry syndrome table maps every single-bit BCH error to its position;
`repairCodeword()` flips the identified bit, and a zero-syndrome parity
break is healed as a lone bit-0 flip. Words with two or more flipped bits
are reported `corrupted: true` and their payload is discarded. Decoding
tests: `src/tests/pocsagDecode.test.ts`.

## Triage Engine

`src/triage/sbarEngine.ts` is a pure, deterministic, fully offline shorthand parser.
Zero network calls, zero API keys, no `Date.now()`. Same input always produces the same output.

`parseShorthand(text): ParsedShorthand` tokenises uppercase clinical pager shorthand
and extracts:

- **Keywords** — STAT / 911 / CODE trigger immediate P1-STAT.
- **Location** — `BED <loc>` (e.g. `BED 4B`).
- **Vitals** — `BP <sys>/<dia>`, `HR <n>`, `SPO2 <n>%`. Compact forms (`HR148`) also accepted.
- **Labs** — `K+ <val>`, `TROPO+`, `LACTATE <val>`, `NIHSS <n>`.
- **Unknown tokens** — kept verbatim, never discarded.

Severity rules (fixed priority order, first match wins):

| Tier | Triggers |
|------|-----------|
| P1-STAT | STAT / 911 / CODE keyword; HR > 130 or < 50; SPO2 < 90%; systolic BP < 90; K+ > 6.0; NIHSS ≥ 10; LACTATE ≥ 4.0; TROPO+ |
| P2-URGENT | HR 100–130; K+ 5.5–6.0; SPO2 90–92%; NIHSS 1–9 |
| P3-ROUTINE | everything else |

`triage(text): SbarBrief` calls `parseShorthand` and fills a four-part SBAR brief — all
parts guaranteed non-empty:

- **Situation** — location + highest-priority finding; unknown tokens verbatim.
- **Background** — full vitals and labs summary.
- **Assessment** — severity tier + clinical interpretation of each abnormal value.
- **Recommendation** — tier-keyed action (P1: respond immediately; P2: review within 15 min; P3: routine follow-up).

Property test (`tests/triage/determinism.spec.ts`, 100 runs): double-parsing any printable
ASCII string yields bit-identical severity and brief; severity is exactly one of the three
tiers; all four parts non-empty; parsed vitals/labs appear in the brief.

Example tests (`tests/triage/examples.spec.ts`): Code Stroke → P1-STAT with MAJOR STROKE DEFICIT;
Hyperkalemia Alert → P1-STAT with CRITICAL HYPERKALEMIA; Post-Op Septic Shock → P1-STAT with
LACTIC ACIDOSIS; Routine Lab Check → P3-ROUTINE.

## Piezo Synth

`src/audio/piezoSynth.ts` is the only module that ever touches `AudioContext`.
All component code calls `playChirp` — never the raw API.

`playChirp(tier, ctx?)` fires two square-wave `OscillatorNode`s through a shared
`GainNode` with a ~180 ms attack/decay envelope (10 ms ramp-up, 170 ms decay to
silence). Frequency pairs by tier:

| Tier | Low (Hz) | High (Hz) |
|------|----------|-----------|
| P1-STAT | 1400 | 2100 |
| P2-URGENT | 1100 | 1650 |
| P3-ROUTINE | 900 | 1350 |

An optional `ctx` argument overrides the lazily cached module-level `AudioContext`
(useful in tests). If the context is suspended, `resume()` is awaited before
playback; a rejection is swallowed silently — no unhandled promise rejections.
`setMuted(true)` suppresses all chirps until toggled back.

Unit tests (`tests/audio/piezoSynth.spec.ts`) mock `AudioContext` / `OscillatorNode`
/ `GainNode` and assert frequency pairs per tier, correct oscillator count, mute
suppression, suspended-context resume, and silent failure on `resume()` rejection.

## State Management

`src/store/pagerStore.tsx` owns the single `useReducer`-based store that drives
all UI state. It is the only place the OfflineQueue singleton and the
`deliveredIds` set live; pure logic modules are never imported from components
in reverse.

**State fields:**

| Field | Type | Meaning |
|---|---|---|
| `messages` | `UiMessage[]` | Delivered pages with triage results, decoded frames, read/ack/escalated flags |
| `activeMessageIndex` | `number` | Which message the LCD is currently showing |
| `rfOnline` | `boolean` | RF connectivity — false = basement dead zone |
| `backlight` | `boolean` | EL-green backlight toggle |
| `muted` | `boolean` | Audio suppression |
| `currentScreen` | `'list' \| 'detail' \| 'inspector'` | LCD screen mode |

**Actions:** `DELIVER_MESSAGE`, `READ`, `ACK`, `NEXT`, `ESCALATE`,
`TOGGLE_RF`, `TOGGLE_BACKLIGHT`, `TOGGLE_MUTE`, `SET_SCREEN`.

The reducer is **pure** — no side effects. Audio chirps fire in a `useEffect`
watching `messages` length; RF-restore drain fires in a `useEffect` watching
`rfOnline`. Both effects live in `PagerProvider`.

When RF toggles from dead zone to live, the Provider calls
`queue.drain(deliveredIds)`, re-triages each buffered frame, and dispatches
`DELIVER_MESSAGE` for every recovered page — strict P1 > P2 > P3 order,
FIFO within tier, no duplicates.

`PagerApp` in `src/App.tsx` wraps a `PagerErrorBoundary` around the LCD area;
any render error surfaces as `** SYS ERROR ** / RESTART REQUIRED` in
dot-matrix LCD style rather than a blank white crash.

## Pager UI Components

`src/components/` contains the full hardware simulation skin. All styling uses CSS custom properties from `pager.css`; no inline colour values.

| Component | Responsibility |
|---|---|
| `PagerBody` | Translucent-slate chassis, recessed LCD panel, button grid, brand header (PagerGhost PG-2600). Store-agnostic. |
| `DotMatrixLcd` | Uppercase dot-matrix LCD rendering. Three screens: `list` (message summaries with severity badges), `detail` (paginated SBAR brief — PG 1/N navigation via arrow keys), `inspector` (renders `BitstreamInspector`). Wrapped in `Backlight`. |
| `Backlight` | EL-green overlay driven by `state.backlight`. Fades in/out via CSS transition. Never blocks LCD pointer events. |
| `PagerButton` | Tactile button with pressed/released CSS states (translateY + box-shadow). Keyboard-operable (Enter/Space). Active-state indicator dot for MUTE. Variants: `default`, `danger` (ESCALATE), `mute`. |
| `ScenarioLibrary` | One-click scenario buttons: Code Stroke, Hyperkalemia Alert, Post-Op Septic Shock, Routine Lab Check. |
| `CustomInput` | Shorthand text field + SEND. Rejects empty/whitespace submissions. |
| `RfToggle` | "Basement RF Dead-Zone" toggle — sets `rfOnline` false/true; store drains queue on restore. |
| `BitstreamInspector` | Live 32-bit codeword view (binary + hex). Noise modes: 0-bit clean, 1-bit self-healing (BCH repair shown), 2-bit corrupt (rejection shown). Preamble and sync words filtered from display. |

### UI Component Tests

`tests/components/*.spec.tsx` — written with `@testing-library/react` and Vitest:

- **`PagerBody.spec.tsx`** — chassis roles, brand/model text, lcdContent/buttonContent slot rendering, className prop.
- **`Backlight.spec.tsx`** — `backlight__overlay--on`/`--off` classes and `data-backlight` attribute toggle via `TOGGLE_BACKLIGHT` dispatch.
- **`PagerButton.spec.tsx`** — label rendering, released/pressed states, click and Enter/Space keyboard activation, disabled blocking, active indicator, variant classes, ariaLabel override.
- **`DotMatrixLcd.spec.tsx`** — empty-state text, list screen with messages, detail screen (SBAR labels, page indicator) after READ, keyboard navigation.
- **`BitstreamInspector.spec.tsx`** — empty state, 0-bit clean display (binary/hex format, CLEAN badge, filtered preamble/sync), 1-bit repair (REPAIRED BIT N badge, row class), 2-bit corruption (CORRUPTED badge, row class), noise mode selector accessibility.

## Commands

- `npm install` — install dependencies
- `npm run dev` — start the Vite dev server
- `npm run build` — type-check and build
- `npm test` — run the test suite once (`vitest --run`, never watch mode)

## Status

- [x] Project scaffold
- [x] POCSAG codeword layout, BCH(31,21) check bits, even parity
- [x] 7-bit ASCII packing and `encodeMessage`
- [x] Decoding, syndrome table, `repairCodeword()`
- [x] Property-based tests (round trip, self-healing, rejection)
- [x] Codec checkpoint: 27/27 tests + strict type-check pass
- [x] Triage engine — shorthand grammar, severity tiers, SBAR brief generation
- [x] Property-based test: deterministic triage (Property 4)
- [x] Example-based tests: Code Stroke → P1, Hyperkalemia → P1, Septic Shock → P1, Routine Labs → P3
- [x] Triage engine checkpoint: static verification pass
- [x] Offline queue (priority drain, deduplication, bounded 500-frame buffer)
- [x] Piezo synth — dual-tone chirps per severity tier, autoplay-safe, unit tested
- [x] State management — `useReducer` store, React context, `PagerProvider`, `usePager()`, `PagerErrorBoundary`
- [x] Pager UI components — `PagerBody`, `DotMatrixLcd`, `Backlight`, `PagerButton`, `ScenarioLibrary`, `CustomInput`, `RfToggle`, `BitstreamInspector`
- [x] UI component tests — `tests/components/*.spec.tsx` covering all pager UI components
- [x] End-to-end wiring — full pipeline live: scenario/custom input → triage → codec → LCD SBAR + chirp + bitstream inspector
- [x] Integration tests — `tests/integration/e2e.spec.tsx` (scenario pipeline, RF dead-zone drain)

*No pages are lost. Please stand by.*
