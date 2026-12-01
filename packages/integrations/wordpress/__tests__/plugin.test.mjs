/*
 * The WordPress plugin's checks. Run: node --test packages/integrations/wordpress/__tests__
 * Needs only node. The PHP parts (lint and the stand-in WordPress run in harness/smoke.php) run when
 * `php` is installed and are skipped, with the reason, when it is not.
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { buildMo, parsePo, readMo } from "../scripts/tools/po2mo.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const wp = join(here, "..");
const plugin = join(wp, "src", "core", "academorix-widgets");
const repo = join(wp, "..", "..");
const read = (p) => readFileSync(p, "utf8");

const walk = (dir) =>
  readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
const phpFiles = walk(plugin).filter((f) => f.endsWith(".php"));
const phpHas = spawnSync("php", ["-v"]).status === 0;

const KINDS = [
  "trial",
  "timetable",
  "open-day",
  "branches",
  "programmes",
  "register",
  "enquiry",
  "results",
];

/** Removes PHP comments (keeps strings intact). */
function stripComments(src) {
  let out = "";
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (c === "'" || c === '"') {
      let j = i + 1;
      while (j < src.length && src[j] !== c) j += src[j] === "\\" ? 2 : 1;
      out += src.slice(i, j + 1);
      i = j;
    } else if (c === "/" && src[i + 1] === "*") {
      const j = src.indexOf("*/", i + 2);
      out += " ".repeat(0);
      i = j + 1;
    } else if ((c === "/" && src[i + 1] === "/") || c === "#") {
      const j = src.indexOf("\n", i);
      i = j < 0 ? src.length : j - 1;
    } else out += c;
  }
  return out;
}

const ESCAPING = new Set([
  "esc_html",
  "esc_attr",
  "esc_url",
  "esc_url_raw",
  "esc_js",
  "esc_html__",
  "esc_attr__",
  "esc_html_e",
  "esc_attr_e",
  "esc_textarea",
  "wp_kses",
  "wp_kses_post",
  "absint",
  "intval",
  "checked",
  "selected",
  "disabled",
]);

/**
 * The echo / print statements of a PHP source: [text of the expression]. A string-aware scan to the
 * statement's `;`.
 */
function echoStatements(code) {
  const out = [];
  const re = /\b(echo|print)\b\s*/g;
  while (re.exec(code)) {
    let i = re.lastIndex;
    let depth = 0;
    const s = i;
    for (; i < code.length; i++) {
      const c = code[i];
      if (c === "'" || c === '"') {
        const q = c;
        i++;
        while (i < code.length && code[i] !== q) i += code[i] === "\\" ? 2 : 1;
      } else if (c === "(") depth++;
      else if (c === ")") depth--;
      else if (c === ";" && depth === 0) break;
    }
    out.push(code.slice(s, i));
    re.lastIndex = i;
  }
  return out;
}

