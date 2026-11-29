import assert from "node:assert/strict";
import { mkdtempSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";

import { ffmpegArgs } from "../src/capture.ts";
import { parseConfig, readPairing, writePairing } from "../src/config.ts";

/* The box's files and the capture command (ACA-2832). */

const base = { apiRoot: "https://api.academorix.com", bufferCapacityBytes: 200_000_000_000 };

describe("config", () => {
  it("needs an https Academorix address and a buffer of at least 1 GB", () => {
    const c = parseConfig(JSON.stringify(base));
    assert.equal(c.apiRoot, "https://api.academorix.com");
    assert.equal(c.bufferDir, "/var/lib/academorix-recorder/buffer");
    assert.throws(() =>
      parseConfig(JSON.stringify({ ...base, apiRoot: "http://api.academorix.com" })),
    );
    assert.throws(() => parseConfig(JSON.stringify({ ...base, bufferCapacityBytes: 1000 })));
    assert.throws(() => parseConfig("[]"));
  });

  it("keeps only well-formed RTSP overrides and a whole camera login", () => {
    const c = parseConfig(
      JSON.stringify({
        ...base,
        cameraLogin: { username: "admin", password: "pw" },
        rtspByDevice: {
          ["e".repeat(64)]: "rtsp://10.0.0.9/s",
          short: "rtsp://x",
          ["f".repeat(64)]: "http://x",
        },
      }),
    );
    assert.deepEqual(c.cameraLogin, { username: "admin", password: "pw" });
    assert.deepEqual(Object.keys(c.rtspByDevice), ["e".repeat(64)]);
  });

  it("the pairing is written once, readable by the recorder only (0600)", async () => {
    const dir = mkdtempSync(join(tmpdir(), "rec-cfg-"));
    assert.equal(await readPairing(dir), null);
    await writePairing(dir, {
      recorderId: "rcb_1",
      credential: `rec_${"a".repeat(43)}`,
      venueName: "Sports Park",
    });
    assert.equal(statSync(join(dir, "pairing.json")).mode & 0o777, 0o600);
    assert.equal((await readPairing(dir))?.recorderId, "rcb_1");
  });
});

describe("capture", () => {
  it("copies the video over RTSP/TCP, drops the audio and writes fragmented MP4", () => {
    const args = ffmpegArgs({ url: "rtsp://cam/s", out: "/buf/a.mp4", seconds: 900.7 });
    assert.ok(args.includes("-an"));
    assert.deepEqual(args.slice(args.indexOf("-c:v"), args.indexOf("-c:v") + 2), ["-c:v", "copy"]);
    assert.deepEqual(
      args.slice(args.indexOf("-rtsp_transport"), args.indexOf("-rtsp_transport") + 2),
      ["-rtsp_transport", "tcp"],
    );
    assert.equal(args[args.indexOf("-t") + 1], "900");
    assert.ok(args.join(" ").includes("frag_keyframe"));
    assert.equal(args.at(-1), "/buf/a.mp4");
  });
});
