#!/usr/bin/env node
/*
 * Toggle rule (row 20.1): in HeroUI v3 the clickable element of a Checkbox / Switch / Radio is
 * `X.Content` (React Aria's `XButton` label); the root is only the field wrapper. A `X.Control`
 * placed beside `X.Content` (or a root with no `X.Content`) is a dead click target, so the box,
 * thumb or card padding "needs a second click". Every `X.Control` must sit inside `X.Content`:
 *
 *   <Switch isSelected={on} onChange={setOn}>
 *     <Switch.Content>
 *       <Switch.Control><Switch.Thumb /></Switch.Control>
 *       <Label>…</Label>
 *     </Switch.Content>
 *   </Switch>
 *
 *   node scripts/check-toggles.mjs          (also part of `pnpm lint`)
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const TAG =
  /<(\/?)(Checkbox|Switch|Radio)(?:\.(Content|Control))?(?=[\s/>])((?:[^>"'{}]|"[^"]*"|'[^']*'|\{(?:[^{}]|\{[^{}]*\})*\})*?)(\/?)>/g;

/** Problems (`{ line, why }`) for the toggles a source file imports from `@heroui/react`. */
export function findToggleProblems(src) {
  // react-aria-components' own Radio/Checkbox is the clickable label itself — not checked here.
  const heroui = new Set(
    [...src.matchAll(/import\s*\{([^}]*)\}\s*from\s*["']@heroui\/react["']/g)].flatMap((m) =>
      m[1].split(",").map((s) => s.trim()),
    ),
  );
  const problems = [];
  const lineAt = (i) => src.slice(0, i).split("\n").length;
  const inContent = { Checkbox: 0, Switch: 0, Radio: 0 };
  const roots = [];
  for (const m of src.matchAll(TAG)) {
    const [, close, name, part, , self] = m;
    if (!heroui.has(name)) continue;
    if (!part) {
      if (close) {
        const r = roots.pop();
        if (r && !r.hasContent)
          problems.push({
            line: r.line,
            why: `<${name}> has no ${name}.Content — nothing is clickable`,
          });
      } else if (!self) roots.push({ line: lineAt(m.index), hasContent: false });
    } else if (part === "Content" && !self) {
      if (close) inContent[name]--;
      else {
        inContent[name]++;
        if (roots.length) roots[roots.length - 1].hasContent = true;
      }
    } else if (part === "Control" && !close && inContent[name] <= 0) {
      problems.push({
        line: lineAt(m.index),
        why: `${name}.Control outside ${name}.Content — dead click target`,
      });
    }
  }
  return problems;
}

const here = fileURLToPath(new URL("..", import.meta.url));
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const roots = [
    join(here, "src"),
    join(here, "../../../packages/figentra/forms/src/core/web"),
    join(here, "../../../packages/figentra/analytics/src/core/web"),
    join(here, "../landing/src/components"),
  ];
  const files = [];
  const walk = (d) => {
    for (const name of readdirSync(d)) {
      const p = join(d, name);
      if (statSync(p).isDirectory()) walk(p);
      else if (name.endsWith(".tsx") && !name.includes(".test.")) files.push(p);
    }
  };
  for (const r of roots) walk(r);

  const problems = files.flatMap((f) =>
    findToggleProblems(readFileSync(f, "utf8")).map(
      (p) => `${relative(here, f)}:${p.line}  ${p.why}`,
    ),
  );
  if (problems.length) {
    console.error(`check-toggles: ${problems.length} toggle(s) with a dead click target:\n`);
    for (const p of problems) console.error(`  ${p}`);
    console.error(
      "\nPut X.Control inside X.Content (see the header of scripts/check-toggles.mjs).",
    );
    process.exit(1);
  }
  console.log(`check-toggles: ok (${files.length} files)`);
}
