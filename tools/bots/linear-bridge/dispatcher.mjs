// linear-bridge dispatcher: the box's lane dispatcher (`lane list`, `lane nudge <lane> <text>`), run without a shell.
// Tests never use this file; they pass a fake with the same two methods.
import { execFile } from "node:child_process";

// The child never inherits the bots' credentials: lane has no use for them.
const childEnv = () =>
  Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith("LINEAR_BOT_")));

const run = (args, timeout = 20_000) =>
  new Promise((resolve, reject) => {
    execFile("lane", args, { timeout, maxBuffer: 1 << 20, env: childEnv() }, (err, stdout) =>
      err
        ? reject(new Error(`lane ${args[0]} failed${err.code ? ` (${err.code})` : ""}`))
        : resolve(stdout),
    );
  });

export function createLaneDispatcher() {
  return {
    list: () => run(["list"]).catch(() => null),
    nudge: (lane, text) => run(["nudge", lane, text]),
  };
}
