import { errors, type Page } from "@playwright/test";

import {
  isSummaryUrl,
  judgeLoad,
  nextWaitMs,
  READY_BUDGET_MS,
  readinessError,
  type LoadOutcome,
} from "./console-ready-policy";

/*
 * Loads the console's home and waits for its readiness signal, `GET /onboarding/summary` answering
 * 2xx, on the setup's own budget rather than the per-test timeout (ACA-2236). The rules (what is
 * retried, how long each load waits, the failure message) are in console-ready-policy.ts. No sleep:
 * every wait is on a response or a navigation, bounded by what is left of the budget.
 */

const isTimeout = (e: unknown): boolean => e instanceof errors.TimeoutError;

export class ConsoleReadiness {
  private readonly started = Date.now();
  private readonly deadline: number;
  private readonly outcomes: LoadOutcome[] = [];

  /** `who` names the persona in the failure message; one budget covers every `loadHome` call. */
  constructor(
    private readonly page: Page,
    private readonly who: string,
    budgetMs: number = READY_BUDGET_MS,
  ) {
    this.deadline = this.started + budgetMs;
  }

  /** Load `/` (again, while the budget lasts and a reload is safe) until the summary answers 2xx. */
  async loadHome(): Promise<void> {
    for (;;) {
      const wait = nextWaitMs(this.deadline, Date.now());
      if (wait === 0) throw this.failure();
      const outcome = await this.loadOnce(wait);
      this.outcomes.push(outcome);
      const verdict = judgeLoad(outcome);
      if (verdict === "ready") return;
      if (verdict === "fail") throw this.failure();
    }
  }

  private failure(): Error {
    return readinessError(this.who, this.outcomes, Date.now() - this.started);
  }

  /** One full load of `/`: the summary's status, or no answer within `wait`. */
  private async loadOnce(wait: number): Promise<LoadOutcome> {
    const { page } = this;
    // Armed before the navigation, so an answer that beats `goto` is not missed. GET only: a CORS
    // preflight for the same URL is not the answer.
    const answered = page
      .waitForResponse((r) => r.request().method() === "GET" && isSummaryUrl(r.url()), {
        timeout: wait,
      })
      .then((r): LoadOutcome => ({ kind: "answered", status: r.status() }))
      .catch((e: unknown): LoadOutcome => {
        if (isTimeout(e)) return { kind: "no-answer" };
        throw e;
      });
    try {
      await page.goto("/", { waitUntil: "commit", timeout: wait });
    } catch (e) {
      // A slow document is the same "no answer" the summary wait reports; anything else is real.
      if (!isTimeout(e)) {
        void answered.catch(() => undefined); // not awaited: it would hold the real error for `wait`
        throw e;
      }
    }
    return answered;
  }
}
