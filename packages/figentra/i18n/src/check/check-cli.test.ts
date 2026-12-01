import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { afterAll, describe, expect, it } from "vitest";

/*
 * The command itself, not only its functions: `scripts/check.mjs` exits 1 when a key of the English catalogue is
 * missing from (or empty in) the Arabic one, and 0 when the catalogues agree. The script finds its catalogues
 * and its repository root from its own location, so it runs here in a copy of the package: the script, the check
 * module and the legal detector, a small config, an empty legal review and its (empty) legal-fallback.keys, and two
 * tiny catalogues; the real node_modules are linked in.
 */
const pkg = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const tmp = mkdtempSync(join(tmpdir(), "i18n-check-"));
const fake = join(tmp, "a", "b", "pkg"); // the script's repository root is three levels above the package
for (const dir of ["scripts", "src/check", "locales"])
  mkdirSync(join(fake, dir), { recursive: true });
copyFileSync(join(pkg, "scripts", "check.mjs"), join(fake, "scripts", "check.mjs"));
copyFileSync(join(pkg, "src", "check", "check.ts"), join(fake, "src", "check", "check.ts"));
copyFileSync(
  join(pkg, "src", "check", "legal-detector.ts"),
  join(fake, "src", "check", "legal-detector.ts"),
);
writeFileSync(
  join(fake, "legal-detector.json"),
  JSON.stringify({ reviewed: {}, allow: [], except: {} }),
);
writeFileSync(join(fake, "legal-fallback.keys"), "# approved: en ar\n");
symlinkSync(join(pkg, "node_modules"), join(fake, "node_modules"));
writeFileSync(
  join(fake, "check.config.json"),
  JSON.stringify({
    source: "locales/en.json",
    targets: ["locales/ar.json"],
    allowIdentical: [],
    allow: [],
    shellDirs: [],
    shellFiles: [],
  }),
);

function run(en: Record<string, string>, ar: Record<string, string>) {
  writeFileSync(join(fake, "locales", "en.json"), JSON.stringify(en));
  writeFileSync(join(fake, "locales", "ar.json"), JSON.stringify(ar));
  return spawnSync(process.execPath, [join(fake, "scripts", "check.mjs")], { encoding: "utf8" });
}

afterAll(() => rmSync(tmp, { recursive: true, force: true }));

describe("scripts/check.mjs on the English and Arabic catalogues", () => {
  const en = { "x.title": "Title", "x.save": "Save {name}" };

  it("exits 0 when every English key is translated with the same arguments", () => {
    const r = run(en, { "x.title": "العنوان", "x.save": "احفظ {name}" });
    expect(r.status).toBe(0);
  });

  it("exits 1 and names a key present in en.json and missing from ar.json", () => {
    const r = run(en, { "x.title": "العنوان" });
    expect(r.status).toBe(1);
    expect(r.stderr).toContain('missing "x.save"');
  });

  it("exits 1 for a key that is empty in ar.json", () => {
    const r = run(en, { "x.title": "العنوان", "x.save": "  " });
    expect(r.status).toBe(1);
    expect(r.stderr).toContain('missing "x.save"');
  });

  it("exits 1 when the Arabic message drops an argument", () => {
    const r = run(en, { "x.title": "العنوان", "x.save": "احفظ" });
    expect(r.status).toBe(1);
    expect(r.stderr).toContain('"x.save" uses {}, the source uses {name}');
  });

  it("only warns about a stale extra key in ar.json", () => {
    const r = run(en, { "x.title": "العنوان", "x.save": "احفظ {name}", "x.old": "قديم" });
    expect(r.status).toBe(0);
    expect(r.stderr).toContain("x.old");
  });
});
