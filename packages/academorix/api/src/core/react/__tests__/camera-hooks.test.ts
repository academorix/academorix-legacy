/**
 * The camera hooks whose answer is a secret (ACA-2830): the stream key shown once and the phone's own calls (its
 * credential, and its ingest key while it records) keep no settled answer in the mutation cache once nothing reads
 * it, and the phone's calls stay outside the generated cameras group, which would demand an idempotency key the
 * phone does not send (pairing would keep the credential in a replay record).
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

const here = fileURLToPath(new URL(".", import.meta.url));
const read = (file: string) => readFileSync(join(here, file), "utf8");
const cameras = read("../cameras.tsx");
const hookOf = (name: string) =>
  cameras.slice(cameras.indexOf(`export function ${name}(`)).slice(0, 500);

describe("camera hooks that answer a secret (ACA-2830)", () => {
  it("showing the stream key adds an idempotency key, refreshes the stream cameras and audit, keeps nothing", () => {
    expect(hookOf("useShowStreamKey")).toContain(
      'useIdempotentWrite("showStreamKey", { roots: ["streamCameras", "audit"], gcTime: 0 })',
    );
    expect(cameras).not.toContain("useShowStreamKeyMutation as useShowStreamKey");
  });

  it.each([
    ["usePairPhone", "api.pairPhone(input)"],
    ["useCheckPhoneState", "api.phoneState(input)"],
    ["usePhoneRecord", "api.phoneRecord(input)"],
  ])("%s: one call, no retry, nothing kept, no session or key added", (name, call) => {
    const hook = hookOf(name);
    expect(hook).toContain(call);
    expect(hook).toContain("retry: false");
    expect(hook).toContain("gcTime: 0");
    expect(hook).not.toContain("idempotencyKey");
  });

  it("the phone's calls are not generated hooks", () => {
    for (const generated of [
      "usePairPhoneMutation",
      "usePhoneStateMutation",
      "usePhoneRecordMutation",
    ])
      expect(cameras).not.toContain(generated);
    const config: {
      domains: Record<string, { resources: string[]; endpoints?: Record<string, unknown> }>;
    } = JSON.parse(read("../../../../hooks.config.json"));
    const group = config.domains["cameras"];
    expect(group?.resources).not.toContain("phoneCamera");
    for (const endpoint of [
      "facilities.pairPhone",
      "facilities.phoneState",
      "facilities.phoneRecord",
    ])
      expect(Object.keys(group?.endpoints ?? {})).not.toContain(endpoint);
  });
});
