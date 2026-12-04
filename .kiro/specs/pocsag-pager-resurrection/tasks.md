# Implementation Plan: PagerGhost POCSAG Pager Resurrection

## Overview

PagerGhost is a client-only Vite + React + TypeScript single-page app that simulates a 1990s hospital medical pager. All correctness-critical logic (POCSAG codec, triage engine, offline queue) lives in pure TypeScript modules under `src/`, validated by fast-check property tests; the React layer (components under `src/components/` plus a `useReducer` store) is a thin state-driven renderer. Audio is a Web Audio API piezo synth. Implementation proceeds scaffold-first, then pure modules (protocol, triage, queue, audio) each followed by their property/unit tests, then components and state, then end-to-end wiring and integration tests. Design language: TypeScript strict mode throughout; tests run with `vitest --run`.

## Tasks

- [x] 1. Scaffold project (Vite + React + TypeScript + Vitest + fast-check)
  - Create `package.json` with dependencies: react, react-dom; devDeps: vite, @vitejs/plugin-react, typescript, vitest, fast-check, @testing-library/react, @testing-library/jest-dom, jsdom
  - Create `tsconfig.json` (strict mode, jsx: react-jsx, DOM libs), `vite.config.ts` (React plugin, `test` block with jsdom environment and `globals: true`)
  - Create `index.html` (root div, `src/main.tsx` entry), `src/main.tsx`, and placeholder `src/App.tsx`
  - Create directory structure: `src/protocol/`, `src/triage/`, `src/storage/`, `src/audio/`, `src/components/`, `src/styles/`, `tests/protocol/`, `tests/triage/`, `tests/storage/`, `tests/audio/`, `tests/components/`, `tests/integration/`
  - Add `test` script using `vitest --run` (run mode, no watch)
  - _Design: Scaffold section; Frontend Stack_

- [x] 2. Implement Protocol Codec — `src/protocol/pocsag.ts`
  - [x] 2.1 Implement codeword bit layout, BCH(31,21) check bits, and even parity
    - Export `PREAMBLE_BITS = 576`, `PREAMBLE_PATTERN = 0b10101010`, `SYNC_CODEWORD = 0x7CD215D8`, `BCH_GENERATOR = 0x769`
    - Implement `computeBchCheckBits(data20)`: bits 10..1 as the remainder of the 21-bit value (flag + 20 data bits) divided by generator 0x769
    - Implement `evenParity(codeword31)`: bit 0 such that total population count is even
    - Implement codeword assembly: bit 31 message flag, bits 30..11 data, bits 10..1 BCH, bit 0 parity
    - _Requirements: 1.1, 1.2; Design: Protocol Codec, Codeword layout_

  - [x] 2.2 Implement 7-bit ASCII packing and message encoding
    - Pack consecutive 7-bit ASCII codes into a bit stream, chop into 20-bit chunks per message codeword, zero-pad the final chunk
    - Implement `encodeMessage(message, address): EncodedFrame` producing 576-bit preamble + sync codeword + address/idle + message codewords, attaching a unique Message ID (`msg-<counter>-<random-hex>`)
    - Reject empty/whitespace messages (no frame encoded)
    - _Requirements: 1.1, 1.2, 1.3; Design: 7-bit packing, Data Models (Message IDs)_

  - [x] 2.3 Implement decoding, syndrome table, and `repairCodeword()`
    - Build syndrome→bit-index table (32 entries) for single-bit error positions; `repairCodeword()` flips the identified bit
    - Zero syndrome + valid parity = clean; nonzero syndrome with no matching entry, or parity failure before/after repair, or zero-syndrome parity failure → treat as multi-bit corrupted
    - Implement `decodeFrame(codewords): DecodedFrame` — reassemble 7-bit chars from 20-bit payloads, set `corrupted: true` and discard content for rejected codewords, set `repairedBitIndex` when repaired
    - _Requirements: 2.1, 2.2; Design: BCH repair_

  - [x] 2.4 Write property test for encoding round trip (optional) *
    - **Property 1: Encoding round trip** — Feature: pocsag-pager-resurrection, Property 1: Encoding round trip
    - File `tests/protocol/roundTrip.spec.ts`; generator `fc.string({ minLength: 1, maxLength: 80 }).filter(isAsciiPrintable)`; min 100 runs
    - Assert decode(encode(m)) === m and `corrupted: false`
    - **Validates: Requirements 1.1, 1.2, 1.3**

  - [x] 2.5 Write property test for single-bit self-healing (optional) *
    - **Property 2: Single-bit self-healing** — Feature: pocsag-pager-resurrection, Property 2: Single-bit self-healing
    - File `tests/protocol/singleBitRepair.spec.ts`; arbitrary message + `fc.integer({ min: 0, max: 31 })`
    - Assert `repairCodeword()` recovers the original codeword exactly with `repairedBitIndex` equal to the flipped index
    - **Validates: Requirements 2.1, 11.3**

  - [x] 2.6 Write property test for two-bit corruption rejection (optional) *
    - **Property 3: Two-bit corruption rejection** — Feature: pocsag-pager-resurrection, Property 3: Two-bit corruption rejection
    - File `tests/protocol/twoBitRejection.spec.ts`; arbitrary message + `fc.uniqueArray(fc.integer({min:0,max:31}), { minLength: 2, maxLength: 2 })`
    - Assert decode reports `corrupted: true` and no correction attempted
    - **Validates: Requirements 2.2, 11.4**

