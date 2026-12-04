# Requirements Document

## Introduction

PagerGhost is a browser-based simulation of a 1990s hospital medical pager that "resurrects" the POCSAG paging protocol. The system encodes and decodes POCSAG frames with BCH error correction, parses cryptic clinical shorthand into structured SBAR triage briefs with deterministic severity tiers, buffers frames through simulated RF dead zones with a priority-draining queue, and renders a period-accurate pager UI with dot-matrix LCD, EL-green backlight, tactile buttons, dual-tone audio chirps, and a live bitstream/noise-injection inspector.

## Glossary

- **System**: The complete PagerGhost web application, comprising the Protocol Codec, the Triage Engine, the Offline Queue, and the Pager UI.
- **Protocol Codec**: The module at `src/protocol/pocsag.ts` that encodes and decodes POCSAG frames.
- **Codeword**: A 32-bit POCSAG word: bit 31 = message flag, bits 30..11 = 20 data bits, bits 10..1 = 10 BCH(31,21) check bits, bit 0 = even parity bit across all 32 bits.
- **BCH(31,21)**: The Bose–Chaudhuri–Hocquenghem error-correcting code used by POCSAG, with generator polynomial 0x769.
- **Preamble**: The 576-bit alternating pattern (0xAAAAAAAA...) preceding each POCSAG batch stream.
- **Sync Codeword**: The POCSAG synchronization codeword 0x7CD215D8.
- **Triage Engine**: The module at `src/triage/sbarEngine.ts` that parses clinical shorthand and produces severity tiers and SBAR briefs.
- **Clinical Shorthand**: The cryptic 1990s hospital pager notation (STAT, 911, CODE, BED 4B, K+ 6.5, BP 82/40, HR 148, SPO2 86%, NIHSS 14, TROPO+, LACTATE 4.8).
- **Severity Tier**: One of P1-STAT, P2-URGENT, or P3-ROUTINE.
- **SBAR Brief**: A structured 4-part clinical brief: Situation, Background, Assessment, Recommendation.
- **Offline Queue**: The module at `src/storage/offlineQueue.ts` that buffers frames during RF dead zones and drains them on reconnect.
- **RF Dead Zone**: A simulated loss of radio connectivity, triggered by the "Basement RF Dead-Zone" toggle.
- **Pager UI**: The 1990s-styled component set at `src/components/` including the LCD, backlight, buttons, audio, and bitstream inspector.
- **Noise Injection**: Deliberate bit-flip corruption of codewords (0-bit clean, 1-bit self-healing, 2-bit rejection).
- **Message ID**: A unique identifier attached to each frame, used by the Offline Queue for deduplication.

## Requirements

### Requirement 1: POCSAG Frame Encoding

**User Story:** As a pager developer, I want 7-bit ASCII text packed into valid POCSAG frames, so that messages are wire-compatible with the historical POCSAG protocol.

#### Acceptance Criteria

1. THE Protocol Codec SHALL pack 7-bit ASCII characters into 20-bit message data payloads inside 32-bit POCSAG codewords.
2. THE Protocol Codec SHALL set bit 31 of each message codeword to 1 as the message flag, bits 30..11 to the 20 data bits, bits 10..1 to the 10 BCH(31,21) check bits computed with generator polynomial 0x769, and bit 0 to the even parity bit across all 32 bits.
3. THE Protocol Codec SHALL precede every transmitted frame batch with the 576-bit preamble (0xAAAAAAAA...) followed by the sync codeword 0x7CD215D8.

### Requirement 2: POCSAG Bit-Flip Error Correction

**User Story:** As a pager developer, I want single-bit transmission errors corrected automatically, so that clinical messages survive noisy RF links.

#### Acceptance Criteria

1. WHEN a received codeword contains exactly one flipped bit at any index 0..31, THE Protocol Codec SHALL repair the codeword via `repairCodeword()` by flipping the corrupted bit back to recover the original codeword.
2. WHEN a received codeword contains two or more flipped bits, THE Protocol Codec SHALL reject the codeword and report it as `corrupted: true` without attempting correction.

### Requirement 3: Deterministic Shorthand Parsing

**User Story:** As an on-call physician, I want cryptic 1990s pager shorthand parsed deterministically, so that urgent clinical signals are never lost in translation.

#### Acceptance Criteria

1. THE Triage Engine SHALL parse Clinical Shorthand tokens (STAT, 911, CODE, BED 4B, K+ 6.5, BP 82/40, HR 148, SPO2 86%, NIHSS 14, TROPO+, LACTATE 4.8) deterministically with zero external API keys.
2. WHEN the Triage Engine parses a message, THE Triage Engine SHALL assign exactly one Severity Tier (P1-STAT, P2-URGENT, or P3-ROUTINE).
3. WHEN the Triage Engine parses the same shorthand input twice, THE Triage Engine SHALL produce identical severity assignments and brief content.

