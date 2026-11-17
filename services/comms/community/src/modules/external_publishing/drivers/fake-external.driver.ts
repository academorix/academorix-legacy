// Academorix file contract:
// Purpose: Implements a fake external publisher that reaches nothing and remembers what it was handed, for tests and a developer's machine.
// Boundary: what fake-external.driver declares and nothing the rest of the external_publishing module owns.
// Runtime: node
// Governing contract: docs/plans/member-standard-2026-11.md
import type { CommunityExternalMode } from "@academorix/domain";

import {
  ExternalPublishError,
  type ExternalChannel,
  type ExternalPublisher,
  type ExternalPublishFailure,
} from "./external-publisher.driver";

/*
 * The fake external publisher: tests and a developer's own machine. It reaches nothing; it
 * remembers what it was handed so a test can read exactly what would have left the academy.
 */

export const FAKE_CHANNELS: readonly ExternalChannel[] = [
  { id: "chn_fake_instagram", name: "Academy on Instagram", service: "instagram", usable: true },
  { id: "chn_fake_facebook", name: "Academy on Facebook", service: "facebook", usable: true },
  { id: "chn_fake_locked", name: "Old page", service: "facebook", usable: false },
];

export class FakeExternalPublisher implements ExternalPublisher {
  readonly key = "fake";
  /** Everything handed over, in order (never a token). */
  readonly sent: { channelId: string; text: string; mode: CommunityExternalMode }[] = [];
  /** The next call fails with this, once. */
  failNext: ExternalPublishFailure | null = null;
  /**
   * The next publish is taken (it lands in `sent`) but never answered, once: a timeout after the
   * provider accepted the post.
   */
  timeoutNext = false;
  /** Runs once, after the next publish was called and before it answers (a test's race window). */
  beforePublish: (() => Promise<void>) | null = null;
  private n = 0;

  private trip(): void {
    const f = this.failNext;
    this.failNext = null;
    if (f) throw new ExternalPublishError(f);
  }

  async channels(_token: string): Promise<ExternalChannel[]> {
    this.trip();
    return FAKE_CHANNELS.map((c) => ({ ...c }));
  }

  async publish(
    _token: string,
    input: { channelId: string; text: string; mode: CommunityExternalMode },
  ): Promise<{ externalRef: string }> {
    this.trip();
    const hook = this.beforePublish;
    this.beforePublish = null;
    if (hook) await hook();
    this.sent.push({ ...input });
    if (this.timeoutNext) {
      this.timeoutNext = false;
      throw new ExternalPublishError("unavailable", true);
    }
    return { externalRef: `fake_post_${++this.n}` };
  }

  reset(): void {
    this.sent.length = 0;
    this.failNext = null;
    this.timeoutNext = false;
    this.beforePublish = null;
  }
}
