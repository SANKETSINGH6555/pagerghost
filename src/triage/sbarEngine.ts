/**
 * SBAR clinical triage engine — deterministic, fully offline.
 *
 * Parses clinical shorthand into structured findings, assigns exactly one
 * severity tier (fixed priority order, first match wins), and generates a
 * four-part SBAR brief. Pure functions only: no React, no I/O, no
 * Date.now(), no randomness. Same input always yields the same output.
 */

// ---------------------------------------------------------------------------
// Public types (see design.md — Triage Engine interfaces)
// ---------------------------------------------------------------------------

export type SeverityTier = 'P1-STAT' | 'P2-URGENT' | 'P3-ROUTINE';

export type VitalKind = 'BP' | 'HR' | 'SPO2';
export type LabKind = 'K' | 'TROPO' | 'LACTATE' | 'NIHSS';

/** A parsed vital sign (BP, HR, SPO2). */
export interface VitalSign {
  readonly kind: VitalKind;
  /** Human-readable rendering, e.g. "BP 190/100", "HR 118", "SPO2 94%". */
  readonly text: string;
  /** Primary numeric value (systolic for BP, bpm for HR, % for SPO2). */
  readonly value: number;
  /** Secondary value (diastolic BP); undefined otherwise. */
  readonly secondary: number | null;
}

/** A parsed lab value (K+, TROPO, LACTATE, NIHSS). */
export interface LabValue {
  readonly kind: LabKind;
  /** Human-readable rendering, e.g. "K+ 6.5", "TROPO+", "NIHSS 14". */
  readonly text: string;
  /** Numeric value (mmol/L, ng/mL, mmol/L, score). */
  readonly value: number;
}

/** One structured shorthand token. */
export type ShorthandToken =
  | { readonly kind: 'keyword'; readonly raw: string }
  | { readonly kind: 'location'; readonly raw: string }
  | { readonly kind: 'vital'; readonly raw: string; readonly vital: VitalSign }
  | { readonly kind: 'lab'; readonly raw: string; readonly lab: LabValue }
  | { readonly kind: 'unknown'; readonly raw: string };

/** Result of parsing a shorthand line. */
export interface ParsedShorthand {
  readonly tokens: readonly ShorthandToken[];
  readonly vitals: readonly VitalSign[];
  readonly labs: readonly LabValue[];
  readonly location: string | null;
  readonly severity: SeverityTier;
}

/** Four-part SBAR brief. */
export interface SbarBrief {
  readonly situation: string;
  readonly background: string;
  readonly assessment: string;
  readonly recommendation: string;
  readonly severity: SeverityTier;
}

// ---------------------------------------------------------------------------
// Token grammar
// ---------------------------------------------------------------------------

const KEYWORDS = ['STAT', '911', 'CODE'] as const;

const RE_BED_VALUE = /^[A-Z0-9-]+$/;
const RE_NUMBER = /^\d{1,3}$/;
const RE_BP_VALUE = /^(\d{1,3})\/(\d{1,3})$/;
const RE_SPO2_VALUE = /^(\d{1,3})%?$/;
const RE_DECIMAL = /^\d{1,3}(?:\.\d{1,2})?$/;
// Compact single-token forms, e.g. "HR148", "BP190/100", "K+6.5".
const RE_COMPACT_VITAL = /^(BP|HR|SPO2)(\d{1,3})(?:\/(\d{1,3}))?$/;
const RE_COMPACT_LAB = /^(K\+|NIHSS|LACTATE)(\d{1,3}(?:\.\d{1,2})?)$/;

/** Split raw text into whitespace-separated tokens (uppercased). */
function tokenize(text: string): string[] {
  return text
    .trim()
    .split(/\s+/)
    .filter((t) => t.length > 0)
    .map((t) => t.toUpperCase());
}

