/**
 * Per-app request meter. Discovery caps the database endpoints at 100
 * requests / week (plus 100 / min flood protection on every tier), counted
 * per application — so across all academies. We alert once per week at 70 %
 * and refuse non-essential calls once the cap is reached.
 */

export type BudgetLevel = "ok" | "warning" | "exhausted" | "uncapped";

export interface BudgetStatus {
  used: number;
  cap: number | null;
  /** 0–1 (null when uncapped). */
  ratio: number | null;
  level: BudgetLevel;
  weekStart: string;
  resetsAt: string;
}

/** Counter storage keyed by ISO week start — a DB row in the backend, a Map in tests. */
export interface BudgetCounterStore {
  get(weekStart: string): Promise<number>;
  add(weekStart: string, n: number): Promise<number>;
}

export interface RequestBudgetOptions {
  weeklyCap: number | null;
  /** Default 0.7. */
  alertRatio?: number;
  store?: BudgetCounterStore;
  now?: () => Date;
  /** Fired once per week when usage first crosses the alert ratio. */
  onAlert?: (s: BudgetStatus) => void | Promise<void>;
}

export interface RequestBudget {
  record(n?: number): Promise<BudgetStatus>;
  status(): Promise<BudgetStatus>;
  /** True when a call may go out now. */
  canSpend(n?: number): Promise<boolean>;
}

const WEEK_MS = 7 * 86_400_000;

/** Monday 00:00 UTC. */
export function isoWeekStart(at: Date): Date {
  const d = new Date(Date.UTC(at.getUTCFullYear(), at.getUTCMonth(), at.getUTCDate()));
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return d;
}

export function budgetStatus(
  used: number,
  cap: number | null,
  weekStart: Date,
  alertRatio = 0.7,
): BudgetStatus {
  const base = {
    used,
    cap,
    weekStart: weekStart.toISOString(),
    resetsAt: new Date(weekStart.getTime() + WEEK_MS).toISOString(),
  };
  if (cap === null) return { ...base, ratio: null, level: "uncapped" };
  const ratio = cap === 0 ? 1 : used / cap;
  return {
    ...base,
    ratio,
    level: ratio >= 1 ? "exhausted" : ratio >= alertRatio ? "warning" : "ok",
  };
}

export function createMemoryCounterStore(): BudgetCounterStore {
  const m = new Map<string, number>();
  return {
    get: async (w) => m.get(w) ?? 0,
    add: async (w, n) => {
      const v = (m.get(w) ?? 0) + n;
      m.set(w, v);
      return v;
    },
  };
}

export function createRequestBudget(o: RequestBudgetOptions): RequestBudget {
  const store = o.store ?? createMemoryCounterStore();
  const now = o.now ?? (() => new Date());
  const ratio = o.alertRatio ?? 0.7;
  const alerted = new Set<string>();
  const week = () => isoWeekStart(now());

  return {
    async record(n = 1) {
      const w = week();
      const used = await store.add(w.toISOString(), n);
      const s = budgetStatus(used, o.weeklyCap, w, ratio);
      if ((s.level === "warning" || s.level === "exhausted") && !alerted.has(s.weekStart)) {
        alerted.add(s.weekStart);
        await o.onAlert?.(s);
      }
      return s;
    },
    async status() {
      const w = week();
      return budgetStatus(await store.get(w.toISOString()), o.weeklyCap, w, ratio);
    },
    async canSpend(n = 1) {
      if (o.weeklyCap === null) return true;
      const w = week();
      return (await store.get(w.toISOString())) + n <= o.weeklyCap;
    },
  };
}
