#!/usr/bin/env node
/*
 * Picker rule (docs/standards/console-conventions.md "Console conventions"): every dropdown is a ComboBox from
 * `src/components/dashboard/pickers/` (EnumCombobox / EntityCombobox / ScopeCombobox), and
 * view switches are ViewSegment. This fails on a raw `<select>`, a HeroUI `Select`, or a
 * HeroUI Pro `NativeSelect` anywhere else in the console (and in @academorix/forms' web
 * adapter, which every defineForm select renders through).
 *
 *   node scripts/check-pickers.mjs          (also part of `pnpm lint`)
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";

const here = fileURLToPath(new URL("..", import.meta.url));
const roots = [join(here, "src"), join(here, "../../packages/figentra/forms/src/web")];
const allowed = join(here, "src/components/dashboard/pickers") + sep;

const rules = [
  { re: /<select[\s>]/, why: "native <select> — use EnumCombobox / EntityCombobox" },
  {
    re: /import\s*\{[^}]*\bSelect\b[^}]*\}\s*from\s*["']@heroui\/react["']/s,
    why: "HeroUI Select — use EnumCombobox / EntityCombobox / ScopeCombobox",
  },
  { re: /\bNativeSelect\b/, why: "HeroUI Pro NativeSelect — use EnumCombobox" },
  { re: /from\s*["']@heroui-pro\/react\/native-select["']/, why: "NativeSelect import" },
];

const files = [];
const walk = (d) => {
  for (const name of readdirSync(d)) {
    const p = join(d, name);
    if (statSync(p).isDirectory()) walk(p);
    else if (/\.(tsx?|jsx?)$/.test(name) && !/\.test\./.test(name)) files.push(p);
  }
};
for (const r of roots) walk(r);

const problems = [];
for (const f of files) {
  if (f.startsWith(allowed)) continue;
  const text = readFileSync(f, "utf8");
  for (const { re, why } of rules) {
    const m = re.exec(text);
    if (m) {
      const line = text.slice(0, m.index).split("\n").length;
      problems.push(`${relative(here, f)}:${line}  ${why}`);
    }
  }
}

if (problems.length) {
  console.error(
    `check-pickers: ${problems.length} raw picker(s) outside components/dashboard/pickers/:\n`,
  );
  for (const p of problems) console.error(`  ${p}`);
  console.error("\nSee docs/standards/console-conventions.md → Console conventions → Pickers.");
  process.exit(1);
}
console.log(`check-pickers: ok (${files.length} files)`);
