import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { encodePng } from "../functions/png-diff.function.mjs";

const runner = fileURLToPath(new URL("../compare-screenshot-runs.mjs", import.meta.url));

const solid = (rgba: number[]) => {
  const data = new Uint8Array(20 * 20 * 4);
  for (let i = 0; i < 400; i++) data.set(rgba, i * 4);
  return encodePng({ width: 20, height: 20, data });
};
const WHITE = solid([255, 255, 255, 255]);
const BLACK = solid([0, 0, 0, 255]);

const put = (path: string, png: Uint8Array) => {
  mkdirSync(join(path, ".."), { recursive: true });
  writeFileSync(path, png);
};

/** A workflow output folder with one English phone run and an empty baselines folder. */
const setup = () => {
  const dir = mkdtempSync(join(tmpdir(), "compare-runs-"));
  const out = join(dir, "e2e-out");
  const baselines = join(dir, "baselines");
  mkdirSync(baselines, { recursive: true });
  put(join(out, "en", "PHONE", "j1-01-home.png"), WHITE);
  return { out, baselines };
};

const run = (args: string[], env: Record<string, string> = {}) =>
  spawnSync(process.execPath, [runner, ...args], {
    encoding: "utf8",
    env: { ...process.env, CI: "", GITHUB_ACTIONS: "", ...env },
  });

describe("compare-screenshot-runs", () => {
  it("notes a run with no reviewed baselines and stays green", () => {
    const { out, baselines } = setup();
    const r = run(["--out", out, "--phone", "PHONE", "--baselines", baselines]);
    expect(r.status).toBe(0);
    expect(r.stdout).toContain("phone-s en light: no reviewed baselines yet (ACA-364)");
  });

  it("records baselines with --update, then passes against them", () => {
    const { out, baselines } = setup();
    const rec = run(["--out", out, "--phone", "PHONE", "--baselines", baselines, "--update"]);
    expect(rec.status).toBe(0);
    expect(existsSync(join(baselines, "phone-s", "en", "light", "j1-01-home.png"))).toBe(true);
    const r = run(["--out", out, "--phone", "PHONE", "--baselines", baselines]);
    expect(r.status).toBe(0);
    expect(r.stdout).toContain("1/1 match (phone-s en light default)");
  });

  it("fails on a changed screen and writes its diff", () => {
    const { out, baselines } = setup();
    put(join(baselines, "phone-s", "en", "light", "j1-01-home.png"), BLACK);
    const r = run(["--out", out, "--phone", "PHONE", "--baselines", baselines]);
    expect(r.status).toBe(1);
    expect(existsSync(join(out, "diffs", "phone-s", "en", "light", "j1-01-home.png"))).toBe(true);
  });

  it("emits a workflow notice under GitHub Actions", () => {
    const { out, baselines } = setup();
    const r = run(["--out", out, "--phone", "PHONE", "--baselines", baselines], {
      GITHUB_ACTIONS: "true",
    });
    expect(r.stdout).toContain("::notice::phone-s en light");
  });

  it("refuses --update in CI and bad arguments", () => {
    const { out, baselines } = setup();
    const base = ["--out", out, "--phone", "PHONE", "--baselines", baselines];
    expect(run([...base, "--update"], { CI: "true" }).status).toBe(2);
    expect(run([...base, "--locales", "fr"]).status).toBe(2);
    expect(run([...base, "--theme", "sepia"]).status).toBe(2);
    expect(run(["--out", out, "--baselines", baselines]).status).toBe(2);
    expect(run(["--phone", "PHONE"]).status).toBe(2);
  });
});
