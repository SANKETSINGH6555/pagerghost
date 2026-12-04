/**
 * Feature: pocsag-pager-resurrection
 * Property 5: Queue drain order and deduplication
 *
 * For any sequence of frames with arbitrary severities and arbitrary
 * (possibly duplicated) Message IDs buffered while offline, draining
 * after reconnect yields frames in strict priority order P1-STAT before
 * P2-URGENT before P3-ROUTINE, in FIFO arrival order within each tier,
 * with no Message ID appearing more than once in the drained output or
 * in the union of drained output and the previously delivered set.
 *
 * **Validates: Requirements 5.1, 5.2, 5.3, 5.4, 10.2**
 */
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { OfflineQueue } from '../../src/storage/offlineQueue';
import type { EncodedFrame } from '../../src/protocol/pocsag';
import type { SeverityTier } from '../../src/triage/sbarEngine';

const TIERS: readonly SeverityTier[] = [
  'P1-STAT',
  'P2-URGENT',
  'P3-ROUTINE',
];

const TIER_RANK: Record<SeverityTier, number> = {
  'P1-STAT': 0,
  'P2-URGENT': 1,
  'P3-ROUTINE': 2,
};

// ---------------------------------------------------------------------------
// Generators
// ---------------------------------------------------------------------------

/** Minimal EncodedFrame fixture — only the fields the queue reads. */
function makeFrame(messageId: string): EncodedFrame {
  return {
    codewords: [0x7CD215D8 >>> 0],
    messageId,
    address: 123456,
    message: 'FIXTURE',
  };
}

const ID_POOL_SIZE = 5;
const ID_POOL: readonly string[] = Array.from(
  { length: ID_POOL_SIZE },
  (_, i) => `msg-${i}-abcde`,
);

/** A frame with an ID drawn from a small pool (forces duplicates). */
const frameArb: fc.Arbitrary<EncodedFrame> = fc
  .constantFrom(...ID_POOL)
  .map(makeFrame);

/** Severity drawn from the tier enum. */
const tierArb: fc.Arbitrary<SeverityTier> = fc.constantFrom(...TIERS);

interface EnqueueOp {
  readonly severity: SeverityTier;
  readonly frame: EncodedFrame;
}

const enqueueOpsArb: fc.Arbitrary<readonly EnqueueOp[]> = fc.array(
  fc.record<EnqueueOp>({
    severity: tierArb,
    frame: frameArb,
  }),
  { minLength: 0, maxLength: 60 },
);

/** A pre-delivered ID set drawn from the same pool. */
const deliveredArb: fc.Arbitrary<Set<string>> = fc
  .uniqueArray(fc.nat({ max: ID_POOL_SIZE - 1 }), {
    minLength: 0,
    maxLength: ID_POOL_SIZE,
  })
  .map((indices) => new Set(indices.map((i) => ID_POOL[i] as string)));

// ---------------------------------------------------------------------------
// Reference model (independent oracle)
// ---------------------------------------------------------------------------

/**
 * Expected drain result, computed independently of the queue:
 * P1 then P2 then P3; FIFO (arrival order) within tier; skip any ID in
 * the effective delivered set (original ∪ already emitted).
 */
