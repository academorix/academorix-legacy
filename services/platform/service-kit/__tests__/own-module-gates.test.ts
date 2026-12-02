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

const SERVICES = join(__dirname, "../../..");

const OWN: readonly { key: ModuleKey; file: string }[] = [
  {
    key: "messages",
    file: "academorix/messaging/src/modules/messaging/functions/gate.function.ts",
  },
  { key: "community", file: "community/community/src/modules/access/services/gate.service.ts" },
  {
    key: "workforce",
    file: "workforce/workforce/src/modules/workforce/functions/authz.function.ts",
  },
  { key: "mediaday", file: "showcase/mediaday/src/modules/mediaday/functions/authz.function.ts" },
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
      // The shared gate by its `#lib` alias or a relative path, whichever the service uses.
      expect({ file, imports: /from "[^"]*\/module-gate"/.test(src) }).toEqual({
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
    const messaging = code("academorix/messaging/src/modules/messaging/functions/gate.function.ts");
    expect(messaging).toMatch(/gate\.moduleOn\("messages", tenantId\)/);
    expect(messaging).toMatch(/gate\.moduleOnForAcademy\("messages", tenantId\)/);
    expect(messaging).toMatch(/gate\.reset\(\)/);
    const community = code("community/community/src/modules/access/services/gate.service.ts");
    expect(community).toMatch(/gate\.moduleOn\("community", tenantId\)/);
    // The purge's fresh read is the shared gate's store read, which throws rather than fall back.
    expect(community).toMatch(
      /gate\.moduleOnForAcademy\("community", tenantId, \{ fresh: opts\.fresh === true \}\)/,
    );
    expect(community).toMatch(/gate\.forgetTenant\(tenantId\)/);
    expect(community).toMatch(/gate\.reset\(\)/);
    const workforce = code("workforce/workforce/src/modules/workforce/functions/authz.function.ts");
    expect(workforce).toMatch(/return gate\.moduleOn\("workforce", a\.tenantID\);/);
    expect(workforce).toMatch(/if \(!\(await moduleOn\(a\)\)\)/);
    expect(workforce).toMatch(/gate\.reset\(\)/);
    const mediaday = code("showcase/mediaday/src/modules/mediaday/functions/authz.function.ts");
    expect(mediaday).toMatch(/if \(!\(await gate\.moduleOn\("mediaday", a\.tenantID\)\)\)/);
    expect(mediaday).toMatch(/gate\.reset\(\)/);
  });

  it("keep their stable refusal codes", () => {
    expect(code("academorix/messaging/src/modules/messaging/functions/gate.function.ts")).toMatch(
      /MESSAGING_MODULE_OFF_CODE = "messaging_module_off"/,
    );
    expect(code("community/community/src/modules/access/services/gate.service.ts")).toMatch(
      /APIError\.failedPrecondition\(MODULE_OFF\)/,
    );
    expect(code("workforce/workforce/src/modules/workforce/functions/authz.function.ts")).toMatch(
      /"workforce_module_off"/,
    );
    expect(code("showcase/mediaday/src/modules/mediaday/functions/authz.function.ts")).toMatch(
      /"mediaday_module_off"/,
    );
  });
});

/*
 * The gates that are not a module's own row (ACA-2890): each asks the shared gate's moduleOn with
 * the caller's academy, and none reads `moduleFlag` itself, so none keeps a private decision.
 */
const SHARED_CALLERS: readonly { file: string; asks: RegExp }[] = [
  {
    file: "platform/notifications/src/modules/notifications/actions/api.action.ts",
    asks: /if \(await gate\.moduleOn\(m, a\.tenantID\)\) on\.add\(m\);/,
  },
  {
    file: "academorix/assistant/src/modules/capabilities/actions/run.action.ts",
    asks: /if \(moduleKey && !\(await gate\.moduleOn\(moduleKey, a\.tenantID\)\)\)/,
  },
  {
    file: "academorix/wearables/src/modules/wearables/actions/assistant-facts.action.ts",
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
      "platform/notifications/src/modules/notifications/actions/gate.ts",
      "academorix/assistant/src/modules/ai_consent/functions/gate.ts",
      "academorix/wearables/src/modules/wearables/functions/gate.function.ts",
    ]) {
      const src = code(file);
      expect({ file, made: src.match(/\bmakeModuleGate\(/g)?.length ?? 0 }).toEqual({
        file,
        made: 1,
      });
    }
    expect(code("platform/notifications/src/modules/notifications/actions/api.action.ts")).toMatch(
      /import \{ gate \} from "\.\/gate";/,
    );
    expect(code("academorix/assistant/src/modules/capabilities/actions/run.action.ts")).toMatch(
      /import \{ gate \} from "\.\.\/\.\.\/ai_consent\/functions\/gate";/,
    );
    expect(
      code("academorix/wearables/src/modules/wearables/actions/assistant-facts.action.ts"),
    ).toMatch(/import \{ gate \} from "\.\.\/functions\/gate\.function";/);
  });
});
