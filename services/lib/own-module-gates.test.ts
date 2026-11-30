import { readFileSync } from "node:fs";
import { join } from "node:path";

import { MODULE_SERVER_GATES, type ModuleKey } from "@academorix/api";
import { describe, expect, it } from "vitest";

/*
 * The two `own` module gates answer through the shared gate, never a copy of it (CTO ruling
 * 30 Nov, 22d round 4, ACA-2630): comms/messaging and comms/community `gate.ts` build their answer
 * with makeModuleGate (./module-gate.ts), so an unreadable config answers the last-known value,
 * then the catalogue default, exactly as every other module does. A gate that goes back to its
 * own cache and its own "a failed read is off" fails here. The behaviour itself is tested in
 * ./module-gate.test.ts and ./flag-answer.test.ts, and through the endpoints in each service's
 * gate.test.ts (Encore suites).
 */

const SERVICES = join(__dirname, "..");

const OWN: readonly { key: ModuleKey; file: string }[] = [
  { key: "messages", file: "comms/messaging/gate.ts" },
  { key: "community", file: "comms/community/gate.ts" },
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
  });

  it("keep their stable refusal codes", () => {
    expect(code("comms/messaging/gate.ts")).toMatch(
      /MESSAGING_MODULE_OFF_CODE = "messaging_module_off"/,
    );
    expect(code("comms/community/gate.ts")).toMatch(/APIError\.failedPrecondition\(MODULE_OFF\)/);
  });
});
