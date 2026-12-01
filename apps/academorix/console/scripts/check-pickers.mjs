#!/usr/bin/env node
/*
 * Picker rule (apps/academorix/help/src/internal/standards/console-conventions.md "Console conventions"): every dropdown is a ComboBox from
 * `src/components/dashboard/pickers/` (EnumCombobox / EntityCombobox / ScopeCombobox), and
 * view switches are ViewSegment. This fails on a raw `<select>`, a HeroUI `Select`, or a
 * HeroUI Pro `NativeSelect` anywhere else in the console (and in @academorix/forms' web
 * adapter, which every defineForm select renders through).
 *
 * Every picker is searchable (owner decision 2026-11-11, apps/academorix/help/src/internal/standards/ui.md "Choosing a value"),
 * so a raw Select is a non-searchable dropdown and fails lint.
 *
 *   node scripts/check-pickers.mjs          (also part of `pnpm lint`)
 *   node ../console/scripts/check-pickers.mjs --root src --allow src/components/picker.tsx
 *       (the operator: another root, and the file allowed to hold the one picker)
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";

const consoleDir = fileURLToPath(new URL("..", import.meta.url));
const args = process.argv.slice(2);
const flag = (name) => {
  const i = args.indexOf(name);
  return i === -1 ? null : args[i + 1];
};
const rootArg = flag("--root");
const allowArg = flag("--allow");
const here = rootArg ? process.cwd() : consoleDir;
const roots = rootArg
  ? [join(here, rootArg)]
  : [join(here, "src"), join(here, "../../../packages/figentra/forms/src/core/web")];
const allowed = rootArg
  ? join(here, allowArg ?? "")
  : join(here, "src/components/dashboard/pickers") + sep;

const rules = [
  {
    re: /<select[\s>]/,
    why: "native <select> — use the searchable picker (EnumCombobox / EntityCombobox; Picker in ops)",
  },
  {
    re: /import\s*\{[^}]*\bSelect\b[^}]*\}\s*from\s*["']@heroui\/react["']/s,
    why: "HeroUI Select — use the searchable picker (EnumCombobox / EntityCombobox / ScopeCombobox; Picker in ops)",
  },
  { re: /\bNativeSelect\b/, why: "HeroUI Pro NativeSelect — use the searchable picker" },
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
  console.error(`check-pickers: ${problems.length} raw picker(s) outside the shared picker:\n`);
  for (const p of problems) console.error(`  ${p}`);
  console.error(
    "\nSee apps/academorix/help/src/internal/standards/console-conventions.md → Console conventions → Pickers.",
  );
  process.exit(1);
}
console.log(`check-pickers: ok (${files.length} files)`);
