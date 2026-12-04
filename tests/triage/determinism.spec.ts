/**
 * Feature: pocsag-pager-resurrection
 * Property 4: Deterministic triage
 *
 * The triage engine is a pure function: the same shorthand text always
 * parses to the same structure and yields the same SBAR brief, the
 * severity is exactly one of the three tiers, and all four SBAR parts
 * are non-empty and mention the parsed vitals/labs.
 *
 * **Validates: Requirements 3.1, 3.2, 3.3, 4.1, 4.2**
 */
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  parseShorthand,
  triage,
  type SeverityTier,
  type ParsedShorthand,
  type SbarBrief,
} from '../../src/triage/sbarEngine';

const TIERS: readonly SeverityTier[] = [
  'P1-STAT',
  'P2-URGENT',
  'P3-ROUTINE',
];

// ---------------------------------------------------------------------------
// Generators
// ---------------------------------------------------------------------------

/** Any printable ASCII run — the hostile-input generator. */
const arbitraryAscii: fc.Arbitrary<string> =
  fc.stringMatching(/[\x20-\x7E]{1,120}/);

/** A bed location token, e.g. "BED 4B". */
const bedArb: fc.Arbitrary<string> = fc
  .tuple(
    fc.constant('BED'),
    fc.stringMatching(/^[A-Z0-9-]{1,3}$/),
  )
  .map(([b, loc]) => `${b} ${loc}`);

/** A vital-sign token pair, e.g. "HR 148", "BP 82/40", "SPO2 86%". */
const vitalArb: fc.Arbitrary<string> = fc.oneof(
  fc
    .integer({ min: 20, max: 220 })
    .map((n) => `HR ${n}`),
  fc
    .tuple(
      fc.integer({ min: 40, max: 240 }),
      fc.integer({ min: 10, max: 140 }),
    )
    .map(([s, d]) => `BP ${s}/${d}`),
  fc
    .integer({ min: 60, max: 100 })
    .map((n) => `SPO2 ${n}%`),
);

/** A lab token, e.g. "K+ 6.5", "NIHSS 14", "LACTATE 4.8", "TROPO+". */
const labArb: fc.Arbitrary<string> = fc.oneof(
  fc
    .double({ min: 2.0, max: 7.5, noNaN: true })
    .map((v) => `K+ ${v.toFixed(1)}`),
  fc
    .double({ min: 0.5, max: 8.0, noNaN: true })
    .map((v) => `LACTATE ${v.toFixed(1)}`),
  fc
    .integer({ min: 0, max: 30 })
    .map((n) => `NIHSS ${n}`),
  fc.constant('TROPO+'),
);

const keywordArb: fc.Arbitrary<string> = fc.constantFrom(
  'STAT',
  '911',
  'CODE',
);

/** Benign filler words that never collide with the token grammar. */
const fillerArb: fc.Arbitrary<string> = fc.constantFrom(
  'CALL',
  'REVIEW',
  'PATIENT',
  'PLEASE',
  'MD',
);

/** Shorthand-rich line assembled from grammar fragments. */
const shorthandArb: fc.Arbitrary<string> = fc
  .array(
    fc.oneof(bedArb, vitalArb, labArb, keywordArb, fillerArb),
    { minLength: 0, maxLength: 12 },
  )
  .map((parts) => parts.join(' '));

// ---------------------------------------------------------------------------
// Properties
// ---------------------------------------------------------------------------

describe('Property 4: Deterministic triage (sbarEngine)', () => {
  // **Validates: Requirements 3.1, 3.2**
  it(
    'double parse of arbitrary ASCII yields identical structure and brief',
    () => {
      fc.assert(
        fc.property(arbitraryAscii, (text) => {
          const a: ParsedShorthand = parseShorthand(text);
          const b: ParsedShorthand = parseShorthand(text);
          expect(JSON.stringify(a)).toBe(JSON.stringify(b));

          const briefA: SbarBrief = triage(text);
          const briefB: SbarBrief = triage(text);
          expect(JSON.stringify(briefA)).toBe(JSON.stringify(briefB));
        }),
        { numRuns: 100 },
      );
    },
  );

  // **Validates: Requirements 3.1, 3.2**
  it(
    'double parse of shorthand-rich input yields identical structure and brief',
    () => {
      fc.assert(
        fc.property(shorthandArb, (text) => {
          expect(JSON.stringify(parseShorthand(text))).toBe(
            JSON.stringify(parseShorthand(text)),
          );
          expect(JSON.stringify(triage(text))).toBe(
            JSON.stringify(triage(text)),
          );
        }),
        { numRuns: 100 },
      );
    },
  );

  // **Validates: Requirements 3.2, 3.3**
  it(
    'severity is exactly one of the three tiers for any input',
    () => {
      fc.assert(
        fc.property(fc.oneof(arbitraryAscii, shorthandArb), (text) => {
          const parsed = parseShorthand(text);
          expect(TIERS).toContain(parsed.severity);
          expect(triage(text).severity).toBe(parsed.severity);
        }),
        { numRuns: 100 },
      );
    },
  );

  // **Validates: Requirements 4.1, 4.2**
  it(
    'all four SBAR parts are non-empty and mention parsed vitals/labs',
    () => {
      fc.assert(
        fc.property(shorthandArb, (text) => {
          const parsed = parseShorthand(text);
          const brief = triage(text);

          expect(brief.situation.length).toBeGreaterThan(0);
          expect(brief.background.length).toBeGreaterThan(0);
          expect(brief.assessment.length).toBeGreaterThan(0);
          expect(brief.recommendation.length).toBeGreaterThan(0);

          for (const v of parsed.vitals) {
            expect(brief.background).toContain(v.text);
          }
          for (const l of parsed.labs) {
            expect(brief.background).toContain(l.text);
          }
        }),
        { numRuns: 100 },
      );
    },
  );
});
