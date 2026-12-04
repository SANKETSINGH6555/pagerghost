# Design Document

## Overview

PagerGhost is a browser-based simulation of a 1990s hospital medical pager that resurrects the POCSAG paging protocol. The application is a single-page web app built with TypeScript and React (bundled by Vite) that runs entirely client-side with zero backend and zero external API keys.

The system has five pure/logic modules and one presentation layer:

1. **Protocol Codec** (`src/protocol/pocsag.ts`) — POCSAG frame encoding/decoding with BCH(31,21) error correction.
2. **Triage Engine** (`src/triage/sbarEngine.ts`) — deterministic clinical shorthand parser producing severity tiers and SBAR briefs.
3. **Offline Queue** (`src/storage/offlineQueue.ts`) — RF dead-zone frame buffering with priority drain and deduplication.
4. **Piezo Synth** (`src/audio/piezoSynth.ts`) — Web Audio API dual-tone chirps per severity tier.
5. **Pager UI** (`src/components/`) — React component set rendering the period-accurate pager hardware simulation.

The core insight of the design: all correctness-critical behavior lives in pure, in-memory TypeScript functions that are testable with fast-check property-based tests, while the React layer is a thin state-driven renderer over that logic.

## Architecture

### Frontend Stack

- **Language**: TypeScript (strict mode).
- **Framework**: React 18 with function components and hooks.
- **Bundler/Dev server**: Vite.
- **Testing**: Vitest (run mode, `vitest --run`) with `fast-check` for property-based tests and `@testing-library/react` for component tests.
- **Styling**: Plain CSS (or CSS modules) with pixel-level control for the dot-matrix LCD and pager body; no heavyweight UI framework.

### High-Level Data Flow

```mermaid
flowchart LR
  subgraph Inputs
    SC[Scenario Library Buttons]
    CI[Custom Shorthand Input]
  end
  subgraph Core["Pure logic modules"]
    PC[Protocol Codec\nsrc/protocol/pocsag.ts]
    TE[Triage Engine\nsrc/triage/sbarEngine.ts]
    OQ[Offline Queue\nsrc/storage/offlineQueue.ts]
  end
  subgraph Presentation
    APP[App State\nReact context / useReducer]
    UI[Pager UI Components\nsrc/components/]
    PS[Audio\nsrc/audio/piezoSynth.ts]
    INSP[Bitstream & Noise Inspector]
  end

  SC -->|shorthand text| TE
  CI -->|shorthand text| TE
  TE -->|parsed message + severity| PC
  PC -->|POCSAG frame stream + Message ID| OQ
  PC -->|codewords| INSP
  OQ -->|delivered frames on drain| APP
  APP --> UI
  APP -->|severity tier| PS
  INSP -->|noise injection request| PC
  PC -->|repaired / corrupted codewords| INSP
```

**End-to-end pipeline for a page:**

1. Shorthand text originates from a scenario button, custom input, or scenario library.
2. The Triage Engine parses the shorthand into structured findings, assigns exactly one severity tier, and generates an SBAR brief.
3. The Protocol Codec encodes the message into a POCSAG batch stream (preamble + sync + address/data codewords), attaching a unique Message ID.
4. If the RF Dead-Zone toggle is on, frames are enqueued into the Offline Queue; otherwise they are delivered immediately to app state.
5. On reconnect, the Offline Queue drains by priority (P1 > P2 > P3, FIFO within tier, deduplicated by Message ID).
6. Delivered frames update React state; the Pager UI renders the message on the LCD, the Piezo Synth plays the severity chirp, and the Inspector shows the live bitstream.

### State Management

A single `useReducer`-based store in a React context owns:

- `messages`: delivered message list (with triage results and decoded frames).
- `read/ack` flags per message (READ, ACK, NEXT buttons).
- `rfOnline`: boolean RF connectivity state (dead-zone toggle).
- `backlight`: boolean EL-green backlight state.
- `muted`: boolean audio mute state (MUTE button).
- `currentScreen`: LCD screen state (message list, message detail, inspector).

