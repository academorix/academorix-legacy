#!/usr/bin/env node
/*
 * The radius codemod (cbc6fc6270:docs/plans/radius-and-field-unification.md, section 4): the mapping rows of
 * plan 4.1, the mark rule, the pill listing, side forms, kept helpers, the allow-list, multi-line
 * tags and class lists built with templates, `cn(...)` and `clsx(...)`.
 *   node --test scripts/__tests__/radius-codemod.test.mjs
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import {
  ALLOW_LIST,
  allowScope,
  applyEdits,
  CONSOLE_SRC,
  CONTROL_COMPONENTS,
  countCorners,
  countTree,
  isAllowListed,
  isControlComponent,
  isMarkSized,
  mapCorner,
  maskComments,
  parseCorner,
  planSource,
  planTree,
} from "../radius-codemod.mjs";

const SCRIPT = fileURLToPath(new URL("../radius-codemod.mjs", import.meta.url));

const CONTROL = { control: true, mark: false };
const CONTAINER = { control: false, mark: false };
const MARK = { control: false, mark: true };

/** Plan one sample and apply it: `{ out, plan }`. */
const run = (src) => {
  const plan = planSource(src);
  return { out: applyEdits(src, plan.edits), plan };
};

test("plan 4.1: a control takes rounded-control for every size it names", () => {
  for (const c of [
    "rounded",
    "rounded-sm",
    "rounded-md",
    "rounded-lg",
    "rounded-xl",
    "rounded-field",
  ]) {
    assert.deepEqual(mapCorner(c, CONTROL), {
      action: "rename",
      to: "rounded-control",
      rule: "control",
    });
  }
});

test("plan 4.1: a control with 2xl, 3xl or xs is renamed and listed for a look", () => {
  for (const c of ["rounded-2xl", "rounded-3xl", "rounded-xs"]) {
    const r = mapCorner(c, CONTROL);
    assert.equal(r.to, "rounded-control");
    assert.equal(r.look, true);
  }
});

test("plan 4.1: a container takes rounded-surface for md, lg, xl, 2xl and 3xl", () => {
  for (const c of ["rounded-md", "rounded-lg", "rounded-xl", "rounded-2xl", "rounded-3xl"]) {
    assert.equal(mapCorner(c, CONTAINER).to, "rounded-surface");
  }
});

test("plan 4.1: a container with rounded, sm or xs that is not a mark becomes rounded-control", () => {
  for (const c of ["rounded", "rounded-sm", "rounded-xs"]) {
    assert.equal(mapCorner(c, CONTAINER).to, "rounded-control");
  }
});

test("mark rule: a small container with rounded, sm or xs is listed, not renamed", () => {
  for (const c of ["rounded", "rounded-sm", "rounded-xs"]) {
    const r = mapCorner(c, MARK);
    assert.equal(r.action, "list");
    assert.equal(r.rule, "mark");
  }
  // the rule is for the small classes only: a small box with rounded-lg is still a surface
  assert.equal(mapCorner("rounded-lg", MARK).to, "rounded-surface");
});

test("mark rule: 24 px or smaller on one side, by size-, h- or w-", () => {
  assert.equal(isMarkSized("block size-6 rounded-sm"), true);
  assert.equal(isMarkSized("block size-1 rounded-sm"), true);
  assert.equal(isMarkSized("h-1.5 w-full"), true);
  assert.equal(isMarkSized("w-6 flex-1"), true);
  assert.equal(isMarkSized("w-[18px] h-8"), true);
  assert.equal(isMarkSized("size-7"), false);
  assert.equal(isMarkSized("h-8 w-full"), false);
  assert.equal(isMarkSized("md:size-4 p-3"), false); // a variant is not the base size
  assert.equal(isMarkSized("w-1/2"), false);
});