/** Try to parse tokens[i] (+ optional tokens[i+1]) as a shorthand token. */
function matchToken(
  tokens: readonly string[],
  i: number,
): { token: ShorthandToken; consumed: number } | null {
  const t = tokens[i] as string;
  const next = i + 1 < tokens.length ? (tokens[i + 1] as string) : null;

  // Keyword triggers: STAT / 911 / CODE
  if ((KEYWORDS as readonly string[]).includes(t)) {
    return { token: { kind: 'keyword', raw: t }, consumed: 1 };
  }

  // TROPO+ (single token, or "TROPO +")
  if (t === 'TROPO+' || (t === 'TROPO' && next === '+')) {
    return {
      token: {
        kind: 'lab',
        raw: t === 'TROPO+' ? t : 'TROPO +',
        lab: { kind: 'TROPO', text: 'TROPO+', value: 1 },
      },
      consumed: t === 'TROPO+' ? 1 : 2,
    };
  }

  // BED <loc>
  if (t === 'BED' && next !== null && RE_BED_VALUE.test(next)) {
    return { token: { kind: 'location', raw: `BED ${next}` }, consumed: 2 };
  }

  // K+ <val>
  if ((t === 'K+' || t === 'K') && next !== null && RE_DECIMAL.test(next)) {
    return {
      token: {
        kind: 'lab',
        raw: `K+ ${next}`,
        lab: { kind: 'K', text: `K+ ${next}`, value: Number(next) },
      },
      consumed: 2,
    };
  }

  // BP <sys>/<dia>
  if (t === 'BP' && next !== null) {
    const m = RE_BP_VALUE.exec(next);
    if (m !== null) {
      const sys = Number(m[1]);
      const dia = Number(m[2]);
      return {
        token: {
          kind: 'vital',
          raw: `BP ${next}`,
          vital: {
            kind: 'BP',
            text: `BP ${sys}/${dia}`,
            value: sys,
            secondary: dia,
          },
        },
        consumed: 2,
      };
    }
  }

  // HR <n>
  if (t === 'HR' && next !== null && RE_NUMBER.test(next)) {
    return {
      token: {
        kind: 'vital',
        raw: `HR ${next}`,
        vital: {
          kind: 'HR',
          text: `HR ${next}`,
          value: Number(next),
          secondary: null,
        },
      },
      consumed: 2,
    };
  }

  // SPO2 <n>%
  if (t === 'SPO2' && next !== null) {
    const m = RE_SPO2_VALUE.exec(next);
    if (m !== null) {
      const pct = m[1];
      return {
        token: {
          kind: 'vital',
          raw: `SPO2 ${next}`,
          vital: {
            kind: 'SPO2',
            text: `SPO2 ${pct}%`,
            value: Number(pct),
            secondary: null,
          },
        },
        consumed: 2,
      };
    }
  }

  // NIHSS <n>
  if (t === 'NIHSS' && next !== null && RE_NUMBER.test(next)) {
    return {
      token: {
        kind: 'lab',
        raw: `NIHSS ${next}`,
        lab: { kind: 'NIHSS', text: `NIHSS ${next}`, value: Number(next) },
      },
      consumed: 2,
    };
  }

  // LACTATE <val>
  if (t === 'LACTATE' && next !== null && RE_DECIMAL.test(next)) {
    return {
      token: {
        kind: 'lab',
        raw: `LACTATE ${next}`,
        lab: {
          kind: 'LACTATE',
          text: `LACTATE ${next}`,
          value: Number(next),
        },
      },
      consumed: 2,
    };
  }

  // Compact vital forms: HR148, SPO286, BP190/100
  const cv = RE_COMPACT_VITAL.exec(t);
  if (cv !== null) {
    if (cv[1] === 'BP') {
      const dia = cv[3] ?? '0';
      return {
        token: {
          kind: 'vital',
          raw: t,
          vital: {
            kind: 'BP',
            text: `BP ${cv[2]}/${dia}`,
            value: Number(cv[2]),
            secondary: Number(dia),
          },
        },
        consumed: 1,
      };
    }
    const isSpo2 = cv[1] === 'SPO2';
    return {
      token: {
        kind: 'vital',
        raw: t,
        vital: {
          kind: cv[1] as 'HR' | 'SPO2',
          text: isSpo2 ? `SPO2 ${cv[2]}%` : `HR ${cv[2]}`,
          value: Number(cv[2]),
          secondary: null,
        },
      },
      consumed: 1,
    };
  }

  // Compact lab forms: K+6.5, NIHSS14, LACTATE4.8
  const cl = RE_COMPACT_LAB.exec(t);
  if (cl !== null) {
    const kind = cl[1] as 'K' | 'NIHSS' | 'LACTATE';
    const text =
      kind === 'K' ? `K+ ${cl[2]}` : `${kind} ${cl[2]}`;
    return {
      token: { kind: 'lab', raw: t, lab: { kind, text, value: Number(cl[2]) } },
      consumed: 1,
    };
  }

  return null;
}

// ---------------------------------------------------------------------------
// Severity assignment (fixed priority order, first match wins)
// ---------------------------------------------------------------------------