All state transitions pass through the pure modules; the reducer only orchestrates. The Offline Queue is instantiated as a plain class held in a module-level singleton (it is pure with respect to its own internal buffer, so it can also be tested headlessly without React).

## Components and Interfaces

### Protocol Codec — `src/protocol/pocsag.ts`

```typescript
export const PREAMBLE_BITS = 576;
export const PREAMBLE_PATTERN = 0b10101010; // repeated 72 bytes, 0xAA
export const SYNC_CODEWORD = 0x7CD215D8;
export const BCH_GENERATOR = 0x769;

export interface EncodedFrame {
  // 576-bit preamble + sync + codewords, as 32-bit words
  codewords: number[];
  messageId: string;
  address: number; // 21-bit pager address
  message: string; // original ASCII payload
}

export interface DecodedFrame {
  message: string;
  messageId: string;
  corrupted: boolean;   // true when >= 2 bit errors detected
  repairedBitIndex: number | null; // index repaired by repairCodeword
}

export function encodeMessage(message: string, address: number): EncodedFrame;
export function decodeFrame(codewords: number[]): DecodedFrame;
export function repairCodeword(codeword: number): number; // BCH syndrome-based single-bit correction
export function computeBchCheckBits(data20: number): number; // bits 10..1
export function evenParity(codeword31: number): number;     // bit 0
```

**Codeword layout** (32 bits, MSB first):

- bit 31: message flag (1 = message codeword, 0 = address/idle).
- bits 30..11: 20 data bits.
- bits 10..1: 10 BCH(31,21) check bits, computed as the remainder of the 21-bit value (flag + 20 data bits) divided by the generator polynomial 0x769.
- bit 0: even parity across all 31 preceding bits (total 32-bit word has even population count).

**7-bit packing**: consecutive 7-bit ASCII codes are concatenated into a bit stream and chopped into 20-bit chunks per message codeword; the final chunk is zero-padded. Decoding reverses this: concatenate the 20-bit payloads, regroup into 7-bit chars, trim padding.

**BCH repair**: compute the syndrome of the received 31 bits (excluding parity). A zero syndrome means clean. A nonzero syndrome is interpreted as an error-position evaluator: POCSAG BCH(31,21) with generator 0x769 has minimum distance 5, so single-bit errors map to distinct nonzero syndromes; the codec precomputes (or computes on the fly) a syndrome→bit-index table (32 entries) and `repairCodeword()` flips the identified bit. If the syndrome is zero but parity fails, or the syndrome has no matching entry, or parity fails after a candidate repair, the codeword is treated as multi-bit corrupted. Two-bit errors always produce either an unlisted syndrome or a parity failure, hence detection.

### Triage Engine — `src/triage/sbarEngine.ts`

```typescript
export type SeverityTier = 'P1-STAT' | 'P2-URGENT' | 'P3-ROUTINE';

export interface ParsedShorthand {
  tokens: ShorthandToken[];   // structured findings
  vitals: VitalSign[];       // BP, HR, SPO2
  labs: LabValue[];           // K+, TROPO, LACTATE, NIHSS
  location: string | null;   // e.g. BED 4B
  severity: SeverityTier;
}

export interface SbarBrief {
  situation: string;
  background: string;
  assessment: string;
  recommendation: string;
  severity: SeverityTier;
}

export function parseShorthand(text: string): ParsedShorthand;
export function triage(text: string): SbarBrief; // parse + brief in one step
```

**Shorthand grammar** (deterministic, regex/table-based, no external APIs):