test("a hand-drawn dot, bar and stripe stay as they are and are listed", () => {
  const src = `<span aria-hidden className="block h-4 w-1.5 -skew-x-12 rounded-xs bg-accent" />`;
  const { out, plan } = run(src);
  assert.equal(out, src);
  assert.equal(plan.decide.length, 1);
  assert.equal(plan.decide[0].kind, "mark");
  assert.equal(plan.decide[0].size, "h-4 w-1.5");
});

test("plan 4.1: rounded-full is kept and listed with its element and size", () => {
  const src = `<span className="grid size-8 place-items-center rounded-full bg-accent-soft">i</span>`;
  const { out, plan } = run(src);
  assert.equal(out, src);
  assert.equal(plan.decide.length, 1);
  assert.equal(plan.decide[0].kind, "pill");
  assert.equal(plan.decide[0].token, "rounded-full");
  assert.equal(plan.decide[0].size, "size-8");
  assert.match(plan.decide[0].element, /<span> container/);
});

test("plan 4.1: rounded-toolbar is rounded-control on a control, listed on a container", () => {
  assert.equal(mapCorner("rounded-toolbar", CONTROL).to, "rounded-control");
  assert.equal(mapCorner("rounded-toolbar", CONTAINER).action, "list");
});

test("plan 4.1: values in brackets are listed, never renamed", () => {
  for (const c of ["rounded-[10px]", "rounded-e-[4px]", "rounded-b-[inherit]"]) {
    assert.equal(mapCorner(c, CONTROL).action, "list");
    assert.equal(mapCorner(c, CONTAINER).rule, "arbitrary");
  }
  const src = `<div className="overflow-hidden rounded-b-[inherit] border-t">x</div>`;
  const { out, plan } = run(src);
  assert.equal(out, src);
  assert.equal(plan.decide[0].kind, "arbitrary");
});

test("plan 4.1: rounded-none and rounded-inherit are kept", () => {
  for (const c of ["rounded-none", "rounded-inherit", "rounded-bl-none", "rounded-t-none"]) {
    assert.equal(mapCorner(c, CONTROL).action, "keep");
    assert.equal(mapCorner(c, CONTAINER).action, "keep");
  }
  const src = `<button className="rounded-none rounded-inherit">x</button>`;
  const { out, plan } = run(src);
  assert.equal(out, src);
  assert.equal(plan.kept, 2);
  assert.equal(plan.decide.length, 0);
});

test("side forms follow the same mapping on the same side", () => {
  assert.equal(mapCorner("rounded-t-2xl", CONTAINER).to, "rounded-t-surface");
  assert.equal(mapCorner("rounded-b-2xl", CONTAINER).to, "rounded-b-surface");
  assert.equal(mapCorner("rounded-t-lg", CONTAINER).to, "rounded-t-surface");
  assert.equal(mapCorner("rounded-es-sm", CONTAINER).to, "rounded-es-control");
  assert.equal(mapCorner("rounded-tl-md", CONTROL).to, "rounded-tl-control");
  assert.equal(mapCorner("rounded-t", CONTAINER).to, "rounded-t-control");
  const src = `<div className="rounded-t-2xl border">x</div>`;
  assert.equal(run(src).out, `<div className="rounded-t-surface border">x</div>`);
});

test("a variant prefix is kept on the renamed class", () => {
  const src = `<div className="rounded-md md:rounded-lg hover:rounded-xl data-[open=true]:rounded-sm">x</div>`;
  assert.equal(
    run(src).out,
    `<div className="rounded-surface md:rounded-surface hover:rounded-surface data-[open=true]:rounded-control">x</div>`,
  );
});

test("parseCorner splits the side from the size", () => {
  assert.deepEqual(parseCorner("rounded"), { side: undefined, size: undefined });
  assert.deepEqual(parseCorner("rounded-lg"), { side: undefined, size: "lg" });
  assert.deepEqual(parseCorner("rounded-t-lg"), { side: "t", size: "lg" });
  assert.deepEqual(parseCorner("rounded-bl-none"), { side: "bl", size: "none" });
  assert.deepEqual(parseCorner("rounded-e-[4px]"), { side: "e", size: "[4px]" });
  assert.deepEqual(parseCorner("rounded-t"), { side: "t", size: undefined });
  assert.deepEqual(parseCorner("rounded-sm"), { side: undefined, size: "sm" });
  assert.deepEqual(parseCorner("rounded-es-sm"), { side: "es", size: "sm" });
});