/** True when the vital crosses the P1-STAT threshold. */
function vitalIsCritical(v: VitalSign): boolean {
  if (v.kind === 'HR') return v.value > 130 || v.value < 50;
  if (v.kind === 'SPO2') return v.value < 90;
  return v.value < 90; // BP systolic
}

/** True when the lab crosses the P1-STAT threshold. */
function labIsCritical(l: LabValue): boolean {
  switch (l.kind) {
    case 'K':
      return l.value > 6.0;
    case 'TROPO':
      return true;
    case 'LACTATE':
      return l.value >= 4.0;
    case 'NIHSS':
      return l.value >= 10;
  }
}

/** True when the vital falls in the abnormal-but-not-critical band. */
function vitalIsUrgent(v: VitalSign): boolean {
  if (v.kind === 'HR') return v.value >= 100 && v.value <= 130;
  if (v.kind === 'SPO2') return v.value >= 90 && v.value <= 92;
  return false; // BP has no P2 band
}

/** True when the lab falls in the abnormal-but-not-critical band. */
function labIsUrgent(l: LabValue): boolean {
  switch (l.kind) {
    case 'K':
      return l.value >= 5.5 && l.value <= 6.0;
    case 'NIHSS':
      return l.value >= 1 && l.value <= 9;
    default:
      return false;
  }
}

function assessSeverity(
  keywords: readonly string[],
  vitals: readonly VitalSign[],
  labs: readonly LabValue[],
): SeverityTier {
  if (keywords.length > 0) return 'P1-STAT';
  if (vitals.some(vitalIsCritical) || labs.some(labIsCritical)) {
    return 'P1-STAT';
  }
  if (vitals.some(vitalIsUrgent) || labs.some(labIsUrgent)) {
    return 'P2-URGENT';
  }
  return 'P3-ROUTINE';
}

// ---------------------------------------------------------------------------
// Parser
// ---------------------------------------------------------------------------

/**
 * Parse clinical shorthand into structured findings. Never throws; unknown
 * tokens are kept verbatim. Deterministic and side-effect free.
 */
export function parseShorthand(text: string): ParsedShorthand {
  const raw = tokenize(text);
  const tokens: ShorthandToken[] = [];
  const vitals: VitalSign[] = [];
  const labs: LabValue[] = [];
  let location: string | null = null;
  const keywords: string[] = [];

  for (let i = 0; i < raw.length; ) {
    const m = matchToken(raw, i);
    if (m !== null) {
      const tok = m.token;
      tokens.push(tok);
      if (tok.kind === 'vital') vitals.push(tok.vital);
      else if (tok.kind === 'lab') labs.push(tok.lab);
      else if (tok.kind === 'keyword') keywords.push(tok.raw);
      else if (tok.kind === 'location' && location === null) {
        location = tok.raw;
      }
      i += m.consumed;
    } else {
      tokens.push({ kind: 'unknown', raw: raw[i] as string });
      i += 1;
    }
  }

  const severity = assessSeverity(keywords, vitals, labs);
  return { tokens, vitals, labs, location, severity };
}

// ---------------------------------------------------------------------------
// Interpretation helpers (SBAR narrative)
// ---------------------------------------------------------------------------

/** Clinical interpretation of a critical/urgent finding. */
function interpretVital(v: VitalSign): string | null {
  if (v.kind === 'HR') {
    if (v.value > 130) return 'SEVERE TACHYCARDIA';
    if (v.value < 50) return 'BRADYCARDIA';
    if (v.value >= 100) return 'TACHYCARDIA';
    return null;
  }
  if (v.kind === 'SPO2') {
    if (v.value < 90) return 'HYPOXEMIA';
    if (v.value <= 92) return 'BORDERLINE HYPOXEMIA';
    return null;
  }
  if (v.value < 90) return 'HYPOTENSION';
  return null;
}

function interpretLab(l: LabValue): string | null {
  switch (l.kind) {
    case 'K':
      if (l.value > 6.0) return 'CRITICAL HYPERKALEMIA';
      if (l.value >= 5.5) return 'HYPERKALEMIA';
      return null;
    case 'TROPO':
      return 'ACUTE MYOCARDIAL INJURY';
    case 'LACTATE':
      return l.value >= 4.0 ? 'LACTIC ACIDOSIS, SEPSIS CONCERN' : null;
    case 'NIHSS':
      if (l.value >= 10) return 'MAJOR STROKE DEFICIT';
      if (l.value >= 1) return 'MINOR STROKE DEFICIT';
      return null;
  }
}

