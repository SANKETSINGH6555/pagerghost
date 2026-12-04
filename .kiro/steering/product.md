---
inclusion: always
---

# PagerGhost — Product Steering

## What PagerGhost Is

PagerGhost is a Kiroween 2026 "Resurrection" entry: it resurrects the 1990s
alphanumeric hospital pager and the POCSAG radio protocol as an AI clinical
triage console. The screen, the chirp, and the interaction model are the
pager; the brain is a triage engine that emits structured SBAR output.

## Hardware Aesthetic (mandatory)

Every UI surface must evoke a physical 1990s translucent-slate alphanumeric
pager with an EL-green dot-matrix LCD:

- **Palette**: Slate-green translucent chassis; LCD greens
  `#9BBC0F` (lit pixel / active) and `#0F380F` (dark pixel / off), with the
  classic mid-green `#8BAC0F` as the segment-shadow tone. These are the only
  greens; do not introduce arbitrary hues.
- **Typography**: Dot-matrix style font for all LCD text. Uppercase-only on
  the pager display, as real alphanumeric pagers rendered.
- **Rendering**: Simulate LCD artifacts tastefully — faint off-pixel ghost
  segments, 1px pixel grid, slight green backlight bleed. The "translucent
  slate" body is a semi-transparent dark panel behind the LCD.
- **Trademarks**: ZERO third-party brand trademarks (no Motorola, no
  manufacturer logos, no borrowed hardware names). All names must be original
  ("PagerGhost", fictional model numbers only).

## Tactile Hardware Buttons

The console has four physical-feeling buttons, each with distinct pressed/
unpressed states and a click sound (Web Audio):

- `READ` — opens the most recent message and lights the LCD.
- `ACK` — acknowledges the active alert (routes a confirmation).
- `NEXT` — cycles to the next queued message (wrap-around to oldest).
- `ESCALATE` — bumps the active alert's triage priority one level and
  re-enqueues it.

Buttons must be operable via pointer AND keyboard (Enter/Space), with
visible focus states on the LCD.

## Audio: Dual-Tone Piezoelectric Chirps

All alert sounds are synthesized with the **Web Audio API** — no audio
files. Recreate the piezo beeper character of 90s pagers:

- Alerts play as dual-tone chirp sequences (two simultaneous oscillator
  voices, square/triangle timbre, short chirp bursts with tiny gaps).
- Different triage priorities get distinct chirp cadences (but the same
  oscillator stack) — no per-priority sound assets.
- All synthesis lives in `src/audio/piezoSynth.ts`; components never touch
  the raw `AudioContext` API directly.

## SBAR Clinical Triage Output

Triage results are ALWAYS rendered and structured as **SBAR**:

- **S**ituation — one line, what is happening now.
- **B**ackground — relevant patient/context history.
- **A**ssessment — the engine's triage read.
- **R**ecommendation — concrete next action, with escalation tier.

SBAR blocks are first-class data (typed objects), then rendered as
dot-matrix LCD "pages". Long SBAR pages across multiple pager screens.

## Product Personality

Deadpan retro: the pager is a relic resurrected, and the copy on the LCD
should read like terse 90s pager firmware ("NEW MSG", "PG 1/3",
"ACKNOWLEDGED"). The clinical content underneath must be rigorous.