test("element kind: tags, roles and handlers make a control; anything else is a container", () => {
  const cases = [
    [`<button className="rounded-md">x</button>`, "rounded-control"],
    [`<a href="/x" className="rounded-md">x</a>`, "rounded-control"],
    [`<input className="rounded-lg" />`, "rounded-control"],
    [`<textarea className="rounded-lg" />`, "rounded-control"],
    [`<summary className="rounded-md">x</summary>`, "rounded-control"],
    [`<label className="rounded-md">x</label>`, "rounded-control"],
    [`<div role="tab" className="rounded-md">x</div>`, "rounded-control"],
    [`<li role="menuitem" className="rounded-md">x</li>`, "rounded-control"],
    [`<div role="switch" className="rounded-md">x</div>`, "rounded-control"],
    [`<div onClick={go} className="rounded-md">x</div>`, "rounded-control"],
    [`<div onPress={go} className="rounded-lg">x</div>`, "rounded-control"],
    [`<Button className="rounded-lg">x</Button>`, "rounded-control"],
    [`<div role="region" className="rounded-lg">x</div>`, "rounded-surface"],
    [`<section className="rounded-md">x</section>`, "rounded-surface"],
    [`<Card className="rounded-xl">x</Card>`, "rounded-surface"],
  ];
  for (const [src, want] of cases) {
    assert.ok(run(src).out.includes(want), `${src} -> ${run(src).out}`);
  }
});

test("a multi-line opening tag is read whole, with the control marker on another line", () => {
  const src = [
    "<div",
    `  className="flex items-center rounded-md border"`,
    "  data-x={a > b ? 1 : 2}",
    "  onClick={() => go()}",
    ">",
    "  x",
    "</div>",
  ].join("\n");
  const { out, plan } = run(src);
  assert.ok(out.includes(`flex items-center rounded-control border`));
  assert.equal(plan.renames[0].line, 2);
});

test("a class in a template string is renamed in the literal part", () => {
  const src =
    "<button className={`rounded-md px-3 ${active ? 'bg-accent rounded-lg' : ''} rounded-xl`}>x</button>";
  const { out, plan } = run(src);
  assert.equal(
    out,
    "<button className={`rounded-control px-3 ${active ? 'bg-accent rounded-control' : ''} rounded-control`}>x</button>",
  );
  assert.equal(plan.renames.length, 3);
});

test("cn(...) and clsx(...) arguments are renamed inside their string literals", () => {
  const a = `<div className={cn("rounded-lg border", open && "rounded-t-xl", base)}>x</div>`;
  assert.equal(
    run(a).out,
    `<div className={cn("rounded-surface border", open && "rounded-t-surface", base)}>x</div>`,
  );
  const b = `<button className={clsx("rounded-md", { "rounded-lg": on })}>x</button>`;
  assert.equal(
    run(b).out,
    `<button className={clsx("rounded-control", { "rounded-control": on })}>x</button>`,
  );
});

test("what cannot be decided is listed: a class built from a value", () => {
  const src = "<div className={`rounded-${size} p-2`}>x</div>";
  const { out, plan } = run(src);
  assert.equal(out, src);
  assert.equal(plan.decide.length, 1);
  assert.equal(plan.decide[0].kind, "dynamic");
});