| Token | Pattern | Meaning |
|---|---|---|
| STAT / 911 / CODE | keyword match | emergency trigger → P1-STAT |
| BED 4B | `BED\s+([A-Z0-9-]+)` | location context |
| K+ 6.5 | `K\+\s*([\d.]+)` | potassium lab |
| BP 82/40 | `BP\s*(\d+)\s*/\s*(\d+)` | blood pressure |
| HR 148 | `HR\s*(\d+)` | heart rate |
| SPO2 86% | `SPO2\s*(\d+)%?` | oxygen saturation |
| NIHSS 14 | `NIHSS\s*(\d+)` | stroke scale |
| TROPO+ | `TROPO\+` | positive troponin |
| LACTATE 4.8 | `LACTATE\s*([\d.]+)` | lactate |

**Severity rules** (evaluated in fixed priority order, first match wins — this ordering is what makes the engine deterministic):

1. P1-STAT: contains STAT, 911, CODE, or any critical-threshold vital/lab (HR > 130 or < 50, SPO2 < 90%, systolic BP < 90, K+ > 6.0, NIHSS ≥ 10, LACTATE ≥ 4.0, TROPO+).
2. P2-URGENT: contains abnormal-but-not-critical findings (HR 100–130, K+ 5.5–6.0, SPO2 90–92%, NIHSS 1–9).
3. P3-ROUTINE: everything else, including unrecognized text.

**SBAR generation**: template strings filled from the parsed structure. Situation = location + highest-priority finding. Background = full vitals/labs summary. Assessment = severity tier + synthesized clinical interpretation of each finding. Recommendation = action list keyed by tier (P1: respond immediately / escalate; P2: review within 15 min; P3: routine follow-up).

### Offline Queue — `src/storage/offlineQueue.ts`

```typescript
export interface QueuedFrame {
  frame: EncodedFrame;
  severity: SeverityTier;
  messageId: string;
  arrivedAt: number; // monotonic sequence counter for FIFO within tier
}

export class OfflineQueue {
  enqueue(frame: EncodedFrame, severity: SeverityTier): void;
  drain(deliveredIds: Set<string>): EncodedFrame[]; // priority order, FIFO within tier, dedup
  get size(): number;
}
```

Internally three FIFO arrays (one per tier). `drain()` concatenates P1 then P2 then P3, skipping any frame whose `messageId` is in the delivered set, and appends newly delivered IDs to that set so duplicates within one drain are also dropped.

### Piezo Synth — `src/audio/piezoSynth.ts`

```typescript
export const TIER_TONES: Record<SeverityTier, [number, number]> = {
  'P1-STAT':    [1400, 2100], // urgent high dual-tone
  'P2-URGENT': [1100, 1650],
  'P3-ROUTINE': [900, 1350],
};

export function playChirp(tier: SeverityTier, ctx?: AudioContext): void;
```

Two `OscillatorNodes` (square wave, for the harsh piezo character) through a shared `GainNode` with a short attack/decay envelope (~180 ms). The AudioContext is created lazily on first user gesture (browser autoplay policy) and passed in or cached. MUTE suppresses playback.

### Pager UI — `src/components/`

| Component | File | Responsibility |
|---|---|---|
| `PagerBody` | `PagerBody.tsx` | Translucent-slate pager chassis, screen layout, button grid |
| `DotMatrixLcd` | `DotMatrixLcd.tsx` | Dot-matrix character rendering (CSS grid of 3×5 or 5×7 dot cells), message list/detail screens |
| `Backlight` | `Backlight.tsx` | EL-green backlight overlay toggle (CSS filter/overlay) |
| `PagerButton` | `PagerButton.tsx` | Reusable tactile button with pressed/released states (READ, ACK, NEXT, ESCALATE, MUTE) |
| `BitstreamInspector` | `BitstreamInspector.tsx` | 32-bit binary + hex view per codeword, noise-injection mode selector (0-bit / 1-bit / 2-bit), repaired/rejected display |
| `ScenarioLibrary` | `ScenarioLibrary.tsx` | One-click buttons: Code Stroke, Hyperkalemia Alert, Post-Op Septic Shock, Routine Lab Check |
| `CustomInput` | `CustomInput.tsx` | Custom shorthand text field + send |
| `RfToggle` | `RfToggle.tsx` | "Basement RF Dead-Zone" toggle controlling `rfOnline` |

