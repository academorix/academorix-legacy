/* Backlog 3D.13: the landing's desktop download list accepts only a well-formed manifest on its own origin. */
import assert from "node:assert/strict";
import { test } from "node:test";

import { parseDesktopDownloads } from "../lib/marketing/desktop-downloads.ts";

const ORIGIN = "https://github.com";
const file = (over = {}) => ({
  os: "macos",
  kind: "Apple silicon + Intel (.dmg)",
  url: "https://github.com/org/repo/releases/download/desktop-production/Academorix.dmg",
  sha256: "a".repeat(64),
  bytes: 52_428_800,
  ...over,
});

test("a good manifest parses", () => {
  const d = parseDesktopDownloads(
    { version: "1.4.2", files: [file(), file({ os: "windows", kind: "x64 (.msi)" })] },
    [ORIGIN],
  );
  assert.equal(d?.version, "1.4.2");
  assert.equal(d?.files.length, 2);
});

test("a link off the release host, or not https, is refused", () => {
  assert.equal(
    parseDesktopDownloads(
      { version: "1.0.0", files: [file({ url: "https://evil.example.test/a.dmg" })] },
      [ORIGIN],
    ),
    null,
  );
  assert.equal(
    parseDesktopDownloads({ version: "1.0.0", files: [file({ url: "http://github.com/a.dmg" })] }, [
      ORIGIN,
    ]),
    null,
  );
  assert.equal(
    parseDesktopDownloads({ version: "1.0.0", files: [file({ url: "javascript:alert(1)" })] }, [
      ORIGIN,
    ]),
    null,
  );
});

test("a bad version, checksum, os, size or an empty list is refused", () => {
  assert.equal(parseDesktopDownloads({ version: "latest", files: [file()] }, [ORIGIN]), null);
  assert.equal(
    parseDesktopDownloads({ version: "1.0.0", files: [file({ sha256: "xyz" })] }, [ORIGIN]),
    null,
  );
  assert.equal(
    parseDesktopDownloads({ version: "1.0.0", files: [file({ os: "beos" })] }, [ORIGIN]),
    null,
  );
  assert.equal(
    parseDesktopDownloads({ version: "1.0.0", files: [file({ bytes: 0 })] }, [ORIGIN]),
    null,
  );
  assert.equal(parseDesktopDownloads({ version: "1.0.0", files: [] }, [ORIGIN]), null);
  assert.equal(parseDesktopDownloads(null, [ORIGIN]), null);
});

test("a detached signature link must also be on the release host", () => {
  const ok = parseDesktopDownloads(
    {
      version: "1.0.0",
      files: [
        file({
          os: "linux",
          kind: "x64 (.deb)",
          url: "https://github.com/org/repo/releases/download/t/a.deb",
          signature: "https://github.com/org/repo/releases/download/t/a.deb.asc",
        }),
      ],
    },
    [ORIGIN],
  );
  assert.equal(
    ok?.files[0]?.signature,
    "https://github.com/org/repo/releases/download/t/a.deb.asc",
  );
  assert.equal(
    parseDesktopDownloads(
      { version: "1.0.0", files: [file({ signature: "https://evil.example.test/a.asc" })] },
      [ORIGIN],
    ),
    null,
  );
  assert.equal(
    parseDesktopDownloads({ version: "1.0.0", files: [file({ signature: 3 })] }, [ORIGIN]),
    null,
  );
});