/** The single highest-priority finding, used for the Situation line. */
function topFinding(
  vitals: readonly VitalSign[],
  labs: readonly LabValue[],
): string | null {
  const p1Vital = vitals.find(vitalIsCritical);
  if (p1Vital !== undefined) return p1Vital.text;
  const p1Lab = labs.find(labIsCritical);
  if (p1Lab !== undefined) return p1Lab.text;
  const p2Vital = vitals.find(vitalIsUrgent);
  if (p2Vital !== undefined) return p2Vital.text;
  const p2Lab = labs.find(labIsUrgent);
  if (p2Lab !== undefined) return p2Lab.text;
  const anyVital = vitals[0];
  if (anyVital !== undefined) return anyVital.text;
  const anyLab = labs[0];
  if (anyLab !== undefined) return anyLab.text;
  return null;
}

const RECOMMENDATIONS: Record<SeverityTier, string> = {
  'P1-STAT':
    'RESPOND IMMEDIATELY. ACTIVATE ESCALATION. NOTIFY PHYSICIAN NOW.',
  'P2-URGENT':
    'REVIEW WITHIN 15 MIN. NOTIFY CHARGE NURSE AND MONITOR.',
  'P3-ROUTINE': 'ROUTINE FOLLOW-UP AT NEXT ROUND.',
};

const TIER_LABELS: Record<SeverityTier, string> = {
  'P1-STAT': 'P1-STAT CRITICAL',
  'P2-URGENT': 'P2-URGENT',
  'P3-ROUTINE': 'P3-ROUTINE',
};

// ---------------------------------------------------------------------------
// SBAR brief generation
// ---------------------------------------------------------------------------

/**
 * Parse shorthand and generate the four-part SBAR brief. Deterministic,
 * offline, side-effect free. All four parts are guaranteed non-empty.
 */
export function triage(text: string): SbarBrief {
  const parsed = parseShorthand(text);

  const unknowns = parsed.tokens
    .filter((t): t is Extract<ShorthandToken, { kind: 'unknown' }> =>
      t.kind === 'unknown',
    )
    .map((t) => t.raw);

  // --- Situation: location + highest-priority finding, unknowns verbatim
  const finding = topFinding(parsed.vitals, parsed.labs);
  const parts: string[] = [];
  if (parsed.location !== null) parts.push(parsed.location);
  if (finding !== null) parts.push(finding);
  if (parsed.severity === 'P1-STAT' && parts.length === 0) {
    parts.push('EMERGENCY TRIGGER');
  }
  let situation =
    parts.length > 0 ? parts.join(' - ') : 'NO STRUCTURED FINDINGS';
  if (unknowns.length > 0) {
    situation += ` / RAW: ${unknowns.join(' ')}`;
  }

  // --- Background: full vitals/labs summary
  const bgParts: string[] = [];
  if (parsed.vitals.length > 0) {
    bgParts.push(
      `VITALS: ${parsed.vitals.map((v) => v.text).join(', ')}.`,
    );
  }
  if (parsed.labs.length > 0) {
    bgParts.push(`LABS: ${parsed.labs.map((l) => l.text).join(', ')}.`);
  }
  if (parsed.location !== null) {
    bgParts.push(`LOCATION: ${parsed.location}.`);
  }
  const background =
    bgParts.length > 0
      ? bgParts.join(' ')
      : `NO VITALS OR LABS PARSED. RAW TEXT: ${text.trim() || 'EMPTY'}.`;

  // --- Assessment: tier + interpretation of each abnormal finding
  const assessments: string[] = [TIER_LABELS[parsed.severity]];
  for (const v of parsed.vitals) {
    const note = interpretVital(v);
    if (note !== null) assessments.push(`${v.text} = ${note}`);
  }
  for (const l of parsed.labs) {
    const note = interpretLab(l);
    if (note !== null) assessments.push(`${l.text} = ${note}`);
  }
  if (assessments.length === 1) {
    assessments.push('ALL PARSED VALUES WITHIN NORMAL LIMITS');
  }
  const assessment = assessments.join(' / ');

  // --- Recommendation: tier-keyed action list
  const recommendation = RECOMMENDATIONS[parsed.severity];

  return {
    situation,
    background,
    assessment,
    recommendation,
    severity: parsed.severity,
  };
}