function expectedDrain(
  ops: readonly EnqueueOp[],
  delivered: ReadonlySet<string>,
): readonly string[] {
  const tierQueues: Record<SeverityTier, string[]> = {
    'P1-STAT': [],
    'P2-URGENT': [],
    'P3-ROUTINE': [],
  };
  for (const op of ops) {
    tierQueues[op.severity].push(op.frame.messageId);
  }

  const effective = new Set<string>(delivered);
  const out: string[] = [];
  for (const tier of TIERS) {
    for (const id of tierQueues[tier]) {
      if (effective.has(id)) continue;
      effective.add(id);
      out.push(id);
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// Property
// ---------------------------------------------------------------------------

describe('Property 5: Queue drain order and deduplication', () => {
  it(
    'drains in strict priority order, FIFO within tier, with no duplicate IDs',
    () => {
      fc.assert(
        fc.property(enqueueOpsArb, deliveredArb, (ops, delivered) => {
          const queue = new OfflineQueue();
          const deliveredIds = new Set<string>(delivered);

          // Each op has a distinct frame object; map identity → severity
          // and per-tier arrival order for structural checks.
          const severityByFrame = new Map<EncodedFrame, SeverityTier>();
          const tierArrival: Record<SeverityTier, EncodedFrame[]> = {
            'P1-STAT': [],
            'P2-URGENT': [],
            'P3-ROUTINE': [],
          };
          for (const op of ops) {
            queue.enqueue(op.frame, op.severity);
            severityByFrame.set(op.frame, op.severity);
            tierArrival[op.severity].push(op.frame);
          }

          const drained = queue.drain(deliveredIds);

          // (a) Drain empties the queue.
          expect(queue.size).toBe(0);

          // (b) Exact match against the independent oracle (order +
          //     content: priority, FIFO, dedup all in one).
          const drainedIds = drained.map((f) => f.messageId);
          expect(drainedIds).toEqual(expectedDrain(ops, delivered));

          // (c) Strict priority order on the actual output: P1 before
          //     P2 before P3, verified via the enqueue-time severity.
          let lastRank = -1;
          for (const f of drained) {
            const tier = severityByFrame.get(f);
            expect(tier).toBeDefined();
            const rank = TIER_RANK[tier as SeverityTier];
            expect(rank).toBeGreaterThanOrEqual(lastRank);
            lastRank = rank;
          }

          // (d) FIFO within tier: for each tier, the drained frames of
          //     that tier form a subsequence of that tier's arrival
          //     order (skips are only dedup/delivered drops).
          for (const tier of TIERS) {
            const arrival = tierArrival[tier];
            const drainedOfTier = drained.filter(
              (f) => severityByFrame.get(f) === tier,
            );
            let ai = 0;
            for (const f of drainedOfTier) {
              while (
                ai < arrival.length &&
                arrival[ai] !== f
              ) {
                ai += 1;
              }
              expect(ai).toBeLessThan(arrival.length); // found in order
              ai += 1;
            }
          }

          // (e) No messageId appears twice in the drain.
          expect(new Set(drainedIds).size).toBe(drainedIds.length);

          // (f) No ID is duplicated across drain ∪ delivered.
          const union = new Set<string>([...delivered, ...drainedIds]);
          expect(union.size).toBe(delivered.size + drainedIds.length);

          // (g) Previously delivered ids are skipped.
          for (const id of drainedIds) {
            expect(delivered.has(id)).toBe(false);
          }
        }),
        { numRuns: 100 },
      );
    },
  );
});

// ---------------------------------------------------------------------------
// Example-based edge cases
// ---------------------------------------------------------------------------

describe('OfflineQueue examples', () => {
  it('drains P1 before P2 before P3 regardless of arrival order', () => {
    const q = new OfflineQueue();
    q.enqueue(makeFrame('a'), 'P3-ROUTINE');
    q.enqueue(makeFrame('b'), 'P2-URGENT');
    q.enqueue(makeFrame('c'), 'P1-STAT');
    const drained = q.drain(new Set());
    expect(drained.map((f) => f.messageId)).toEqual(['c', 'b', 'a']);
  });

  it('keeps FIFO within a tier', () => {
    const q = new OfflineQueue();
    q.enqueue(makeFrame('p1-early'), 'P1-STAT');
    q.enqueue(makeFrame('p2-early'), 'P2-URGENT');
    q.enqueue(makeFrame('p1-late'), 'P1-STAT');
    const drained = q.drain(new Set());
    expect(drained.map((f) => f.messageId)).toEqual([
      'p1-early',
      'p1-late',
      'p2-early',
    ]);
  });

  it('skips already-delivered ids and drops in-drain duplicates', () => {
    const q = new OfflineQueue();
    q.enqueue(makeFrame('dup'), 'P1-STAT');
    q.enqueue(makeFrame('dup'), 'P3-ROUTINE');
    q.enqueue(makeFrame('fresh'), 'P2-URGENT');
    const delivered = new Set<string>(['dup']);
    const drained = q.drain(delivered);
    expect(drained.map((f) => f.messageId)).toEqual(['fresh']);
    expect(delivered.has('fresh')).toBe(true);
  });

  it('evicts the oldest P3 on overflow and never drops P1', () => {
    const q = new OfflineQueue();
    for (let i = 0; i < 499; i += 1) {
      q.enqueue(makeFrame(`p1-${i}`), 'P1-STAT');
    }
    q.enqueue(makeFrame('p3-oldest'), 'P3-ROUTINE');
    expect(q.size).toBe(500);

    q.enqueue(makeFrame('p3-new'), 'P3-ROUTINE');
    expect(q.size).toBe(500);

    const drained = q.drain(new Set());
    const ids = drained.map((f) => f.messageId);
    expect(ids).not.toContain('p3-oldest');
    expect(ids).toContain('p3-new');
    expect(ids.filter((id) => id.startsWith('p1-')).length).toBe(499);
  });

  it('rejects new frames when the queue is full of P1 frames', () => {
    const q = new OfflineQueue();
    for (let i = 0; i < 500; i += 1) {
      q.enqueue(makeFrame(`p1-${i}`), 'P1-STAT');
    }
    expect(q.size).toBe(500);
    q.enqueue(makeFrame('overflow'), 'P1-STAT');
    expect(q.size).toBe(500);
    const drained = q.drain(new Set());
    expect(drained.length).toBe(500);
    expect(drained.map((f) => f.messageId)).not.toContain('overflow');
  });

  it('drain on an empty queue yields nothing', () => {
    const q = new OfflineQueue();
    expect(q.drain(new Set())).toEqual([]);
    expect(q.size).toBe(0);
  });
});