- [x] 3. Checkpoint - Codec complete
  - Ensure all tests pass (`vitest --run`), ask the user if questions arise.

- [x] 4. Implement Triage Engine — `src/triage/sbarEngine.ts`
  - [x] 4.1 Implement shorthand token grammar and parsed structure
    - Regex/table parser for STAT, 911, CODE, `BED <loc>`, `K+ <val>`, `BP <sys>/<dia>`, `HR <n>`, `SPO2 <n>%`, `NIHSS <n>`, `TROPO+`, `LACTATE <val>` per the design grammar table
    - `parseShorthand(text): ParsedShorthand` with `tokens`, `vitals`, `labs`, `location`, `severity`; never throws, unknown tokens kept verbatim
    - _Requirements: 3.1; Design: Shorthand grammar_

  - [x] 4.2 Implement deterministic severity tier assignment
    - Fixed priority order, first match wins: P1-STAT (STAT/911/CODE keyword, HR > 130 or < 50, SPO2 < 90%, systolic BP < 90, K+ > 6.0, NIHSS ≥ 10, LACTATE ≥ 4.0, TROPO+); P2-URGENT (HR 100–130, K+ 5.5–6.0, SPO2 90–92%, NIHSS 1–9); P3-ROUTINE otherwise
    - _Requirements: 3.2, 3.3; Design: Severity rules_

  - [x] 4.3 Implement SBAR brief generation
    - `triage(text): SbarBrief` — Situation (location + highest-priority finding, unknown tokens verbatim), Background (vitals/labs summary), Assessment (tier + interpretation), Recommendation (tier-keyed action list)
    - All four parts non-empty; derived from parsed vitals (BP, HR, SPO2) and labs (K+, TROPO, LACTATE, NIHSS)
    - _Requirements: 4.1, 4.2, 9.2; Design: SBAR generation_

  - [x] 4.4 Write property test for deterministic triage (optional) *
    - **Property 4: Deterministic triage** — Feature: pocsag-pager-resurrection, Property 4: Deterministic triage
    - File `tests/triage/determinism.spec.ts`; generators: `fc.stringMatching(/[\x20-\x7E]{1,120}/)` plus shorthand-rich generators built from token fragments
    - Assert identical severity and brief content on double parse, severity is exactly one of the three tiers, all four SBAR parts non-empty and mention parsed vitals/labs
    - **Validates: Requirements 3.1, 3.2, 3.3, 4.1, 4.2**

  - [x] 4.5 Write example-based triage unit tests (optional) *
    - File `tests/triage/examples.spec.ts`: Code Stroke → P1, Hyperkalemia → P1, Septic Shock → P1, Routine Lab Check → P3; expected vitals/labs appear in SBAR text
    - _Requirements: 8.1, 4.2; Design: Example-based tests, Triage examples_

- [x] 5. Checkpoint - Triage engine complete
  - Ensure all tests pass, ask the user if questions arise.

