import { spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { DEFAULT_ACCOUNT } from "../src/config.ts";

/*
 * scripts/ci-context.sh against a fake `aws` CLI (no AWS call), the same harness as
 * infra/platform/test/scripts.test.ts: the worker context comes from the job's values only (no AWS
 * call at all), and the CI stack's context finds the account's GitHub OIDC provider the way the
 * platform's bootstrap records it.
 */

const scripts = join(import.meta.dirname, "..", "scripts");
const PROVIDER = `arn:aws:iam::${DEFAULT_ACCOUNT}:oidc-provider/token.actions.githubusercontent.com`;

const STUB = `#!/usr/bin/env bash
d="$STUB_DIR"
echo "$*" >> "$d/calls"
arg() { local want="$1"; shift; while [ $# -gt 0 ]; do [ "$1" = "$want" ] && { echo "$2"; return; }; shift; done; }
case "$1 $2" in
  "sts get-caller-identity") cat "$d/account" ;;
  "ssm get-parameter")
    [ -f "$d/ssm-error" ] && { echo "AccessDeniedException" >&2; exit 254; }
    [ -f "$d/ssm" ] && cat "$d/ssm" || { echo "ParameterNotFound" >&2; exit 254; } ;;
  "iam get-open-id-connect-provider")
    [ "$(arg --open-id-connect-provider-arn "$@")" = "${PROVIDER}" ] && [ -f "$d/provider" ] \\
      && echo "token.actions.githubusercontent.com" || { echo "NoSuchEntity" >&2; exit 254; } ;;
  *) echo "unexpected aws call: $*" >&2; exit 99 ;;
esac
`;

function fakeAws(f: { account?: string; ssm?: string; ssmError?: boolean; provider?: boolean }) {
  const dir = mkdtempSync(join(tmpdir(), "infra-video-aws-"));
  mkdirSync(join(dir, "bin"));
  writeFileSync(join(dir, "bin", "aws"), STUB);
  chmodSync(join(dir, "bin", "aws"), 0o755);
  writeFileSync(join(dir, "account"), f.account ?? DEFAULT_ACCOUNT);
  writeFileSync(join(dir, "calls"), "");
  if (f.ssm) writeFileSync(join(dir, "ssm"), f.ssm);
  if (f.ssmError) writeFileSync(join(dir, "ssm-error"), "");
  if (f.provider) writeFileSync(join(dir, "provider"), "");
  return { STUB_DIR: dir, PATH: `${join(dir, "bin")}:${process.env.PATH}` };
}

function run(args: string[], env: Record<string, string>) {
  const clean = { ...process.env };
  for (const k of ["GITHUB_SHA", "IMAGE_TAG", "VIDEO_ENCORE_ROLE_ARN", "ACCOUNT", "AWS_REGION"])
    delete clean[k];
  const r = spawnSync("bash", [join(scripts, "ci-context.sh"), ...args], {
    env: { ...clean, ...env },
    encoding: "utf8",
  });
  return { code: r.status, lines: r.stdout.trim().split("\n").filter(Boolean), stderr: r.stderr };
}

/** `-c` / `name=value` pairs → { name: value }. */
const pairs = (lines: string[]) =>
  Object.fromEntries(
    lines
      .filter((_, i) => i % 2 === 1)
      .map((kv) => [kv.slice(0, kv.indexOf("=")), kv.slice(kv.indexOf("=") + 1)]),
  );

const ROLE = `arn:aws:iam::${DEFAULT_ACCOUNT}:role/encore-prod-video-analysis`;

describe("ci-context.sh worker", { timeout: 120_000 }, () => {
  it("prints the worker stack's context from the job's values, one argument per line, no AWS call", () => {
    const env = fakeAws({});
    const r = run(["worker", "production"], {
      ...env,
      GITHUB_SHA: "abc123",
      VIDEO_ENCORE_ROLE_ARN: ROLE,
    });
    expect(r.code).toBe(0);
    expect(r.lines.filter((_, i) => i % 2 === 0).every((l) => l === "-c")).toBe(true);
    expect(pairs(r.lines)).toEqual({
      stage: "production",
      region: "me-central-1",
      imageTag: "abc123",
      encoreServiceRoleArn: ROLE,
    });
    expect(spawnSync("cat", [join(env.STUB_DIR, "calls")], { encoding: "utf8" }).stdout).toBe("");
  });

  it("fails on a missing or malformed value instead of deploying with a placeholder", () => {
    const env = fakeAws({});
    expect(run(["worker", "production"], { ...env, GITHUB_SHA: "abc" }).stderr).toContain(
      "VIDEO_ENCORE_ROLE_ARN is not set",
    );
    expect(
      run(["worker", "production"], { ...env, GITHUB_SHA: "abc", VIDEO_ENCORE_ROLE_ARN: "nope" })
        .code,
    ).toBe(1);
    expect(
      run(["worker", "dev"], { ...env, GITHUB_SHA: "abc", VIDEO_ENCORE_ROLE_ARN: ROLE }).code,
    ).toBe(1);
    expect(run(["worker", "staging"], { ...env, VIDEO_ENCORE_ROLE_ARN: ROLE }).stderr).toContain(
      "IMAGE_TAG",
    );
  });
});

describe("ci-context.sh ci", { timeout: 120_000 }, () => {
  it("takes the provider ARN the platform's bootstrap recorded", () => {
    const arn = `arn:aws:iam::${DEFAULT_ACCOUNT}:oidc-provider/token.actions.githubusercontent.com`;
    const r = run(["ci", "staging,production"], fakeAws({ ssm: arn }));
    expect(r.code).toBe(0);
    expect(pairs(r.lines)).toEqual({
      stack: "ci",
      stages: "staging,production",
      region: "me-central-1",
      githubOidcProviderArn: arn,
    });
  });

  it("else the account's provider (the platform's AcademorixInfraCi made it), else none", () => {
    expect(pairs(run(["ci", "production"], fakeAws({ provider: true })).lines)).toMatchObject({
      githubOidcProviderArn: PROVIDER,
    });
    const none = run(["ci", "production"], fakeAws({}));
    expect(none.code).toBe(0);
    expect(pairs(none.lines).githubOidcProviderArn).toBeUndefined();
  });

  it("refuses credentials for another account, and fails on any other AWS error", () => {
    const other = run(["ci", "staging"], fakeAws({ account: "111111111111" }));
    expect(other.code).toBe(1);
    expect(other.stderr).toContain(`not ${DEFAULT_ACCOUNT}`);
    const denied = run(["ci", "staging"], fakeAws({ ssmError: true }));
    expect(denied.code).toBe(1);
    expect(denied.stderr).toContain("AccessDeniedException");
    expect(run(["ci", "dev"], fakeAws({})).code).toBe(1);
  });
});
