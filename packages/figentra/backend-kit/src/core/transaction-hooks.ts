import { AsyncLocalStorage } from "node:async_hooks";

/*
 * Transaction boundary hooks (ACA-193). Work inside a transaction registers what must happen at
 * its edges: `beforeCommit` runs inside the transaction once the body has finished (a last write,
 * a check that may still refuse and roll everything back); `afterCommit` runs once the commit has
 * landed (publish an event, drop a cache) and never on a rollback.
 *
 *   const tx = defineTransactionHooks();
 *   await tx.run((body) => withTenant(orm, ctx, body), async (em) => {
 *     …writes…
 *     tx.afterCommit(() => cache.invalidate(id));
 *   });
 *
 * `run` wraps any transactional function (the db package's `withTenant` / `withScope` /
 * `withGlobal`): the kit owns the boundary, never the connection. A `run` inside a `run` still
 * opens its own transaction, but its hooks belong to the outermost boundary, so they wait for the
 * outer commit (and never run when the outer one rolls back). Product-free and pure.
 */

export type CommitHook = () => void | Promise<void>;

interface Boundary {
  before: CommitHook[];
  after: CommitHook[];
}

export interface TransactionHooks {
  /**
   * Run `body` in a transaction opened by `open` (which must commit when its callback resolves
   * and roll back when it throws). Before-commit hooks run in order inside the transaction;
   * after-commit hooks run in order after it; an after-commit failure is reported to `onAfterCommitError`
   * and never undoes the commit.
   */
  run<A extends unknown[], T>(
    open: (body: (...args: A) => Promise<T>) => Promise<T>,
    body: (...args: A) => Promise<T>,
  ): Promise<T>;
  /** Inside `run`: runs before the commit. Outside a transaction this throws. */
  beforeCommit(hook: CommitHook): void;
  /** Inside `run`: runs after the commit, not on rollback. Outside a transaction this throws. */
  afterCommit(hook: CommitHook): void;
  /** True while a `run` is active on this async path. */
  active(): boolean;
}

export interface TransactionHooksOptions {
  /** An after-commit hook threw: the commit stands; report it (log a value-free code). */
  onAfterCommitError?: (error: unknown) => void;
}

export function defineTransactionHooks(opts: TransactionHooksOptions = {}): TransactionHooks {
  const store = new AsyncLocalStorage<Boundary>();

  const current = (what: string): Boundary => {
    const b = store.getStore();
    if (!b) throw new Error(`${what} needs an open transaction (call it inside run())`);
    return b;
  };

  return {
    async run(open, body) {
      if (store.getStore()) return open(body); // join: the outer boundary owns the hooks
      const boundary: Boundary = { before: [], after: [] };
      const result = await store.run(boundary, () =>
        open(async (...args) => {
          const value = await body(...args);
          // Hooks may add hooks: drain until none are left.
          while (boundary.before.length) await boundary.before.shift()!();
          return value;
        }),
      );
      for (const hook of boundary.after) {
        try {
          await hook();
        } catch (e) {
          opts.onAfterCommitError?.(e);
        }
      }
      return result;
    },
    beforeCommit(hook) {
      current("beforeCommit").before.push(hook);
    },
    afterCommit(hook) {
      current("afterCommit").after.push(hook);
    },
    active: () => store.getStore() !== undefined,
  };
}