- [x] 6. Implement Offline Queue — `src/storage/offlineQueue.ts`
  - [x] 6.1 Implement three-tier FIFO buffers with enqueue and bounds
    - `OfflineQueue` class: three internal FIFO arrays (one per tier), `enqueue(frame, severity)` with monotonic `arrivedAt` counter
    - Bounded queue (500 frames); overflow drops oldest P3-ROUTINE first, never drops P1-STAT
    - _Requirements: 5.1; Design: Offline Queue, Error Handling (queue growth)_

  - [x] 6.2 Implement priority drain with deduplication
    - `drain(deliveredIds: Set<string>): EncodedFrame[]` — concatenate P1 then P2 then P3, FIFO within tier, skip Message IDs in the delivered set, append newly delivered IDs (drop in-drain duplicates too); `size` getter
    - _Requirements: 5.2, 5.3, 5.4; Design: Offline Queue_

  - [x] 6.3 Write property test for queue drain order and dedup (optional) *
    - **Property 5: Queue drain order and deduplication** — Feature: pocsag-pager-resurrection, Property 5: Queue drain order and deduplication
    - File `tests/storage/queueDrain.spec.ts`; arbitrary frames with severities from the tier enum and Message IDs from a small pool (forcing duplicates)
    - Assert strict P1 > P2 > P3 order, FIFO within tier, no Message ID duplicated in drain or against the delivered set
    - **Validates: Requirements 5.1, 5.2, 5.3, 5.4, 10.2**

- [ x] 7. Checkpoint - Queue complete
  - Ensure all tests pass, ask the user if questions arise.

- [x] 8. Implement Piezo Synth — `src/audio/piezoSynth.ts`
  - [ x] 8.1 Implement dual-tone chirp playback
    - `TIER_TONES` map: P1-STAT [1400, 2100], P2-URGENT [1100, 1650], P3-ROUTINE [900, 1350]
    - `playChirp(tier, ctx?)`: two square-wave `OscillatorNodes` through a shared `GainNode` with ~180 ms attack/decay envelope; AudioContext created lazily on first user gesture and cached
    - Handle autoplay denial: `resume()` failure skips chirp silently, retried on next gesture, no unhandled rejections; MUTE suppresses playback
    - _Requirements: 7.1, 7.2; Design: Piezo Synth, Error Handling_

  - [ x] 8.2 Write unit tests for piezo synth (optional) *
    - File `tests/audio/piezoSynth.spec.ts`: mock `AudioContext`/`OscillatorNode`; one chirp per tier triggers two oscillators at the tier's frequency pair
    - _Requirements: 7.1, 7.2; Design: Audio tests_

- [x] 9. Implement state management and app shell
  - [ x] 9.1 Implement `useReducer` store with React context
    - State: `messages` (delivered UiMessage list with triage results and decoded frames), read/ack/escalated flags per message, `rfOnline`, `backlight`, `muted`, `currentScreen` (message list, detail, inspector)
    - Actions: deliver message, read/ack/next/escalate, toggle RF, toggle backlight, toggle mute, set screen; reducer orchestrates via the pure modules, Offline Queue held as module-level singleton
    - _Design: State Management, Data Models (UiMessage)_

  - [ x] 9.2 Implement `src/App.tsx` wiring and error boundary
    - Provider wrapping, component layout, component-level error boundary around LCD/inspector showing pager-style "SYS ERROR" screen
    - _Design: Error Handling (React rendering errors)_