Button interactions: READ opens the current message on the LCD; ACK marks it acknowledged; NEXT advances to the following message; ESCALATE re-triggers the P1 chirp and flags the message escalated; MUTE toggles audio suppression.

## Data Models

```typescript
// Delivered message shown in the UI
interface UiMessage {
  messageId: string;
  rawShorthand: string;
  parsed: ParsedShorthand;
  brief: SbarBrief;
  frame: EncodedFrame;
  decoded: DecodedFrame;
  read: boolean;
  acknowledged: boolean;
  escalated: boolean;
  receivedAt: number;
}

// Scenario library entry
interface Scenario {
  id: string;              // 'code-stroke' | 'hyperkalemia' | 'septic-shock' | 'routine-labs'
  label: string;
  shorthand: string;       // full shorthand text transmitted on click
}
```

Message IDs are generated as `msg-<counter>-<random-hex>`; the counter guarantees uniqueness within a session and the random suffix makes IDs collision-safe across reloads.

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system—essentially, a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees.*

The following five properties consolidate the testable acceptance criteria (per the prework analysis, Requirements 6 and 7 are visual/audio and are covered by example-based tests instead).

### Property 1: Encoding round trip

*For any* ASCII message string and any valid pager address, encoding the message into a POCSAG frame stream and then decoding it yields the original message string, with the decoded frame marked `corrupted: false`.

**Validates: Requirements 1.1, 1.2, 1.3**

This subsumes the 7-bit packing layout (1.1), the codeword bit layout (1.2), and the preamble/sync structure (1.3): if any of these were wrong, the decoder could not recover arbitrary messages.

### Property 2: Single-bit self-healing

*For any* valid encoded codeword and any single bit index 0..31, flipping that bit and calling `repairCodeword()` (or decoding) recovers the original codeword exactly, reported with `repairedBitIndex` equal to the flipped index.

**Validates: Requirements 2.1, 11.3**

### Property 3: Two-bit corruption rejection

*For any* valid encoded codeword and any two distinct bit indices 0..31, flipping both bits causes decoding to report `corrupted: true` and not attempt correction.

**Validates: Requirements 2.2, 11.4**

This holds because BCH(31,21) with generator 0x769 has minimum Hamming distance 5, so every 2-bit error pattern is detectable.

### Property 4: Deterministic triage

*For any* shorthand input string, parsing it twice yields identical severity assignment and identical SBAR brief content; furthermore the severity is always exactly one of P1-STAT, P2-URGENT, or P3-ROUTINE, and the brief contains all four non-empty SBAR parts, each mentioning the vitals/labs parsed from the input.

**Validates: Requirements 3.1, 3.2, 3.3, 4.1, 4.2**

### Property 5: Queue drain order and deduplication

*For any* sequence of frames with arbitrary severities and arbitrary (possibly duplicated) Message IDs that are buffered while offline, draining after reconnect yields frames in strict priority order P1-STAT before P2-URGENT before P3-ROUTINE, in FIFO arrival order within each tier, with no Message ID appearing more than once in the drained output or in the union of drained output and the previously delivered set.

**Validates: Requirements 5.1, 5.2, 5.3, 5.4, 10.2**

## Error Handling

- **Multi-bit codeword corruption**: `decodeFrame` returns `corrupted: true` with the message content discarded for that codeword; the Inspector displays the rejection. The UI shows a "FRAME ERROR" indicator rather than silently dropping the page.
- **Unparseable shorthand**: the Triage Engine never throws for arbitrary text; unknown tokens are kept verbatim in the SBAR Situation and the message is classified P3-ROUTINE.
- **Empty custom input**: the input field rejects empty/whitespace-only submissions (no frame is encoded).
- **Audio autoplay denial**: if `AudioContext.resume()` fails (no user gesture yet), chirps are silently skipped and retried on the next gesture; no unhandled promise rejections.
- **Offline queue growth**: the queue is bounded (e.g. 500 frames); overflow drops the oldest P3-ROUTINE frames first and never drops P1-STAT.
- **React rendering errors**: component-level error boundary around the LCD/inspector showing a pager-style "SYS ERROR" screen.

