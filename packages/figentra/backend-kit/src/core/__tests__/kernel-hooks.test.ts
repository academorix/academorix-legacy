import { describe, expect, it } from "vitest";

import { middlewareOrderProblem, orderMiddlewares } from "../middleware-order";
import { defineTransactionHooks } from "../transaction-hooks";

/** A fake transactional opener: commits when the body resolves, rolls back when it throws. */
function fakeTx(log: string[]) {
  return async <T>(body: (em: string) => Promise<T>): Promise<T> => {
    log.push("begin");
    try {
      const v = await body("em");
      log.push("commit");
      return v;
    } catch (e) {
      log.push("rollback");
      throw e;
    }
  };
}

describe("defineTransactionHooks", () => {
  it("runs before-commit inside the transaction and after-commit after it", async () => {
    const log: string[] = [];
    const tx = defineTransactionHooks();
    const v = await tx.run(fakeTx(log), async (em) => {
      log.push(`body ${em}`);
      tx.afterCommit(() => void log.push("after"));
      tx.beforeCommit(() => void log.push("before"));
      return 7;
    });
    expect(v).toBe(7);
    expect(log).toEqual(["begin", "body em", "before", "commit", "after"]);
  });

  it("a before-commit failure rolls back and after-commit never runs", async () => {
    const log: string[] = [];
    const tx = defineTransactionHooks();
    await expect(
      tx.run(fakeTx(log), async () => {
        tx.afterCommit(() => void log.push("after"));
        tx.beforeCommit(() => {
          throw new Error("refused");
        });
      }),
    ).rejects.toThrow("refused");
    expect(log).toEqual(["begin", "rollback"]);
  });

  it("an after-commit failure is reported and the commit stands", async () => {
    const errors: unknown[] = [];
    const log: string[] = [];
    const tx = defineTransactionHooks({ onAfterCommitError: (e) => errors.push(e) });
    const v = await tx.run(fakeTx(log), async () => {
      tx.afterCommit(() => {
        throw new Error("publish failed");
      });
      tx.afterCommit(() => void log.push("second"));
      return "ok";
    });
    expect(v).toBe("ok");
    expect(errors).toHaveLength(1);
    expect(log).toEqual(["begin", "commit", "second"]);
  });

  it("a nested run's hooks wait for the outer commit", async () => {
    const log: string[] = [];
    const tx = defineTransactionHooks();
    await tx.run(fakeTx(log), async () => {
      await tx.run(fakeTx(log), async () => {
        tx.afterCommit(() => void log.push("inner after"));
      });
      log.push("outer body done");
    });
    expect(log).toEqual(["begin", "begin", "commit", "outer body done", "commit", "inner after"]);
  });

  it("hooks outside a transaction throw", () => {
    const tx = defineTransactionHooks();
    expect(tx.active()).toBe(false);
    expect(() => tx.afterCommit(() => {})).toThrow(/open transaction/);
  });
});

describe("orderMiddlewares", () => {
  it("sorts by the shared phase order, stable within a phase", () => {
    const got = orderMiddlewares([
      { name: "impersonation", phase: "session", middleware: "imp" },
      { name: "own", phase: "service", middleware: "own" },
      { name: "principal", phase: "principal", middleware: "pri" },
      { name: "residency", phase: "residency", middleware: "res" },
      { name: "ro-exposed", phase: "read-only", middleware: "ro1" },
      { name: "ro-guard", phase: "read-only", middleware: "ro2" },
    ]);
    expect(got).toEqual(["pri", "ro1", "ro2", "res", "imp", "own"]);
  });

  it("refuses an unknown phase or a name listed twice", () => {
    expect(() => orderMiddlewares([{ name: "x", phase: "nope" as never, middleware: 1 }])).toThrow(
      /unknown phase/,
    );
    expect(() =>
      orderMiddlewares([
        { name: "x", phase: "service", middleware: 1 },
        { name: "x", phase: "service", middleware: 2 },
      ]),
    ).toThrow(/twice/);
  });

  it("names the first entry out of order", () => {
    expect(middlewareOrderProblem(["principal", "read-only", "session"])).toBeNull();
    expect(middlewareOrderProblem(["principal", "session", "residency"])).toEqual({
      at: 2,
      phase: "residency",
    });
  });
});