test("what cannot be decided is listed: a constant, a variant map, a slot prop", () => {
  const constant = `const CHIP = "inline-flex rounded-md border px-2";`;
  const c = run(constant);
  assert.equal(c.out, constant);
  assert.equal(c.plan.decide[0].kind, "outside-tag");

  const map = `const V = { primary: { className: "rounded-lg font-semibold" } };`;
  assert.equal(run(map).plan.decide[0].kind, "outside-tag");

  const slot = `<Select classNames={{ trigger: "rounded-lg" }} className="rounded-md">x</Select>`;
  const s = run(slot);
  assert.equal(s.plan.decide.length, 1);
  assert.equal(s.plan.decide[0].kind, "slot");
  assert.ok(s.out.includes(`classNames={{ trigger: "rounded-lg" }}`));
  assert.ok(s.out.includes(`className="rounded-surface"`));
});

test("a tag nested in a prop is its own element", () => {
  const src = `<Row icon={<span className="rounded-md" />} className="rounded-lg" onPress={go}>x</Row>`;
  assert.equal(
    run(src).out,
    `<Row icon={<span className="rounded-surface" />} className="rounded-control" onPress={go}>x</Row>`,
  );
});

test("comments, a bare word and an identifier named rounded are not corner classes", () => {
  const src = [
    "// a rounded-md card",
    "/* rounded-lg */",
    "const rounded = a !== b;",
    "const x = rounded ? 1 : 2;",
    `<p>{x}</p> {/* rounded-xl */}`,
    `<a href="https://example.com/rounded-md">u</a>`,
  ].join("\n");
  const c = countCorners(src);
  assert.equal(c.other, 1); // only the class-shaped text inside the URL string; no comment, no identifier
  assert.equal(maskComments(src).length, src.length);
  assert.equal(countCorners(`<p className="rounded bg-x">x</p>`).other, 1);
});

test("the counter: three roles, side forms, none and inherit do not count", () => {
  const ok = [
    `<div className="rounded-control rounded-surface rounded-full rounded-none rounded-inherit">x</div>`,
    `<div className="rounded-t-surface rounded-b-control rounded-bl-none rounded-es-surface">x</div>`,
  ].join("\n");
  assert.deepEqual(countCorners(ok), { other: 0, full: 1, arbitrary: 0 });
});

test("the counter: every other class counts, rounded-full has its own count", () => {
  const src = `<div className="rounded rounded-sm rounded-md rounded-lg rounded-xl rounded-2xl rounded-3xl rounded-xs rounded-field rounded-t-lg rounded-e-[4px] rounded-concentric">x</div><i className="rounded-full" />`;
  assert.deepEqual(countCorners(src), { other: 12, full: 1, arbitrary: 1 });
});

test("the counter: arbitrary radii count with side forms", () => {
  const src = `<i className="rounded-[10px] rounded-e-[4px] rounded-b-[inherit] rounded-tl-[var(--r)]" />`;
  assert.equal(countCorners(src).arbitrary, 4);
});

test("an allow-listed file is skipped, by path and by folder", () => {
  assert.equal(isAllowListed("components/onboarding/desktop-welcome.tsx"), true);
  assert.equal(isAllowListed("components/dashboard/settings/branding-editor/editor.tsx"), true);
  assert.equal(isAllowListed("components/dashboard/settings/kit.tsx"), false);
  assert.equal(isAllowListed("components/auth/auth-frame.tsx"), false);
  assert.equal(isAllowListed("components/onboarding/desktop-welcome.tsx", []), false);
});

test("every allow-list entry has a path and a reason", () => {
  assert.ok(ALLOW_LIST.length > 0);
  for (const e of ALLOW_LIST) {
    assert.ok(e.path && !e.path.startsWith("/") && !e.path.startsWith("src/"), e.path);
    assert.ok(e.reason.length > 10, `${e.path} has no reason`);
  }
});

test("renaming twice changes nothing the second time", () => {
  const src = `<button className="rounded-lg">x</button><div className="rounded-md">y</div>`;
  const once = run(src).out;
  const twice = run(once);
  assert.equal(twice.out, once);
  assert.equal(twice.plan.renames.length, 0);
});

