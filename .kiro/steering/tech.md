---
inclusion: always
---
## CRITICAL ENVIRONMENT RULE (NO SHELL / TERMINAL TOOLS)
- NEVER call `executeBash`, `controlProcess`, or any terminal/shell tool—`conpty.node` is missing in this Windows installation and every shell call fails with exit `-1`.
- Write, edit, and delete files directly using file tools only, and mark completed tasks `[x]` in `tasks.md`. The user runs `npx vitest run` and `npx tsc --noEmit` externally in Windows PowerShell.
# PagerGhost — Technology Steering

## Stack (fixed)

- **React 19** + **TypeScript strict mode** + **Vite**
- **Tailwind CSS** for all styling (LCD aesthetic via CSS custom properties
  and Tailwind theme tokens, not inline style soup)
- **Web Audio API** for all sound
- **Vitest** for tests, **`fast-check`** for property-based testing

## TypeScript Rules

- `strict: true` in `tsconfig.json` — no opt-outs, no `strict` exceptions.
- **ZERO `any`** (including `any` in generics and implicit `any`).
- **ZERO `@ts-ignore` / `@ts-expect-error`**. If the types don't fit, fix
  the types.
- Prefer `readonly` data, discriminated unions for triage states, and
  exhaustive `switch` checks. No non-null `!` assertions unless provably
  safe; prefer type guards.

## POCSAG Encoding (pure functional)

- All POCSAG codeword encoding lives in `src/protocol/pocsag.ts` as
  **pure functions** — no classes, no mutable module state, no I/O.
- Every codeword is 32 bits: 1 message flag bit + 21 payload/address bits +
  **10 BCH(31,21) check bits** computed from the generator polynomial
  **`0x769`**, plus one **even parity bit** over the full 31 bits.
- Bit manipulation uses explicit bit ops on `number` (safe: 32-bit range).
  No `BigInt` needed; no string-of-bits parsing in the hot path.

## SBAR Parsing (deterministic, offline)

- `src/triage/sbarEngine.ts` parses clinical shorthand and produces SBAR
  structures **deterministically and fully offline**. **Zero external API
  keys, zero network calls, zero telemetry.** The app must run in airplane
  mode.
- Parsing is a pure function: same shorthand input → same SBAR output,
  always. No `Date.now()`, no randomness inside the engine.

## Property-Based Testing (mandatory)

- Every core module (`protocol`, `triage`, `storage`) ships a
  `*.pbt.test.ts` file using **`fast-check`** — not just example tests.
- Every property asserts an *invariant* (round-trip, decode-of-encode,
  structure preservation), never a golden-value snapshot alone.
- Standard battery for encoders: encode → decode recovers input; generated
  codewords satisfy BCH/parity checks; corrupted codewords are detected or
  corrected per Hamming rules.
- Run with `npx vitest run` (never watch mode in CI/hooks).
