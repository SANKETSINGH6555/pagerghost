/**
 * Offline Queue — RF dead-zone frame buffering with priority drain.
 *
 * Three internal FIFO buffers (one per severity tier). While the pager is
 * in the RF dead zone, frames are enqueued; on reconnect, `drain()` emits
 * them in strict priority order (P1-STAT before P2-URGENT before
 * P3-ROUTINE), FIFO (arrival order) within each tier, deduplicated by
 * Message ID against the caller's delivered set and within a single drain.
 *
 * Pure in-memory logic: no React, no I/O, no side effects outside the
 * instance. Bounded at MAX_QUEUE_SIZE frames; on overflow the oldest
 * P3-ROUTINE frame is dropped first, then the oldest P2-URGENT; P1-STAT
 * frames are never dropped (a new frame is rejected instead when the
 * queue consists solely of P1 frames).
 */

import type { EncodedFrame } from '../protocol/pocsag';
import type { SeverityTier } from '../triage/sbarEngine';

// ---------------------------------------------------------------------------
// Public interface (see design.md — Offline Queue)
// ---------------------------------------------------------------------------

export interface QueuedFrame {
  readonly frame: EncodedFrame;
  readonly severity: SeverityTier;
  readonly messageId: string;
  /** Monotonic sequence counter for FIFO ordering within a tier. */
  readonly arrivedAt: number;
}

// ---------------------------------------------------------------------------
// Queue implementation
// ---------------------------------------------------------------------------

const MAX_QUEUE_SIZE = 500;

const TIER_ORDER: readonly SeverityTier[] = [
  'P1-STAT',
  'P2-URGENT',
  'P3-ROUTINE',
];

/**
 * Tier-aware bounded FIFO queue.
 *
 * Overflow policy (design.md — Error Handling, queue growth):
 * drop the oldest P3-ROUTINE first, then the oldest P2-URGENT, never
 * P1-STAT. If the queue is full of P1 frames, the incoming frame is
 * rejected (not enqueued) so no P1 data is ever lost.
 */
export class OfflineQueue {
  private readonly buffers: Record<SeverityTier, QueuedFrame[]>;
  private nextArrival = 0;
  private rejectedCount = 0;

  constructor() {
    this.buffers = {
      'P1-STAT': [],
      'P2-URGENT': [],
      'P3-ROUTINE': [],
    };
  }

  /** Total number of frames currently buffered across all tiers. */
  get size(): number {
    return (
      this.buffers['P1-STAT'].length +
      this.buffers['P2-URGENT'].length +
      this.buffers['P3-ROUTINE'].length
    );
  }

  /** Number of frames rejected because the queue was full of P1 frames. */
  get rejected(): number {
    return this.rejectedCount;
  }

  /**
   * Buffer a frame while the pager is offline.
   *
   * When the queue is at capacity, the oldest P3-ROUTINE frame is dropped
   * to make room; if no P3 remains, the oldest P2-URGENT is dropped; if
   * the queue holds only P1-STAT frames, the new frame is rejected so
   * that no P1-STAT frame is ever lost.
   */
  enqueue(frame: EncodedFrame, severity: SeverityTier): void {
    if (this.size >= MAX_QUEUE_SIZE) {
      // Try to evict the oldest droppable frame, lowest tier first.
      for (const tier of ['P3-ROUTINE', 'P2-URGENT'] as const) {
        const buffer = this.buffers[tier];
        if (buffer.length > 0) {
          buffer.shift();
          break; // made room
        }
      }
      // No P3/P2 to evict: queue holds only P1-STAT frames. Never drop
      // a P1-STAT frame, so the incoming frame (of any tier) is rejected.
      if (this.size >= MAX_QUEUE_SIZE) {
        this.rejectedCount += 1;
        return;
      }
    }

    const queued: QueuedFrame = {
      frame,
      severity,
      messageId: frame.messageId,
      arrivedAt: this.nextArrival,
    };
    this.nextArrival += 1;
    this.buffers[severity].push(queued);
  }

  /**
   * Drain the queue on reconnect.
   *
   * Emits P1-STAT then P2-URGENT then P3-ROUTINE, FIFO within tier. Any
   * frame whose Message ID is already in `deliveredIds` is skipped;
   * every emitted frame's ID is appended to the set, so duplicates
   * within one drain are also dropped. The queue is emptied.
   */
  drain(deliveredIds: Set<string>): EncodedFrame[] {
    const out: EncodedFrame[] = [];

    for (const tier of TIER_ORDER) {
      const buffer = this.buffers[tier];
      // FIFO by arrival: buffers are push-only and shift from the front,
      // but sort defensively by arrivedAt to guarantee the contract.
      const ordered = [...buffer].sort((a, b) => a.arrivedAt - b.arrivedAt);
      for (const q of ordered) {
        if (deliveredIds.has(q.messageId)) continue;
        deliveredIds.add(q.messageId);
        out.push(q.frame);
      }
      this.buffers[tier] = [];
    }

    return out;
  }

  /** Snapshot of currently queued frames (priority order), for inspection. */
  peek(): readonly QueuedFrame[] {
    const all: QueuedFrame[] = [];
    for (const tier of TIER_ORDER) {
      const ordered = [...this.buffers[tier]].sort(
        (a, b) => a.arrivedAt - b.arrivedAt,
      );
      all.push(...ordered);
    }
    return all;
  }
}