test("generics and comparisons are not read as tags", () => {
  const src = [
    'const [a, setA] = useState<string>("rounded-md");',
    "const ok = a < b && c > d;",
    `const x = <Foo className="rounded-md" />;`,
  ].join("\n");
  const { plan } = run(src);
  assert.equal(plan.decide.filter((d) => d.kind === "outside-tag").length, 1);
  assert.equal(plan.renames.length, 1);
});

// ---- review fixes (R1-02, second commit)

test("the allow-list applies under a partial --root, read against the console's src", () => {
  const auth = join(CONSOLE_SRC, "components/auth");
  const scope = allowScope(auth);
  assert.equal(scope.allow, ALLOW_LIST);
  assert.equal(scope.base, CONSOLE_SRC);
  const { files, skipped } = planTree(auth, scope.allow, scope.base);
  assert.equal(skipped, 2); // slides.tsx and carousel.tsx
  assert.ok(
    files.every((f) => !/slides|carousel/.test(f.rel)),
    "an exempt file was planned",
  );
  const whole = countTree(auth, [], auth);
  const guarded = countTree(auth, scope.allow, scope.base);
  assert.ok(guarded.other < whole.other, "the exempt files must not be counted");
  // a single exempt file as the root is skipped too
  const one = allowScope(join(CONSOLE_SRC, "components/auth/slides.tsx"));
  assert.equal(
    planTree(join(CONSOLE_SRC, "components/auth/slides.tsx"), one.allow, one.base).skipped,
    1,
  );
});

test("outside the console's src (the Ops console) there is no allow-list", () => {
  const ops = fileURLToPath(new URL("../../../ops/src", import.meta.url));
  assert.deepEqual(allowScope(ops), { allow: [], base: ops });
  // a sibling folder whose name starts like src is not inside it
  assert.deepEqual(allowScope(`${CONSOLE_SRC}-x`).allow, []);
});

test("the CLI skips exempt files under a partial root and refuses a bad --root", () => {
  const runCli = (...args) => spawnSync(process.execPath, [SCRIPT, ...args], { encoding: "utf8" });
  const partial = runCli("--root", join(CONSOLE_SRC, "components/auth"), "--summary");
  assert.equal(partial.status, 0);
  assert.match(partial.stdout, /files skipped by the allow-list: 2/);
  for (const args of [["--root"], ["--root", "--summary"], ["--summary", "--root"]]) {
    const r = runCli(...args);
    assert.equal(r.status, 2, args.join(" "));
    assert.match(r.stderr, /--root needs a directory/);
    assert.match(r.stderr, /usage: node scripts\/radius-codemod\.mjs/);
  }
  assert.equal(runCli("--nope").status, 2);
  assert.equal(runCli("--write", "--dry-run").status, 2);
});

test("a corner class on an interactive component part is a control's", () => {
  // every member of the set, as the last segment of a name and as a dotted part
  for (const name of CONTROL_COMPONENTS) {
    assert.equal(isControlComponent(name), true, name);
    assert.equal(isControlComponent(`Group.${name}`), true, `Group.${name}`);
    const src = `<${name} className="rounded-lg">x</${name}>`;
    assert.equal(run(src).out, `<${name} className="rounded-control">x</${name}>`, name);
  }
  for (const name of [
    "Tooltip.Trigger",
    "Disclosure.Trigger",
    "CheckboxButtonGroup.Item",
    "CopyButton",
    "SubmitButton",
    "NavLink",
    "ExternalLink",
  ]) {
    assert.equal(isControlComponent(name), true, name);
  }
  // groups, cards and other containers stay containers
  for (const name of ["CheckboxGroup", "RadioGroup", "Card", "Card.Content", "Buttons", "Linked"]) {
    assert.equal(isControlComponent(name), false, name);
    assert.equal(
      run(`<${name} className="rounded-lg">x</${name}>`).out.includes("rounded-surface"),
      true,
    );
  }
});