## Testing Strategy

Dual approach: property-based tests (fast-check, minimum 100 iterations per property, configured via `fc.assert(prop, { numRuns: 100 })`) for the pure logic modules, plus example-based unit and component tests for UI, audio, and integration paths. PBT applies here because the codec, triage engine, and queue are pure, in-memory functions whose behavior varies meaningfully across a large input space.

### Property test files (Vitest + fast-check)

| Design property | Test file | Generator |
|---|---|---|
| Property 1: Round trip | `tests/protocol/roundTrip.spec.ts` | `fc.string({ minLength: 1, maxLength: 80 }).filter(isAsciiPrintable)` |
| Property 2: Single-bit repair | `tests/protocol/singleBitRepair.spec.ts` | arbitrary message + `fc.integer({ min: 0, max: 31 })` |
| Property 3: Two-bit rejection | `tests/protocol/twoBitRejection.spec.ts` | arbitrary message + `fc.uniqueArray(fc.integer({min:0,max:31}), { minLength: 2, maxLength: 2 })` |
| Property 4: Deterministic triage | `tests/triage/determinism.spec.ts` | `fc.stringMatching(/[\x20-\x7E]{1,120}/)` plus shorthand-rich generators built from token fragments |
| Property 5: Queue drain order/dedup | `tests/storage/queueDrain.spec.ts` | arbitrary frame arrays with severities drawn from tier enum and Message IDs drawn from a small pool (forcing duplicates) |

Each property test carries a header comment in the form:
**Feature: pocsag-pager-resurrection, Property 1: Encoding round trip** (matching the property text above), per the tag format requirement.

### Example-based unit and component tests

- **Triage examples** (`tests/triage/examples.spec.ts`): the four scenario shorthands produce the expected tier (Code Stroke → P1, Hyperkalemia → P1, Septic Shock → P1, Routine Lab Check → P3) and expected parsed vitals/labs appear in SBAR text (Requirement 4.2, 8.1).
- **UI component tests** (`tests/components/*.spec.tsx`): render `PagerBody`, LCD, backlight, and `PagerButton` with @testing-library; assert pressed-state classes, backlight class toggle, and button labels (Requirements 6.1–6.4, 9.1, 10.1). Snapshot tests for the dot-matrix LCD rendering.
- **Audio** (`tests/audio/piezoSynth.spec.ts`): mock `AudioContext`/`OscillatorNode`; assert one chirp per tier triggers two oscillators at the tier's frequency pair (Requirement 7.1, 7.2).
- **Inspector** (`tests/components/inspector.spec.tsx`): mount `BitstreamInspector` with a known codeword; 0-bit mode shows binary/hex unchanged, 1-bit mode shows the repaired word, 2-bit mode shows the rejection (Requirements 11.1–11.4; the underlying codec logic is already covered by Properties 2 and 3).
- **Integration** (`tests/integration/e2e.spec.tsx`): click a scenario button, assert the frame flows through codec → triage → queue → delivered state, chirp called, LCD shows SBAR (Requirement 8.2). Toggle the dead zone with a queued frame and assert drain on restore (Requirement 10.2).

### Scaffold (to be created in the tasks phase)

```
pagerghost/
  index.html
  package.json          # react, react-dom, vite, vitest, fast-check, @testing-library/react
  tsconfig.json
  vite.config.ts
  src/
    main.tsx
    App.tsx
    protocol/pocsag.ts
    triage/sbarEngine.ts
    storage/offlineQueue.ts
    audio/piezoSynth.ts
    components/         # PagerBody, DotMatrixLcd, Backlight, PagerButton,
                        # BitstreamInspector, ScenarioLibrary, CustomInput, RfToggle
    styles/
  tests/
    protocol/ triage/ storage/ audio/ components/ integration/
```