- [x] 10. Implement pager UI components — `src/components/`
  - [x] 10.1 Implement `PagerBody.tsx` and `Backlight.tsx`
    - Translucent-slate pager chassis, screen layout, button grid; EL-green backlight overlay toggle via CSS filter/overlay
    - _Requirements: 6.1, 6.2; Design: Pager UI table_

  - [x] 10.2 Implement `DotMatrixLcd.tsx`
    - Dot-matrix character rendering (CSS grid of 3×5 or 5×7 dot cells), message list and detail screens
    - _Requirements: 6.1; Design: Pager UI table_

  - [x] 10.3 Implement `PagerButton.tsx` with READ, ACK, NEXT, ESCALATE, MUTE
    - Reusable tactile button with pressed/released states and visible tactile feedback on press; READ opens current message, ACK acknowledges, NEXT advances, ESCALATE re-triggers the P1 chirp and flags escalated, MUTE toggles audio suppression
    - _Requirements: 6.3, 6.4; Design: Pager UI table, Button interactions_

  - [x] 10.4 Implement `ScenarioLibrary.tsx` and `CustomInput.tsx`
    - One-click buttons for Code Stroke, Hyperkalemia Alert, Post-Op Septic Shock, Routine Lab Check; custom shorthand text field + send rejecting empty/whitespace submissions
    - _Requirements: 8.1, 9.1; Design: Pager UI table, Error Handling (empty input)_

  - [x] 10.5 Implement `RfToggle.tsx`
    - "Basement RF Dead-Zone" toggle controlling `rfOnline`; on restore, trigger Offline Queue drain per the drain contract
    - _Requirements: 10.1, 10.2; Design: Pager UI table_

  - [x] 10.6 Implement `BitstreamInspector.tsx`
    - Live 32-bit binary + hex view per codeword; noise mode selector (0-bit clean, 1-bit self-healing, 2-bit corruption); 1-bit shows the repaired codeword via the codec, 2-bit shows the `corrupted: true` rejection
    - _Requirements: 11.1, 11.2, 11.3, 11.4; Design: Pager UI table_

  - [x] 10.7 Write UI component tests (optional) *
    - `tests/components/*.spec.tsx` with @testing-library: render PagerBody, LCD, backlight, PagerButton; assert pressed-state classes, backlight class toggle, button labels; snapshot tests for the dot-matrix LCD
    - Inspector test: mount `BitstreamInspector` with a known codeword; 0-bit unchanged, 1-bit repaired word, 2-bit rejection display
    - _Requirements: 6.1–6.4, 9.1, 10.1, 11.1–11.4; Design: UI component tests_

- [x] 11. Implement end-to-end wiring and integration
  - [x] 11.1 Wire scenario and custom input pipeline
    - Scenario click or custom submit → Triage Engine parse/`triage()` → Protocol Codec `encodeMessage()` → immediate delivery to app state or Offline Queue enqueue when RF is down → on reconnect drain by priority → delivered frames update state, LCD renders SBAR, Piezo Synth plays tier chirp, Inspector shows bitstream
    - _Requirements: 8.2, 9.2, 5.1, 5.2, 10.2; Design: High-Level Data Flow_

  - [x] 11.2 Write integration tests (optional) *
    - `tests/integration/e2e.spec.tsx`: click a scenario button, assert frame flows codec → triage → queue → delivered state, chirp called, LCD shows SBAR; toggle dead zone with a queued frame and assert drain on restore
    - _Requirements: 8.2, 10.2; Design: Integration tests_

- [x] 12. Final checkpoint - Ensure all tests pass
  - Ensure all tests pass (`vitest --run`), ask the user if questions arise.

## Notes

- Tasks marked with `*` are optional (test sub-tasks) and can be skipped for faster MVP, though all five property tests map 1:1 to the design's Correctness Properties and are strongly recommended
- Each task references specific requirements for traceability to `requirements.md` and sections of `design.md`
- Checkpoints (tasks 3, 5, 7, 12) ensure incremental validation after each pure module
- Property tests validate the five universal correctness properties; unit/integration tests cover UI, audio, and end-to-end paths not amenable to PBT (Requirements 6, 7)
- Implementation runs `vitest --run` (single execution); never start watch mode or dev servers from the agent

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1"] },
    { "id": 1, "tasks": ["2.1", "2.2"] },
    { "id": 2, "tasks": ["2.3"] },
    { "id": 3, "tasks": ["2.4", "2.5", "2.6"] },
    { "id": 4, "tasks": ["3"] },
    { "id": 5, "tasks": ["4.1", "4.2"] },
    { "id": 6, "tasks": ["4.3"] },
    { "id": 7, "tasks": ["4.4", "4.5"] },
    { "id": 8, "tasks": ["5"] },
    { "id": 9, "tasks": ["6.1", "6.2"] },
    { "id": 10, "tasks": ["6.3"] },
    { "id": 11, "tasks": ["7"] },
    { "id": 12, "tasks": ["8.1", "8.2"] },
    { "id": 13, "tasks": ["9.1"] },
    { "id": 14, "tasks": ["9.2", "10.1", "10.2", "10.3"] },
    { "id": 15, "tasks": ["10.4", "10.5", "10.6"] },
    { "id": 16, "tasks": ["10.7"] },
    { "id": 17, "tasks": ["11.1"] },
    { "id": 18, "tasks": ["11.2"] },
    { "id": 19, "tasks": ["12"] }
  ]
}
```