test("the allow-list only reads a star at the end of an entry", () => {
  const list = [{ path: "components/a/*", reason: "a folder, for the test" }];
  assert.equal(isAllowListed("components/a/x.tsx", list), true);
  assert.equal(isAllowListed("components/a/deep/x.tsx", list), true);
  assert.equal(isAllowListed("components/ab/x.tsx", list), false);
  const mid = [{ path: "components/*/x.tsx", reason: "a star inside is not a pattern" }];
  assert.equal(isAllowListed("components/a/x.tsx", mid), false);
  const twice = [{ path: "components/*/*", reason: "a star inside is not a pattern" }];
  assert.equal(isAllowListed("components/a/x.tsx", twice), false);
});

test("a bare rounded at the end of a line inside a multi-line string is a class", () => {
  const src = [
    "<div",
    "  className={`flex items-center",
    "    rounded",
    "    border border-separator ${open ? 'bg-surface rounded' : ''}",
    "    px-2`}",
    ">",
    "  x",
    "</div>",
  ].join("\n");
  const { out, plan } = run(src);
  assert.equal(plan.renames.length, 2);
  assert.ok(out.includes("\n    rounded-control\n"));
  assert.ok(out.includes("'bg-surface rounded-control'"));
  assert.equal(countCorners(src).other, 2);
  const ids = "const rounded = 1;\nconst B = [\n  rounded\n];\nif (rounded) go(rounded);";
  assert.equal(countCorners(ids).other, 0); // identifiers outside strings are not classes
  assert.equal(countCorners("const T = `a\n  b rounded\n`;").other, 1);
});

test("a variable named rounded, after a quote on its line, is not a class", () => {
  const src = `const label = "x"; const rounded = a;\nif (rounded) { y(rounded) }\nconst t = \`\${rounded}\`;`;
  assert.equal(countCorners(src).other, 0);
});

test("a corner class on a Skeleton is listed for deletion, never renamed", () => {
  for (const cls of ["rounded-sm", "rounded-md", "rounded-lg", "rounded", "rounded-xl"]) {
    const src = `<Skeleton className="h-3 w-24 ${cls}" />`;
    const { out, plan } = run(src);
    assert.equal(out, src, cls);
    assert.equal(plan.decide.length, 1);
    assert.equal(plan.decide[0].kind, "skeleton");
    assert.match(plan.decide[0].note, /theme sets the skeleton's corner/);
  }
  // a round skeleton (an avatar) is still the pill review; the helpers stay kept
  assert.equal(run(`<Skeleton className="size-8 rounded-full" />`).plan.decide[0].kind, "pill");
  assert.equal(run(`<Skeleton className="rounded-none" />`).plan.kept, 1);
});

test("a tag that follows JSX text is read as a tag", () => {
  const src = `<p>Hello <b className="rounded-md">x</b></p>`;
  const { out, plan } = run(src);
  assert.equal(out, `<p>Hello <b className="rounded-surface">x</b></p>`);
  assert.equal(plan.decide.length, 0);
  const lines = [
    "<p>",
    "  Press",
    `  <kbd className="rounded-sm px-1">K</kbd>`,
    "  to open (see below)",
    `  <a className="rounded-md" href="/x">help</a>`,
    "</p>",
  ].join("\n");
  const r = run(lines);
  assert.ok(r.out.includes(`<kbd className="rounded-control px-1">`));
  assert.ok(r.out.includes(`<a className="rounded-control" href="/x">`));
  assert.equal(r.plan.decide.length, 0);
});

test("a generic or a comparison is still not a tag", () => {
  const src = [
    `const a = useState<string>("rounded-md");`,
    `const b = x <y;`,
    `const c = Array<{ s: string }>.length;`,
    `const d = i < n && j > k;`,
  ].join("\n");
  const { plan } = run(src);
  assert.equal(plan.renames.length, 0);
  assert.equal(plan.decide.length, 1);
  assert.equal(plan.decide[0].kind, "outside-tag");
});