/** The variables in an expression that are not inside an escaping call (strings skipped). */
function unescapedVariables(expr) {
  const bad = [];
  const stack = []; // function names, or "" for a plain paren
  let name = "";
  for (let i = 0; i < expr.length; i++) {
    const c = expr[i];
    if (c === "'") {
      i++;
      while (i < expr.length && expr[i] !== "'") i += expr[i] === "\\" ? 2 : 1;
      name = "";
    } else if (c === '"') {
      const start = i;
      i++;
      while (i < expr.length && expr[i] !== '"') i += expr[i] === "\\" ? 2 : 1;
      if (/\$[A-Za-z_{]/.test(expr.slice(start, i)))
        bad.push(`interpolated string ${expr.slice(start, i + 1)}`);
      name = "";
    } else if (c === "$") {
      const v = /^\$[A-Za-z_][A-Za-z0-9_]*/.exec(expr.slice(i))?.[0] ?? "$";
      const cast = /\(\s*int\s*\)\s*$/.test(expr.slice(0, i));
      if (!cast && !stack.some((f) => ESCAPING.has(f))) bad.push(v);
      i += v.length - 1;
      name = "";
    } else if (/[A-Za-z0-9_]/.test(c)) name += c;
    else {
      if (c === "(") stack.push(name);
      else if (c === ")") stack.pop();
      if (!/\s/.test(c)) name = "";
    }
  }
  return bad;
}

test("the PHP files are plain PHP: no inline HTML, no short echo tags, a guard on every file", () => {
  assert.ok(phpFiles.length >= 6, "plugin files found");
  for (const f of phpFiles) {
    const src = read(f);
    const rel = relative(plugin, f);
    assert.ok(src.startsWith("<?php"), `${rel} starts with <?php`);
    assert.ok(!src.includes("<?="), `${rel} has no short echo tag`);
    assert.ok(!/\?>\s*\S/.test(src.replace(/\?>\s*$/, "")), `${rel} has no inline HTML after ?>`);
    assert.match(
      src,
      /defined\( ?'ABSPATH' ?\)|WP_UNINSTALL_PLUGIN/,
      `${rel} refuses direct access`,
    );
  }
});

test("every echo of a variable goes through an escaping function", () => {
  let echoes = 0;
  for (const f of phpFiles) {
    const code = stripComments(read(f));
    for (const stmt of echoStatements(code)) {
      echoes++;
      const bad = unescapedVariables(stmt);
      assert.deepEqual(
        bad,
        [],
        `${relative(plugin, f)}: unescaped ${bad.join(", ")} in: ${stmt.trim().slice(0, 120)}`,
      );
    }
    assert.ok(
      !/\b(printf|vprintf|print_r|var_dump|var_export|eval)\s*\(/.test(code),
      `${relative(plugin, f)} has no printf, dump or eval`,
    );
  }
  assert.ok(echoes > 20, "the scan saw the echo statements");
});

test("the escaping scan catches what it should", () => {
  assert.deepEqual(unescapedVariables(" '<p>' . $name . '</p>'"), ["$name"]);
  assert.deepEqual(unescapedVariables(" '<p>' . esc_html( $name ) . '</p>'"), []);
  assert.deepEqual(unescapedVariables(" esc_html( sprintf( __( 'x' ), $name ) )"), []);
  assert.deepEqual(unescapedVariables(' "<p>$name</p>"').length, 1);
  assert.deepEqual(unescapedVariables(" '<a href=\"' . $url . '\">' . esc_html( $t )"), ["$url"]);
});

test("render functions return markup only through escaping functions", () => {
  const src = stripComments(read(join(plugin, "includes", "widgets.php")));
  const body = src.slice(src.indexOf("function academorix_widgets_render("));
  const returns = [...body.matchAll(/return\s+([^;]*);/g)]
    .map((m) => m[1])
    .filter((r) => /<academorix|<p /.test(r));
  assert.ok(returns.length >= 2);
  // $attrs is built from escaped parts only: the next loop checks every append to it.
  for (const r of returns)
    assert.deepEqual(
      unescapedVariables(r).filter((v) => v !== "$attrs"),
      [],
      r,
    );
  const attrs = [...body.matchAll(/\$attrs \.= ([^;]*);/g)].map((m) => m[1]);
  assert.ok(attrs.length >= 4);
  for (const a of attrs) assert.deepEqual(unescapedVariables(a), [], a);
});

test("no remote call from PHP, no secret, no file written", () => {
  for (const f of phpFiles) {
    const code = stripComments(read(f));
    const rel = relative(plugin, f);
    assert.ok(
      !/\b(wp_remote_(get|post|request|head)|wp_safe_remote_\w+|curl_\w+|fsockopen|stream_socket_client|file_get_contents|fopen|file_put_contents|unlink|exec|shell_exec|system|passthru|popen)\s*\(/.test(
        code,
      ),
      `${rel} makes no remote call or file write`,
    );
    assert.ok(
      !/(secret|password)\s*=>/i.test(code.replace(/wp_generate_password/g, "")),
      `${rel} keeps no secret`,
    );
  }
});

test("settings are behind a capability and a nonce, and input is read through sanitizers", () => {
  const settings = stripComments(read(join(plugin, "includes", "settings.php")));
  const bodyOf = (fn) => {
    const body = settings.slice(settings.indexOf(`function ${fn}(`));
    return body.slice(0, body.indexOf("\n}\n"));
  };
  for (const fn of ["academorix_widgets_save_connection", "academorix_widgets_disconnect"]) {
    assert.match(
      bodyOf(fn),
      /current_user_can\( 'manage_options' \)/,
      `${fn} checks the capability`,
    );
    assert.match(bodyOf(fn), /check_admin_referer\(/, `${fn} checks a nonce`);
  }
  const ajax = bodyOf("academorix_widgets_store_status");
  assert.match(ajax, /current_user_can\( 'manage_options' \)/);
  assert.match(ajax, /check_ajax_referer\( 'academorix_widgets_status' \)/);
  assert.match(
    ajax,
    /in_array\( \$result, array\( 'connected', 'not_listed', 'revoked' \), true \)/,
    "only known words are stored",
  );
  const save = bodyOf("academorix_widgets_save_connection");
  assert.match(save, /academorix_widgets_is_key\( \$key \)/, "the key is checked");
  assert.match(save, /academorix_widgets_home_origin\(\) !== \$shop/, "the shop must be this site");
  assert.match(
    settings,
    /function academorix_widgets_page\(\)[\s\S]*?current_user_can\( 'manage_options' \)/,
  );
  assert.match(settings, /settings_fields\( 'academorix_widgets' \)/);
  assert.match(settings, /register_setting\([\s\S]*?sanitize_callback/);
  for (const f of phpFiles) {
    for (const line of stripComments(read(f)).split("\n")) {
      if (!/\$_(GET|POST|REQUEST|SERVER|COOKIE)\b/.test(line)) continue;
      assert.match(
        line,
        /isset\(|sanitize_|absint\(|wp_unslash\(/,
        `${relative(plugin, f)}: raw superglobal: ${line.trim()}`,
      );
    }
  }
});

test("the settings sanitizer never runs on the three internal writes, and the harness applies it (SI7)", () => {
  // The connection answer, the browser's check result and the disconnect write the option through
  // academorix_widgets_store_internal(): the form sanitizer keeps the stored connection and takes only the
  // form's fields, so on these writes it threw the new connection record away (an endless reload loop).
  const settings = stripComments(read(join(plugin, "includes", "settings.php")));
  assert.equal(
    (settings.match(/update_option\(\s*'academorix_widgets'/g) ?? []).length,
    0,
    "settings.php writes the option only through academorix_widgets_store_internal()",
  );
  assert.equal(
    (settings.match(/academorix_widgets_store_internal\(\s*\$o\s*\)/g) ?? []).length,
    3,
    "the three internal writes go around the sanitizer",
  );
  const widgets = stripComments(read(join(plugin, "includes", "widgets.php")));
  const helper = widgets.slice(widgets.indexOf("function academorix_widgets_store_internal("));
  const body = helper.slice(0, helper.indexOf("\n}\n"));
  assert.match(
    body,
    /has_filter\( 'sanitize_option_academorix_widgets', 'academorix_widgets_sanitize_options' \)/,
  );
  assert.match(body, /remove_filter\( 'sanitize_option_academorix_widgets'/);
  assert.match(
    body,
    /add_filter\( 'sanitize_option_academorix_widgets'/,
    "the sanitizer is put back",
  );
  assert.ok(
    body.indexOf("remove_filter(") < body.indexOf("update_option(") &&
      body.indexOf("update_option(") < body.indexOf("add_filter("),
    "removed before the write, restored after",
  );
  // The harness runs the registered sanitizer on update_option like WordPress, so the bug can fail a test.
  const stubs = read(join(here, "harness", "stubs.php"));
  assert.match(
    stubs,
    /function update_option\([^)]*\)\s*\{[^}]*apply_filters\( "sanitize_option_\{\$name\}"/,
  );
  assert.match(stubs, /function register_setting\(/);
  const smoke = read(join(here, "harness", "smoke.php"));
  assert.match(
    smoke,
    /academorix_widgets_register_settings\(\);/,
    "the smoke run registers the sanitizer",
  );
  assert.match(smoke, /the connection answer is kept \(no reconnect loop\)/);
});

test("PHP redirects only with wp_safe_redirect, and keeps no connect code or poll value", () => {
  for (const f of phpFiles) {
    const code = stripComments(read(f));
    assert.ok(!/\bwp_redirect\(/.test(code), `${relative(plugin, f)} uses wp_safe_redirect only`);
    assert.ok(
      !/\b(set_transient|get_transient)\(/.test(code),
      `${relative(plugin, f)}: the one-time values never reach WordPress`,
    );
    assert.ok(
      !/['"](poll|code)['"]\s*=>/.test(code),
      `${relative(plugin, f)} holds no poll or code value`,
    );
  }
});

test("one block.json per widget: names, attributes, server rendering", () => {
  for (const k of KINDS) {
    const p = join(plugin, "blocks", k, "block.json");
    assert.ok(existsSync(p), `${k}/block.json exists`);
    const j = JSON.parse(read(p));
    assert.equal(j.name, `academorix/${k}`);
    assert.equal(j.apiVersion, 3);
    assert.equal(j.textdomain, "academorix-widgets");
    assert.equal(j.editorScript, "academorix-widgets-editor");
    assert.ok(!j.render && !j.script && !j.viewScript, "no front-end script of its own");
    assert.deepEqual(Object.keys(j.attributes).sort(), ["branch", "lang", "look", "mode", "theme"]);
    assert.deepEqual(j.attributes.theme.enum, ["auto", "light", "dark"]);
    assert.deepEqual(j.attributes.look.enum, ["card", "plain", "compact"]);
    assert.deepEqual(j.attributes.mode.enum, ["inline", "button"]);
    assert.equal(j.attributes.lang.default, "auto");
    assert.equal(j.supports.html, false);
    assert.ok(j.title && j.description);
  }
  assert.deepEqual(readdirSync(join(plugin, "blocks")).sort(), [...KINDS].sort());
});

test("the widget list is the platform's: PHP, blocks, the loader and the domain agree", () => {
  const php = read(join(plugin, "includes", "widgets.php"));
  const fromPhp = [
    ...php
      .slice(
        php.indexOf("function academorix_widgets_kinds"),
        php.indexOf("function academorix_widgets_languages"),
      )
      .matchAll(/^\s*'([a-z-]+)'\s*=>\s*__\(/gm),
  ].map((m) => m[1]);
  assert.deepEqual([...fromPhp].sort(), [...KINDS].sort());
  const loader = read(join(repo, "apps/sites/sites/src/assets/embed/loader.src.js"));
  const widgets = [
    ...loader
      .slice(loader.indexOf("const WIDGETS"), loader.indexOf("];", loader.indexOf("const WIDGETS")))
      .matchAll(/"([a-z-]+)"/g),
  ].map((m) => m[1]);
  assert.deepEqual([...widgets].sort(), [...KINDS].sort());
  const dom = read(join(repo, "packages/academorix/domain/src/core/site/site-widget-keys.ts"));
  const kinds = [
    ...dom
      .slice(
        dom.indexOf("export const SAVED_WIDGET_KINDS"),
        dom.indexOf("];", dom.indexOf("export const SAVED_WIDGET_KINDS")),
      )
      .matchAll(/"([a-z-]+)"/g),
  ].map((m) => m[1]);
  assert.deepEqual([...kinds].sort(), [...KINDS].sort());
  const editor = read(join(plugin, "assets", "editor.js"));
  assert.match(editor, /registerBlockType\(\s*["']academorix\/["']\s*\+\s*slug/);
});

test("the fifteen languages are the loader's, in order", () => {
  const loader = read(join(repo, "apps/sites/sites/src/assets/embed/loader.src.js"));
  const langs = [
    ...loader
      .slice(loader.indexOf("const LANGS"), loader.indexOf("];", loader.indexOf("const LANGS")))
      .matchAll(/"([A-Za-z-]+)"/g),
  ].map((m) => m[1]);
  assert.equal(langs.length, 15);
  const php = read(join(plugin, "includes", "widgets.php"));
  const block = php.slice(
    php.indexOf("function academorix_widgets_languages"),
    php.indexOf("function academorix_widgets_bundled_locale"),
  );
  const fromPhp = [...block.matchAll(/^\s*'([A-Za-z-]+)'\s*=>\s*'/gm)].map((m) => m[1]);
  assert.deepEqual(fromPhp, langs);
  const files = php.slice(php.indexOf("function academorix_widgets_bundled_locale"));
  for (const code of langs)
    assert.match(files, new RegExp(`'${code}'\\s*=>`), `a bundled file for ${code}`);
});

test("the pinned loader is the published one (version and hash)", () => {
  const versions = JSON.parse(read(join(repo, "apps/sites/sites/public/embed/versions.json")));
  const php = read(join(plugin, "includes", "widgets.php"));
  const v = /'version'\s*=>\s*'([0-9.]+)'/.exec(php)[1];
  const h = /'integrity'\s*=>\s*'(sha384-[^']+)'/.exec(php)[1];
  assert.equal(v, versions.latest);
  assert.equal(h, versions.versions[v]);
});

test("the header, readme.txt and the zip's version agree, and the readme has the required parts", () => {
  const main = read(join(plugin, "academorix-widgets.php"));
  const header = Object.fromEntries(
    [...main.slice(0, main.indexOf("*/")).matchAll(/^ \* ([A-Za-z ]+):\s*(.+)$/gm)].map((m) => [
      m[1],
      m[2].trim(),
    ]),
  );
  assert.equal(header["Plugin Name"], "Academorix widgets");
  assert.equal(header["Text Domain"], "academorix-widgets");
  assert.equal(header["Domain Path"], "/languages");
  assert.match(header.License, /GPL/);
  assert.ok(Number(header["Requires PHP"].split(".")[0]) >= 7);
  assert.match(header.Description, /Beta/);
  assert.match(
    main,
    new RegExp(`ACADEMORIX_WIDGETS_VERSION', '${header.Version.replace(/\./g, "\\.")}'`),
  );
  const readme = read(join(plugin, "readme.txt"));
  assert.match(readme, /^=== Academorix widgets ===/);
  assert.match(readme, new RegExp(`^Stable tag: ${header.Version.replace(/\./g, "\\.")}$`, "m"));
  for (const h of [
    "Contributors",
    "Tags",
    "Requires at least",
    "Tested up to",
    "Requires PHP",
    "License",
    "License URI",
  ])
    assert.match(readme, new RegExp(`^${h}:`, "m"));
  for (const s of [
    "Description",
    "External services",
    "Installation",
    "Frequently Asked Questions",
    "Changelog",
  ])
    assert.match(readme, new RegExp(`^== ${s} ==$`, "m"), s);
  const short = readme.split("\n").find((l, i) => i > 8 && l.trim() && !l.startsWith("=="));
  assert.ok(short.length <= 150, "short description at most 150 characters");
  const ext = readme.slice(
    readme.indexOf("== External services =="),
    readme.indexOf("== Installation =="),
  );
  for (const word of [
    "loader",
    "browser",
    "publishable key",
    "IP address",
    "cookie",
    "terms",
    "Privacy",
  ])
    assert.match(ext, new RegExp(word, "i"), `external services names: ${word}`);
  assert.match(readme, /\*\*Beta\.\*\*/);
  assert.match(readme, /\[academorix widget="timetable"\]/);
  assert.ok(existsSync(join(plugin, "uninstall.php")));
  assert.match(read(join(plugin, "uninstall.php")), /WP_UNINSTALL_PLUGIN/);
  assert.match(read(join(plugin, "uninstall.php")), /delete_option\( 'academorix_widgets' \)/);
});

/** The msgids the plugin's PHP asks for. */
function phpMsgids() {
  const ids = new Set();
  const re =
    /\b(?:__|_e|esc_html__|esc_attr__|esc_html_e|esc_attr_e)\(\s*(?:'((?:[^'\\]|\\.)*)'|"((?:[^"\\]|\\.)*)")\s*,\s*'academorix-widgets'/g;
  for (const f of phpFiles) {
    const src = read(f);
    let m;
    while ((m = re.exec(src))) ids.add((m[1] ?? m[2]).replace(/\\'/g, "'"));
  }
  return ids;
}

test("the .pot holds exactly the strings the PHP asks for, and the fifteen languages translate each", () => {
  const ids = phpMsgids();
  assert.ok(ids.size >= 40 && ids.size <= 70, `about fifty strings, found ${ids.size}`);
  const pot = parsePo(read(join(plugin, "languages", "academorix-widgets.pot"))).filter(
    ([id]) => id,
  );
  assert.deepEqual(new Set(pot.map(([id]) => id)), ids);
  const expected = [
    "ar",
    "bn_BD",
    "de_DE",
    "en_US",
    "es_ES",
    "fa_IR",
    "fil",
    "fr_FR",
    "hi_IN",
    "ml_IN",
    "pt_BR",
    "ru_RU",
    "tr_TR",
    "ur",
    "zh_CN",
  ];
  for (const loc of expected) {
    const p = join(plugin, "languages", `academorix-widgets-${loc}.po`);
    assert.ok(existsSync(p), `${loc}.po exists`);
    const entries = parsePo(read(p));
    const header = entries.find(([id]) => id === "")[1];
    assert.match(header, new RegExp(`Language: ${loc}\\n`));
    assert.match(header, /charset=UTF-8/);
    const map = new Map(entries.filter(([id]) => id));
    for (const id of ids) {
      const str = map.get(id);
      assert.ok(str && str.trim(), `${loc}: translated "${id.slice(0, 40)}"`);
      assert.equal(
        (str.match(/%s/g) ?? []).length,
        (id.match(/%s/g) ?? []).length,
        `${loc}: %s count in "${id.slice(0, 40)}"`,
      );
      if (
        loc !== "en_US" &&
        !/^(Academorix|Programmes)$/.test(id) &&
        !(loc === "fil" && id === "Publishable key")
      )
        assert.ok(str !== id, `${loc}: "${id.slice(0, 40)}" is not left in English`);
      if (
        loc !== "en_US" &&
        /[A-Za-z]{4,} [a-z]{3,} [a-z]{3,}/.test(str) &&
        ["ar", "bn_BD", "fa_IR", "hi_IN", "ml_IN", "ru_RU", "ur", "zh_CN"].includes(loc)
      )
        assert.ok(
          !/\b(the|your|this|and|with)\b/i.test(str),
          `${loc}: English words in "${str.slice(0, 40)}"`,
        );
    }
    assert.equal(map.size, ids.size, `${loc}: no extra strings`);
  }
  assert.equal(readdirSync(join(plugin, "languages")).filter((f) => f.endsWith(".po")).length, 15);
});

test("the .po to .mo compiler round-trips and msgfmt agrees", () => {
  const po = parsePo(read(join(plugin, "languages", "academorix-widgets-ar.po")));
  const mo = readMo(buildMo(po));
  for (const [id, str] of po) if (str) assert.equal(mo.get(id), str);
  assert.match(mo.get(""), /Language: ar/);
  assert.equal(mo.size, po.filter(([, s]) => s).length);
  const msgfmt = spawnSync("msgfmt", ["--version"]);
  if (msgfmt.status === 0) {
    const out = spawnSync("msgfmt", [
      "--check",
      "-o",
      "-",
      join(plugin, "languages", "academorix-widgets-ru_RU.po"),
    ]);
    assert.equal(out.status, 0, String(out.stderr));
  }
});

test("a Hebrew-style RTL page: the fifteen include ar, ur and fa as right to left, like the loader", () => {
  const loader = read(join(repo, "apps/sites/sites/src/assets/embed/loader.src.js"));
  assert.match(loader, /const RTL = \["ar", "ur", "fa"\]/);
});

test(
  "PHP lint on every plugin file",
  { skip: phpHas ? false : "php is not installed here" },
  () => {
    for (const f of phpFiles) {
      const r = spawnSync("php", ["-l", f]);
      assert.equal(r.status, 0, `${relative(plugin, f)}: ${r.stdout}${r.stderr}`);
    }
  },
);

test(
  "the plugin runs against a stand-in WordPress (render, loader tag, settings, connecting)",
  { skip: phpHas ? false : "php is not installed here" },
  () => {
    const r = spawnSync("php", [join(here, "harness", "smoke.php")], { encoding: "utf8" });
    assert.equal(r.status, 0, r.stderr + r.stdout.slice(-400));
    const lines = r.stdout
      .split("\n")
      .filter(Boolean)
      .map((l) => JSON.parse(l));
    assert.ok(lines.length >= 80, `${lines.length} checks ran`);
    const failed = lines.filter((l) => !l.ok).map((l) => l.name);
    assert.deepEqual(failed, []);
  },
);

test("the editor and classic scripts have no network call and no eval", () => {
  for (const f of ["editor.js", "classic.js"]) {
    const src = read(join(plugin, "assets", f));
    assert.ok(
      !/\b(fetch|XMLHttpRequest|sendBeacon|eval|document\.write|innerHTML)\b|new Function|https?:\/\//.test(
        src.replace(/\/\*[\s\S]*?\*\//g, ""),
      ),
      `${f} makes no request`,
    );
  }
});

test("the settings script makes only the contract's requests, with no credentials, and sends no code to WordPress", () => {
  const src = read(join(plugin, "assets", "admin.js")).replace(/\/\*[\s\S]*?\*\//g, "");
  const paths = [...src.matchAll(/["'](\/sites\/[a-z/-]+)/g)].map((m) => m[1]).sort();
  assert.deepEqual(
    [...new Set(paths)],
    [
      "/sites/connect/left",
      "/sites/connect/poll",
      "/sites/connect/requests",
      "/sites/widget-access",
    ],
  );
  const contract = read(join(repo, "integrations", "CONNECT-CONTRACT.md"));
  for (const p of new Set(paths)) assert.ok(contract.includes(p), `${p} is in the contract`);
  const creds = [...src.matchAll(/credentials: ["']([a-z-]+)["']/g)].map((m) => m[1]).sort();
  assert.deepEqual(
    creds,
    ["omit", "omit", "same-origin"],
    "the two Academorix calls omit credentials; only WordPress's own admin-ajax is same-origin",
  );
  assert.ok(
    !/\b(eval|document\.write|innerHTML|XMLHttpRequest|sendBeacon)\b|new Function/.test(src),
  );
  assert.ok(
    !/https?:\/\/[a-z]/.test(
      src.replace(/\^\(https:\/\/[^\n]*\n/g, "").replace(/\/\^https:[^\n]*\n/g, ""),
    ),
    "no address is written in the script: the API origin comes from PHP",
  );
  // the code and poll values are posted to Academorix and never to WordPress
  assert.ok(!/data\.set\(\s*["'](code|poll)["']/.test(src));
  assert.ok(!/(localStorage|sessionStorage|document\.cookie)/.test(src));
});

test("the left proof (1.1.0, ACA-2625): checked, kept with the key, sent only to left, forgotten with the connection", () => {
  const settings = stripComments(read(join(plugin, "includes", "settings.php")));
  const widgets = stripComments(read(join(plugin, "includes", "widgets.php")));
  const bodyOf = (code, fn) => {
    const body = code.slice(code.indexOf(`function ${fn}(`));
    return body.slice(0, body.indexOf("\n}\n"));
  };
  // The shape is the platform's (a code, a poll value and a left proof share it).
  const domain = read(
    join(repo, "packages", "academorix", "domain", "src", "core", "site", "site-widget-keys.ts"),
  );
  const platform = /WIDGET_CONNECT_SECRET_PATTERN = \/(.+)\/;/.exec(domain)?.[1];
  assert.ok(platform, "the domain pattern is found");
  assert.ok(
    bodyOf(widgets, "academorix_widgets_is_left_proof").includes(`'/${platform}/'`),
    "PHP checks the proof with the domain's pattern",
  );
  assert.match(widgets, /'left_proof' => '',/, "the option has an empty proof by default");
  // Saved only after the shape check; anything else keeps no proof.
  assert.match(
    bodyOf(settings, "academorix_widgets_save_connection"),
    /\$o\['left_proof'\]\s+= academorix_widgets_is_left_proof\( \$proof \) \? \$proof : '';/,
  );
  // Forgotten on Disconnect and when the form changes the address or the key.
  assert.match(bodyOf(settings, "academorix_widgets_disconnect"), /\$o\['left_proof'\]\s+= '';/);
  assert.match(
    bodyOf(settings, "academorix_widgets_sanitize_options"),
    /\$new\['left_proof'\] = '';/,
  );
  // Handed to the settings script (a manage_options screen) after the same check, never printed.
  assert.match(
    bodyOf(settings, "academorix_widgets_admin_assets"),
    /'leftProof'\s+=> academorix_widgets_is_left_proof\( \$o\['left_proof'\] \) \? \$o\['left_proof'\] : '',/,
  );
  const page = bodyOf(settings, "academorix_widgets_page");
  assert.ok(!/\$o\['left_proof'\]/.test(page), "the page never prints the stored proof");
  assert.match(
    page,
    /'console', 'left_proof' \) as \$name/,
    "the save form has an empty field for it",
  );
  // The script saves the approved answer's proof after the shape check, and sends it only to left.
  const src = read(join(plugin, "assets", "admin.js")).replace(/\/\*[\s\S]*?\*\//g, "");
  assert.match(
    src,
    /left_proof: TOKEN\.test\(String\(answer\.leftProof \|\| ""\)\) \? answer\.leftProof : "",/,
  );
  const uses = [...src.matchAll(/cfg\.leftProof/g)].length;
  assert.equal(uses, 2, "cfg.leftProof is read only by Disconnect (the check and the body)");
  const disconnect = src.slice(src.indexOf('getElementById("academorix-disconnect")'));
  assert.match(disconnect, /body\.leftProof = cfg\.leftProof;/);
  assert.match(disconnect, /postJson\("\/sites\/connect\/left", body, true\)/);
  assert.ok(src.indexOf("cfg.leftProof") > src.indexOf('getElementById("academorix-disconnect")'));
  assert.ok(!/console\.(log|info|debug|warn|error)/.test(src), "nothing is logged");
  // The contract names the field the plugin sends.
  const contract = read(
    join(
      repo,
      "apps",
      "academorix",
      "docs",
      "src",
      "internal",
      "integrations",
      "connect-contract.md",
    ),
  );
  assert.match(contract, /"leftProof"/);
});

test("the approval page is a console host: the script and PHP share one pattern that refuses a public site host", () => {
  const js = read(join(plugin, "assets", "admin.js"));
  const php = read(join(plugin, "includes", "settings.php"));
  const fromJs = /const CONSOLE =\s*\/(.+)\/;/.exec(js)?.[1];
  const fromPhp =
    /function academorix_widgets_is_console_origin[\s\S]*?preg_match\( '#(.+?)#'/.exec(php)?.[1];
  assert.ok(fromJs && fromPhp, "both patterns are found");
  assert.equal(fromJs.replaceAll("\\/", "/"), fromPhp, "the same pattern in both");
  const re = new RegExp(fromJs);
  for (const ok of [
    "https://console.academorix.com",
    "https://app.academorix.com", // retired host: a stored connection may still name it
    "https://console.academorix.online",
    "https://staging.console.academorix.com",
    "https://elite.academorix.com",
    "http://app.localhost:5174",
  ])
    assert.ok(re.test(ok), ok);
  for (const bad of [
    "https://elite.sites.academorix.com",
    "https://elite.sites.academorix.online",
    "https://elite.sites-staging.academorix.com",
    "https://elite-sites-staging.academorix.com",
    "https://academorix.com.evil.example",
    "http://console.academorix.com",
    "https://console.academorix.com/x",
  ])
    assert.ok(!re.test(bad), bad);
});

test("the build script zips the plugin and checks the versions", () => {
  const sh = read(join(wp, "scripts", "build.sh"));
  assert.match(sh, /set -euo pipefail/);
  assert.match(sh, /po2mo\.mjs/);
  assert.match(sh, /Stable tag/);
  assert.ok(
    !/(token|secret|password|api[_-]?key)\w*\s*=/i.test(sh),
    "no secrets in the build script",
  );
  if (spawnSync("zip", ["-v"]).status !== 0) return;
  const r = spawnSync("bash", [join(wp, "scripts", "build.sh")], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  const version = /^ \* Version:\s*(\S+)$/m.exec(read(join(plugin, "academorix-widgets.php")))?.[1];
  assert.ok(version, "the header has a version");
  const zip = join(wp, "dist", `academorix-widgets-${version}.zip`);
  assert.ok(existsSync(zip));
  const list = spawnSync("unzip", ["-Z1", zip], { encoding: "utf8" })
    .stdout.split("\n")
    .filter(Boolean);
  assert.ok(list.includes("src/core/academorix-widgets/academorix-widgets.php"));
  assert.ok(list.includes("src/core/academorix-widgets/readme.txt"));
  assert.ok(list.includes("src/core/academorix-widgets/uninstall.php"));
  assert.ok(list.includes("academorix-widgets/languages/academorix-widgets-de_DE.mo"));
  assert.ok(list.includes("src/core/academorix-widgets/blocks/trial/block.json"));
  assert.ok(
    list.every((n) => n.startsWith("academorix-widgets/")),
    "one root folder",
  );
  assert.ok(!list.some((n) => /\.(env|pem|key)$|node_modules|\.git/.test(n)), "no stray files");
});
