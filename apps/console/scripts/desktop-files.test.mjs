#!/usr/bin/env node
/*
 * Backlog 3D.8, files: the page's side of the native save dialog (`desktop_save_file`) and print
 * dialog (`desktop_print`), the browser fallbacks, and the contract with src-tauri/src/files.rs
 * (command names, header, raw body, no plugin permission granted to the webview).
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { afterEach, test } from "node:test";

import { SAVE_NAME_HEADER, printPage, saveFileNative } from "../src/lib/desktop.ts";
import { base64ToBlob, dataUrlToBlob, saveFile } from "../src/lib/save-file.ts";

const read = (p) => readFileSync(new URL(p, import.meta.url), "utf8");

const realCreate = URL.createObjectURL;
const realRevoke = URL.revokeObjectURL;

afterEach(() => {
  delete globalThis.__TAURI__;
  delete globalThis.document;
  delete globalThis.print;
  URL.createObjectURL = realCreate;
  URL.revokeObjectURL = realRevoke;
});

function fakeTauri(handler) {
  const calls = [];
  globalThis.__TAURI__ = {
    core: {
      invoke: (cmd, args, options) => {
        calls.push({ cmd, args, options });
        return handler(cmd, args, options);
      },
    },
  };
  return calls;
}

/** A browser stand-in that records the anchor downloads. */
function fakeBrowser() {
  const downloads = [];
  globalThis.document = {
    body: { append: () => undefined },
    createElement: () => {
      const a = {
        click: () => downloads.push({ name: a.download, href: a.href }),
        remove: () => undefined,
      };
      return a;
    },
  };
  URL.createObjectURL = () => "blob:fake";
  URL.revokeObjectURL = () => undefined;
  return downloads;
}

test("a browser has no native dialog: saveFileNative answers null", async () => {
  assert.equal(await saveFileNative("a.csv", new Uint8Array([1])), null);
});

test("the bytes are the raw body and the name travels percent-encoded in a header", async () => {
  const calls = fakeTauri(() => Promise.resolve(true));
  const bytes = new Uint8Array([1, 2, 3]);
  assert.equal(await saveFileNative("تقرير الفواتير 2026.csv", bytes), true);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].cmd, "desktop_save_file");
  assert.equal(calls[0].args, bytes, "raw bytes, not a JSON number array");
  assert.equal(SAVE_NAME_HEADER, "x-filename");
  const sent = calls[0].options.headers[SAVE_NAME_HEADER];
  assert.equal(decodeURIComponent(sent), "تقرير الفواتير 2026.csv");
  assert.ok(/^[\x20-\x7e]+$/.test(sent), "header value is ASCII");
});

test("a cancelled dialog resolves false and nothing falls back to a download", async () => {
  fakeTauri(() => Promise.resolve(false));
  const downloads = fakeBrowser();
  assert.equal(await saveFile("a.csv", new Blob(["x"])), false);
  assert.deepEqual(downloads, []);
});

test("a saved file resolves true and is not downloaded twice", async () => {
  fakeTauri(() => Promise.resolve(true));
  const downloads = fakeBrowser();
  assert.equal(await saveFile("a.pdf", new Blob(["x"])), true);
  assert.deepEqual(downloads, []);
});

test("a native failure falls back to a browser download (an export is never lost)", async () => {
  fakeTauri(() => Promise.reject(new Error("disk full")));
  const downloads = fakeBrowser();
  assert.equal(await saveFile("a.csv", new Blob(["x"])), true);
  assert.deepEqual(downloads, [{ name: "a.csv", href: "blob:fake" }]);
});

test("outside the desktop app a save is an anchor download", async () => {
  const downloads = fakeBrowser();
  assert.equal(await saveFile("report.csv", new Blob(["x"])), true);
  assert.deepEqual(downloads, [{ name: "report.csv", href: "blob:fake" }]);
});

test("printing goes to the native dialog in the desktop app and window.print() elsewhere", async () => {
  const calls = fakeTauri(() => Promise.resolve(null));
  let printed = 0;
  globalThis.print = () => (printed += 1);
  await printPage();
  assert.deepEqual(
    calls.map((c) => c.cmd),
    ["desktop_print"],
  );
  assert.equal(printed, 0);

  delete globalThis.__TAURI__;
  await printPage();
  assert.equal(printed, 1);
});

test("a failing native print falls back to the webview's own dialog", async () => {
  fakeTauri(() => Promise.reject(new Error("no window")));
  let printed = 0;
  globalThis.print = () => (printed += 1);
  await printPage();
  assert.equal(printed, 1);
});

test("data URLs and base64 payloads become blobs with their type", async () => {
  const png = dataUrlToBlob("data:image/png;base64,AQID");
  assert.equal(png.type, "image/png");
  assert.deepEqual([...new Uint8Array(await png.arrayBuffer())], [1, 2, 3]);
  const text = dataUrlToBlob("data:text/plain,hello%20there");
  assert.equal(text.type, "text/plain");
  assert.equal(await text.text(), "hello there");
  const pdf = base64ToBlob("JVBERg==", "application/pdf");
  assert.equal(pdf.type, "application/pdf");
  assert.equal(await pdf.text(), "%PDF");
});

test("files.rs contract: the Rust commands exist and are registered", () => {
  const rust = read("../src-tauri/src/files.rs");
  const lib = read("../src-tauri/src/lib.rs");
  for (const cmd of ["desktop_save_file", "desktop_print"]) {
    assert.match(rust, new RegExp(`pub (async )?fn ${cmd}\\b`));
    assert.match(lib, new RegExp(`files::${cmd}\\b`));
  }
  assert.match(rust, new RegExp(`HEADER_NAME: &str = "${SAVE_NAME_HEADER}"`));
  assert.match(lib, /mod files;/);
  assert.match(lib, /tauri_plugin_dialog::init\(\)/);
});

test("the dialog plugin is Rust-driven: the webview is granted no plugin permission", () => {
  const caps = JSON.parse(read("../src-tauri/capabilities/default.json"));
  assert.deepEqual(caps.permissions, ["core:event:allow-listen", "core:event:allow-unlisten"]);
  const cargo = read("../src-tauri/Cargo.toml");
  assert.match(cargo, /tauri-plugin-dialog/);
  assert.doesNotMatch(cargo, /^tauri-plugin-fs\b/m, "the only write is to the dialog's path");
});

test("nothing in the console writes a file except through saveFile", () => {
  const files = [
    "../src/components/dashboard/crud/csv.ts",
    "../src/components/dashboard/finance-ops/kit.tsx",
    "../src/components/dashboard/reports/kit.tsx",
    "../src/components/dashboard/marketing/reports-view.tsx",
    "../src/components/dashboard/settings/privacy-cards.tsx",
    "../src/components/dashboard/care/documents-view.tsx",
    "../src/components/auth/backup-codes.tsx",
    "../src/components/studio/export.ts",
    "../src/components/platform/records/display-id.tsx",
  ];
  for (const f of files) {
    const src = read(f);
    assert.match(src, /saveFile/, `${f} saves through saveFile`);
    assert.doesNotMatch(
      src,
      /a\.download\s*=|\.download=|createObjectURL/,
      `${f} has no own download`,
    );
  }
});
