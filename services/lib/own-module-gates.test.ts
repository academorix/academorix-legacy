import { readFileSync } from "node:fs";
import { join } from "node:path";

import { MODULE_SERVER_GATES, type ModuleKey } from "@academorix/api";
import { describe, expect, it } from "vitest";

/*
 * The `own` module gates answer through the shared gate, never a copy of it (CTO ruling 30 Nov,
 * 22d round 4, ACA-2630; ACA-2890): comms/messaging and comms/community `gate.ts`, and the
 * workforce and mediaday `authz.ts`, build their answer with makeModuleGate (./module-gate.ts), so
 * the global kill switch fails closed and an unreadable config answers the last-known value, then
 * `whenUnknown`, then the catalogue default, exactly as every other module does. The notification
 * categories' modules and the assistant's module-bound capabilities (with the wearables facts
 * source behind them) ask the shared gate too (ACA-2890). A gate that goes back to its own cache,
 * its own read or its own "a failed read is off" fails here. The behaviour itself is tested in
 * ./module-gate.test.ts and ./flag-answer.test.ts, and through the endpoints in each service's
 * gate test (Encore suites).
 */

const SERVICES = join(__dirname, "..");

const OWN: readonly { key: ModuleKey; file: string }[] = [
  { key: "messages", file: "comms/messaging/gate.ts" },
  { key: "community", file: "comms/community/gate.ts" },
  { key: "workforce", file: "academy/workforce/authz.ts" },
  { key: "mediaday", file: "coaching/mediaday/authz.ts" },
];

/** The file's code with comment lines emptied, so prose never counts as code. */
const code = (file: string) =>
  readFileSync(join(SERVICES, file), "utf8")
    .split("\n")
    .map((l) => (/^\s*(\/\/|\/\*|\*)/.test(l) ? "" : l))
    .join("\n");

describe("the own module gates use the shared gate", () => {
  it("are the map's own rows, read from these files", () => {
    for (const { key, file } of OWN) {
      const row = MODULE_SERVER_GATES[key];
      expect({ key, gate: row.gate, reads: "reads" in row ? row.reads : null }).toEqual({
        key,
        gate: "own",
        reads: file,
      });
    }
  });

  it("build their answer with makeModuleGate, reading only their own key", () => {
    for (const { key, file } of OWN) {
      const src = code(file);
      expect({ file, imports: /from "\.\.\/\.\.\/lib\/module-gate"/.test(src) }).toEqual({
        file,
        imports: true,
      });
      expect({ file, made: src.match(/\bmakeModuleGate\(/g)?.length ?? 0 }).toEqual({
        file,
        made: 1,
      });
      const reads = [...src.matchAll(/moduleFlag\(\s*\{\s*key:\s*"([^"]+)"/g)].map((m) => m[1]);
      expect({ file, reads }).toEqual({ file, reads: [key] });
    }
  });

  it("keep no answer cache and no fallback of their own", () => {
    for (const { file } of OWN) {
      const src = code(file);
      expect({ file, cache: /new Map\b/.test(src) }).toEqual({ file, cache: false });
      expect({ file, ttl: /\bTTL_MS\b|30_000/.test(src) }).toEqual({ file, ttl: false });
      expect({ file, offOnFailure: /\bon\s*=\s*false\b/.test(src) }).toEqual({
        file,
        offOnFailure: false,
      });
      expect({ file, ownTimer: /Date\.now\(\)/.test(src) }).toEqual({ file, ownTimer: false });
    }
  });

  it("every answer goes through the shared gate's methods", () => {
    const messaging = code("comms/messaging/gate.ts");
    expect(messaging).toMatch(/gate\.moduleOn\("messages", tenantId\)/);
    expect(messaging).toMatch(/gate\.moduleOnForAcademy\("messages", tenantId\)/);
    expect(messaging).toMatch(/gate\.reset\(\)/);
    const community = code("comms/community/gate.ts");
    expect(community).toMatch(/gate\.moduleOn\("community", tenantId\)/);
    // The purge's fresh read is the shared gate's store read, which throws rather than fall back.
    expect(community).toMatch(
      /gate\.moduleOnForAcademy\("community", tenantId, \{ fresh: opts\.fresh === true \}\)/,
    );
    expect(community).toMatch(/gate\.forgetTenant\(tenantId\)/);
    expect(community).toMatch(/gate\.reset\(\)/);
    const workforce = code("academy/workforce/authz.ts");
    expect(workforce).toMatch(/return gate\.moduleOn\("workforce", a\.tenantID\);/);
    expect(workforce).toMatch(/if \(!\(await moduleOn\(a\)\)\)/);
    expect(workforce).toMatch(/gate\.reset\(\)/);
    const mediaday = code("coaching/mediaday/authz.ts");
    expect(mediaday).toMatch(/if \(!\(await gate\.moduleOn\("mediaday", a\.tenantID\)\)\)/);
    expect(mediaday).toMatch(/gate\.reset\(\)/);
  });

  it("keep their stable refusal codes", () => {
    expect(code("comms/messaging/gate.ts")).toMatch(
      /MESSAGING_MODULE_OFF_CODE = "messaging_module_off"/,
    );
    expect(code("comms/community/gate.ts")).toMatch(/APIError\.failedPrecondition\(MODULE_OFF\)/);
    expect(code("academy/workforce/authz.ts")).toMatch(/"workforce_module_off"/);
    expect(code("coaching/mediaday/authz.ts")).toMatch(/"mediaday_module_off"/);
  });
});

/*
 * The gates that are not a module's own row (ACA-2890): each asks the shared gate's moduleOn with
 * the caller's academy, and none reads `moduleFlag` itself, so none keeps a private decision.
 */
const SHARED_CALLERS: readonly { file: string; asks: RegExp }[] = [
  {
    file: "platform/notifications/api.ts",
    asks: /if \(await gate\.moduleOn\(m, a\.tenantID\)\) on\.add\(m\);/,
  },
  {
    file: "insights/assistant/run.ts",
    asks: /if \(moduleKey && !\(await gate\.moduleOn\(moduleKey, a\.tenantID\)\)\)/,
  },
  {
    file: "coaching/wearables/assistant-facts.ts",
    asks: /moduleOn: \(tenantId\) => gate\.moduleOn\("wearables", tenantId\),/,
  },
];

describe("the notification-category and assistant-capability gates use the shared gate", () => {
  it("ask the shared gate's moduleOn with the caller's academy", () => {
    for (const { file, asks } of SHARED_CALLERS)
      expect({ file, asks: asks.test(code(file)) }).toEqual({ file, asks: true });
  });

  it("read no module flag themselves", () => {
    for (const { file } of SHARED_CALLERS)
      expect({ file, reads: /\bmoduleFlag\(/.test(code(file)) }).toEqual({ file, reads: false });
  });

  it("the gate they ask is made once with makeModuleGate", () => {
    for (const file of [
      "platform/notifications/gate.ts",
      "insights/assistant/gate.ts",
      "coaching/wearables/gate.ts",
    ]) {
      const src = code(file);
      expect({ file, made: src.match(/\bmakeModuleGate\(/g)?.length ?? 0 }).toEqual({
        file,
        made: 1,
      });
    }
    expect(code("platform/notifications/api.ts")).toMatch(/import \{ gate \} from "\.\/gate";/);
    expect(code("insights/assistant/run.ts")).toMatch(/import \{ gate \} from "\.\/gate";/);
    expect(code("coaching/wearables/assistant-facts.ts")).toMatch(
      /import \{ gate \} from "\.\/gate";/,
    );
  });
});
