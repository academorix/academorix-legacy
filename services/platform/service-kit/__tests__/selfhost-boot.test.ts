// Academorix file contract:
// Purpose: the self-host boot assertion (ACA-3982 wave r2): a marked process under a lookalike name, an exact self-hosted name without the marker, an ambiguous marker, and an image whose name is not the host's ACADEMORIX_SELFHOST_ENV_NAME (fix round 1) each refuse to start with one clear error; the two good pairs and Encore Cloud boot; and every service's encore.service.ts calls the assertion with its own name before it declares the Service.
// Boundary: plain Vitest with an injected environment and name (encore.dev mocked, no Encore runtime, no process.env read); the sweep reads the encore.service.ts files as text.
// Runtime: node (vitest)
// Governing contract: Linear ACA-3982; services/platform/service-kit/selfhost-boot.ts
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it, vi } from "vitest";

import { assertSelfhostBoot, selfhostBootError } from "../selfhost-boot";

// The default environment name comes from Encore's appMeta(); plain Vitest has no Encore runtime, and
// every call here passes the name, so the stand-in is never what decides.
vi.mock("encore.dev", () => ({ appMeta: () => ({ environment: { name: "test" } }) }));

const SERVICES_ROOT = fileURLToPath(new URL("../../../", import.meta.url));
const SKIP = new Set(["node_modules", "encore.gen", ".encore"]);

/** Every encore.service.ts under services/ (relative path → text). */
function serviceFiles(dir = SERVICES_ROOT, out = new Map<string, string>()): Map<string, string> {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (SKIP.has(entry.name)) continue;
    const full = join(dir, entry.name);
    if (entry.isDirectory()) serviceFiles(full, out);
    else if (entry.name === "encore.service.ts")
      out.set(full.slice(SERVICES_ROOT.length), readFileSync(full, "utf8"));
  }
  return out;
}

const marked = { ACADEMORIX_SELFHOST: "1" };

describe("assertSelfhostBoot: refuses to start", () => {
  it("the marker on a lookalike name", () => {
    for (const name of [
      "selfhost-dev",
      "production-selfhost-x",
      "PRODUCTION-SELFHOST",
      "production",
    ])
      expect(() => assertSelfhostBoot("files", marked, name), name).toThrow(
        /\[selfhost-boot\] files refuses to start \(marker_without_selfhost_name\)/,
      );
  });

  it("an exact self-hosted name without exactly the marker", () => {
    for (const env of [{}, { ACADEMORIX_SELFHOST: "" }, { ACADEMORIX_SELFHOST: " 1 " }])
      for (const name of ["production-selfhost", "staging-selfhost"])
        expect(() => assertSelfhostBoot("identity", env, name), name).toThrow(
          /identity refuses to start \(selfhost_name_without_marker\)/,
        );
  });

  it("a lookalike self-host name WITHOUT the marker (ACA-3982 r3)", () => {
    for (const name of [
      "selfhost-dev",
      "Production-Selfhost",
      "production-selfhost ",
      "staging-self-host",
      "production-selfhost-eu",
    ]) {
      expect(() => assertSelfhostBoot("files", {}, name), name).toThrow(
        /\[selfhost-boot\] files refuses to start \(selfhost_name_lookalike\): .*looks self-hosted but is not exactly production-selfhost or staging-selfhost/,
      );
      expect(() => assertSelfhostBoot("files", { ACADEMORIX_SELFHOST: "" }, name), name).toThrow(
        /selfhost_name_lookalike/,
      );
    }
  });

  it("an ambiguous marker value on any other name, without echoing the value", () => {
    const error = selfhostBootError("config", { ACADEMORIX_SELFHOST: "true" }, "production");
    expect(error).toMatch(/config refuses to start \(marker_not_exact\)/);
    expect(error).not.toContain("true");
    expect(() => assertSelfhostBoot("config", { ACADEMORIX_SELFHOST: "yes" }, "staging")).toThrow();
  });

  it("an image built under the other name than the host's ACADEMORIX_SELFHOST_ENV_NAME (fix round 1)", () => {
    // academorix-up passes production-selfhost; a staging-selfhost image there never boots.
    expect(() =>
      assertSelfhostBoot(
        "files",
        { ...marked, ACADEMORIX_SELFHOST_ENV_NAME: "production-selfhost" },
        "staging-selfhost",
      ),
    ).toThrow(
      /\[selfhost-boot\] files refuses to start \(host_env_name_mismatch\): ACADEMORIX_SELFHOST_ENV_NAME says this host runs "production-selfhost" but the image was built as "staging-selfhost"/,
    );
    // docker-compose.yml passes staging-selfhost; a production-selfhost image on the staging box never boots.
    expect(() =>
      assertSelfhostBoot(
        "identity",
        { ...marked, ACADEMORIX_SELFHOST_ENV_NAME: "staging-selfhost" },
        "production-selfhost",
      ),
    ).toThrow(/identity refuses to start \(host_env_name_mismatch\)/);
    expect(
      selfhostBootError(
        "files",
        { ...marked, ACADEMORIX_SELFHOST_ENV_NAME: "" },
        "staging-selfhost",
      ),
    ).toMatch(/host_env_name_mismatch/);
  });
});

describe("assertSelfhostBoot: boots", () => {
  it("the two good pairs", () => {
    expect(() => assertSelfhostBoot("files", marked, "production-selfhost")).not.toThrow();
    expect(() => assertSelfhostBoot("files", marked, "staging-selfhost")).not.toThrow();
  });

  it("each good pair with the host naming the same environment (compose and academorix-up)", () => {
    for (const name of ["production-selfhost", "staging-selfhost"])
      expect(
        selfhostBootError("files", { ...marked, ACADEMORIX_SELFHOST_ENV_NAME: name }, name),
        name,
      ).toBeNull();
  });

  it("Encore Cloud, local and test (no marker, a name that is not self-hosted)", () => {
    for (const name of [
      "production",
      "staging",
      "production-aws",
      "staging-aws",
      "pr7",
      "local",
      "test",
    ])
      expect(selfhostBootError("files", {}, name), name).toBeNull();
  });
});

describe("every service runs the boot assertion", () => {
  const files = serviceFiles();

  it("finds the services", () => {
    expect(files.size).toBeGreaterThanOrEqual(50);
  });

  it.each([...files.keys()])(
    "%s calls assertSelfhostBoot with its own name before new Service",
    (rel) => {
      const text = files.get(rel) ?? "";
      const name = /new Service\("([^"]+)"/.exec(text)?.[1];
      expect(name, "declares a Service").toBeTruthy();
      expect(text).toMatch(
        /import \{ assertSelfhostBoot \} from "(#lib|(\.\.\/)+platform\/service-kit)\/selfhost-boot";/,
      );
      const call = text.indexOf(`assertSelfhostBoot(${JSON.stringify(name)});`);
      expect(call, "calls it with the Service's name").toBeGreaterThan(-1);
      expect(call).toBeLessThan(text.indexOf("new Service("));
    },
  );
});