### Requirement 4: SBAR Clinical Brief Generation

**User Story:** As an on-call physician, I want a structured 4-part SBAR clinical brief, so that I can act on the page within seconds.

#### Acceptance Criteria

1. WHEN a message is triaged, THE Triage Engine SHALL produce a structured SBAR Brief containing Situation, Background, Assessment, and Recommendation parts.
2. THE Triage Engine SHALL populate each SBAR part with fields derived from the parsed Clinical Shorthand (for example vitals such as BP 82/40, HR 148, SPO2 86%, and labs such as K+ 6.5, TROPO+, LACTATE 4.8, NIHSS 14).

### Requirement 5: Offline Buffering During RF Dead Zones

**User Story:** As a hospital IT administrator, I want incoming frames buffered while the pager is in a basement RF dead zone, so that no pages are lost.

#### Acceptance Criteria

1. WHILE the System is in an RF Dead Zone, THE Offline Queue SHALL buffer all incoming frames.
2. WHEN RF connectivity reconnects, THE Offline Queue SHALL drain the buffered frames in strict priority order P1-STAT > P2-URGENT > P3-ROUTINE.
3. WHILE draining frames of equal Severity Tier, THE Offline Queue SHALL preserve FIFO arrival order within that tier.
4. WHEN a buffered frame carries a Message ID already delivered, THE Offline Queue SHALL drop the duplicate frame instead of delivering it twice.

### Requirement 6: 1990s Pager UI

**User Story:** As a nostalgic clinician, I want a realistic 1990s translucent-slate medical pager interface, so that the simulation feels authentic.

#### Acceptance Criteria

1. THE Pager UI SHALL render a realistic 1990s translucent-slate medical pager body with a dot-matrix LCD display.
2. THE Pager UI SHALL provide an EL-green backlight toggle for the LCD.
3. THE Pager UI SHALL provide physical tactile buttons READ, ACK, NEXT, ESCALATE, and MUTE, each with pressed and released states.
4. WHEN a button is pressed, THE Pager UI SHALL render visible tactile feedback consistent with a physical button press.

### Requirement 7: Severity Audio Chirps

**User Story:** As an on-call physician, I want distinct alert tones per severity, so that I can gauge urgency without looking at the pager.

#### Acceptance Criteria

1. WHEN a message of any Severity Tier arrives, THE Pager UI SHALL play a Web Audio API dual-tone piezo chirp.
2. THE Pager UI SHALL play a distinct dual-tone chirp for each of P1-STAT, P2-URGENT, and P3-ROUTINE.

### Requirement 8: Clinical Scenario Library

**User Story:** As a nurse educator, I want one-click clinical scenarios, so that I can demonstrate the pager without typing shorthand.

#### Acceptance Criteria

1. THE Pager UI SHALL provide one-click scenario buttons for Code Stroke, Hyperkalemia Alert, Post-Op Septic Shock, and Routine Lab Check.
2. WHEN a one-click scenario is activated, THE System SHALL transmit the scenario's shorthand message through the Protocol Codec, Triage Engine, and Pager UI end-to-end.

### Requirement 9: Custom Shorthand Input

**User Story:** As a clinician, I want to type my own shorthand, so that I can send arbitrary pages.

#### Acceptance Criteria

1. THE Pager UI SHALL provide a custom shorthand input field.
2. WHEN custom shorthand is submitted, THE Triage Engine SHALL parse it under the same deterministic rules as built-in scenarios.

### Requirement 10: RF Dead-Zone Toggle

**User Story:** As a hospital IT administrator, I want a "Basement RF Dead-Zone" toggle, so that I can demonstrate offline buffering and priority draining.

#### Acceptance Criteria

1. THE Pager UI SHALL provide a "Basement RF Dead-Zone" toggle that simulates RF connectivity loss and restoration.
2. WHEN the toggle switches RF connectivity from lost to restored, THE Offline Queue SHALL drain per Requirement 5.

### Requirement 11: Bitstream & Noise Injection Inspector

**User Story:** As a pager developer, I want a live view of the raw POCSAG bitstream with noise injection, so that I can verify error correction behavior.

#### Acceptance Criteria

1. THE Pager UI SHALL render a live 32-bit binary and hexadecimal view of each POCSAG codeword in the Bitstream & Noise Injection Inspector.
2. THE Pager UI SHALL offer noise injection modes: 0-bit (clean), 1-bit self-healing, and 2-bit corruption rejection.
3. WHEN the 1-bit self-healing mode injects a single flipped bit, THE Protocol Codec SHALL correct it and THE Inspector SHALL display the repaired codeword.
4. WHEN the 2-bit mode injects two flipped bits, THE Protocol Codec SHALL report `corrupted: true` and THE Inspector SHALL display the rejection.
