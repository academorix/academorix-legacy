import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { afterEach, describe, expect, it } from "vitest";

const require = createRequire(import.meta.url);
const here = dirname(fileURLToPath(import.meta.url));
const configPath = join(here, "..", "..", "react-native.config.js");
const { INTERCOM_KEYS, intercomLinked } = require("../intercom-linking.cjs");

const allKeys = Object.fromEntries(INTERCOM_KEYS.map((k) => [k, "set"]));

/** Loads react-native.config.js fresh under the given environment. */
function loadConfig(env) {
  const saved = Object.fromEntries(INTERCOM_KEYS.map((k) => [k, process.env[k]]));
  for (const k of INTERCOM_KEYS) delete process.env[k];
  Object.assign(process.env, env);
  try {
    delete require.cache[require.resolve(configPath)];
    return require(configPath);
  } finally {
    for (const [k, v] of Object.entries(saved)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }
}

describe("Intercom linking (ACA-2375)", () => {
  afterEach(() => {
    delete require.cache[require.resolve(configPath)];
  });

  it("links only with all three keys", () => {
    expect(intercomLinked(allKeys)).toBe(true);
    expect(intercomLinked({})).toBe(false);
    for (const k of INTERCOM_KEYS) {
      expect(intercomLinked({ ...allKeys, [k]: "" })).toBe(false);
      expect(intercomLinked({ ...allKeys, [k]: "  " })).toBe(false);
      const { [k]: _omitted, ...rest } = allKeys;
      expect(intercomLinked(rest)).toBe(false);
    }
  });

  it("a build without the keys leaves the SDK out on iOS and Android", () => {
    expect(loadConfig({}).dependencies).toEqual({
      "@intercom/intercom-react-native": { platforms: { ios: null, android: null } },
    });
  });

  it("a build with the keys links it as before", () => {
    expect(loadConfig(allKeys).dependencies).toEqual({});
  });

  it("the config plugin and the runtime ask for the same three keys", () => {
    const appConfig = readFileSync(join(here, "..", "..", "app.config.ts"), "utf8");
    const runtime = readFileSync(
      join(
        here,
        "..",
        "..",
        "src",
        "components",
        "support-chat-runtime",
        "support-chat-runtime.tsx",
      ),
      "utf8",
    );
    for (const k of INTERCOM_KEYS) {
      expect(appConfig).toContain(`process.env.${k}?.trim()`);
      expect(runtime).toContain(`process.env.${k}?.trim()`);
    }
    expect(appConfig).toMatch(/return appId && iosApiKey && androidApiKey/);
    expect(runtime).toMatch(/if \(!ios \|\| !android \|\| !appId\) return null;/);
  });
});
