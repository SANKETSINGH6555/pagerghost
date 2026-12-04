/**
 * Feature: pocsag-pager-resurrection
 * Example-based triage tests for the SBAR engine.
 *
 * Covers the four scenario-library entries (Code Stroke, Hyperkalemia
 * Alert, Post-Op Septic Shock, Routine Lab Check) and checks that the
 * expected vitals/labs surface in the SBAR text.
 *
 * _Requirements: 8.1, 4.2; Design: Example-based tests, Triage examples_
 */
import { describe, expect, it } from 'vitest';
import {
  parseShorthand,
  triage,
  type ParsedShorthand,
  type SbarBrief,
} from '../../src/triage/sbarEngine';

const CODE_STROKE =
  'CODE STROKE BED 4B NIHSS 14 BP 190/100 HR 118 SPO2 94%';
const HYPERKALEMIA = 'BED 2C K+ 6.5 HR 104 SPO2 96% LACTATE 3.2';
const SEPTIC_SHOCK = 'BED 7A LACTATE 4.8 BP 82/40 HR 148 SPO2 86%';
const ROUTINE_LABS = 'BED 12F HR 76 BP 122/78 SPO2 97% K+ 4.2 NIHSS 0';

describe('triage scenario examples', () => {
  it('Code Stroke parses every token and rates P1-STAT', () => {
    const parsed: ParsedShorthand = parseShorthand(CODE_STROKE);
    expect(parsed.location).toBe('BED 4B');
    expect(parsed.severity).toBe('P1-STAT');
    // P1 drivers: CODE keyword, NIHSS 14 (>= 10)
    expect(parsed.labs.map((l) => l.text)).toContain('NIHSS 14');
    // Vitals parsed: BP, HR, SPO2
    expect(parsed.vitals.map((v) => v.kind).sort()).toEqual([
      'BP',
      'HR',
      'SPO2',
    ]);
  });

  it('Code Stroke SBAR mentions vitals and labs', () => {
    const brief: SbarBrief = triage(CODE_STROKE);
    expect(brief.severity).toBe('P1-STAT');
    expect(brief.background).toContain('BP 190/100');
    expect(brief.background).toContain('HR 118');
    expect(brief.background).toContain('SPO2 94%');
    expect(brief.background).toContain('NIHSS 14');
    expect(brief.assessment).toContain('MAJOR STROKE DEFICIT');
    expect(brief.situation).toContain('BED 4B');
  });

  it('Hyperkalemia Alert rates P1-STAT (K+ > 6.0)', () => {
    const brief: SbarBrief = triage(HYPERKALEMIA);
    expect(brief.severity).toBe('P1-STAT');
    expect(brief.background).toContain('K+ 6.5');
    expect(brief.assessment).toContain('CRITICAL HYPERKALEMIA');
    expect(brief.situation).toContain('BED 2C');
  });

  it('Post-Op Septic Shock rates P1-STAT (multi-derangement)', () => {
    const parsed: ParsedShorthand = parseShorthand(SEPTIC_SHOCK);
    expect(parsed.severity).toBe('P1-STAT');
    const brief: SbarBrief = triage(SEPTIC_SHOCK);
    expect(brief.background).toContain('LACTATE 4.8');
    expect(brief.background).toContain('BP 82/40');
    expect(brief.background).toContain('HR 148');
    expect(brief.background).toContain('SPO2 86%');
    expect(brief.assessment).toContain('LACTIC ACIDOSIS');
    expect(brief.assessment).toContain('HYPOTENSION');
  });

  it('Routine Lab Check rates P3-ROUTINE', () => {
    const parsed: ParsedShorthand = parseShorthand(ROUTINE_LABS);
    expect(parsed.severity).toBe('P3-ROUTINE');
    expect(parsed.location).toBe('BED 12F');
    const brief: SbarBrief = triage(ROUTINE_LABS);
    expect(brief.severity).toBe('P3-ROUTINE');
    expect(brief.background).toContain('HR 76');
    expect(brief.background).toContain('BP 122/78');
    expect(brief.background).toContain('K+ 4.2');
    expect(brief.recommendation).toContain('ROUTINE');
  });

  it('unknown tokens are kept verbatim and never throw', () => {
    const parsed: ParsedShorthand = parseShorthand(
      'HELLO ??WORLD BED 9X SPO2 88% WHATEVER',
    );
    expect(parsed.tokens.map((t) => t.raw)).toContain('HELLO');
    expect(parsed.tokens.map((t) => t.raw)).toContain('??WORLD');
    expect(parsed.tokens.map((t) => t.raw)).toContain('WHATEVER');
    expect(parsed.severity).toBe('P1-STAT'); // SPO2 88% < 90
  });

  it('empty input is handled without throwing', () => {
    const brief: SbarBrief = triage('   ');
    expect(brief.severity).toBe('P3-ROUTINE');
    expect(brief.situation.length).toBeGreaterThan(0);
    expect(brief.background.length).toBeGreaterThan(0);
    expect(brief.assessment.length).toBeGreaterThan(0);
    expect(brief.recommendation.length).toBeGreaterThan(0);
  });

  it('P2-URGENT band: K+ 5.8 with borderline SPO2', () => {
    const brief: SbarBrief = triage('BED 5D K+ 5.8 SPO2 91% HR 88');
    expect(brief.severity).toBe('P2-URGENT');
    expect(brief.assessment).toContain('HYPERKALEMIA');
    expect(brief.recommendation).toContain('15 MIN');
  });
});
