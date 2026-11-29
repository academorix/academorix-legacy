import { randomUUID } from "node:crypto";
import { createInterface } from "node:readline/promises";

import { Agent } from "./agent.ts";
import { FfmpegCapturer } from "./capture.ts";
import { CloudError, HttpsCloud } from "./cloud.ts";
import {
  loadConfig,
  readPairing,
  removePairing,
  writePairing,
  type RecorderConfig,
} from "./config.ts";
import { discover, rtspAddress } from "./onvif.ts";
import { RingBuffer } from "./ring-buffer.ts";

/*
 * The recorder's entry point (ACA-2832). `pair` is the box's Pair screen (systemd runs it on the console while the
 * box is not paired): it asks for the code shown in Academorix and stores the credential. `run` is the recorder's
 * service: the loop in agent.ts, one tick a second. `discover` lists the cameras found (device key, make, model) for
 * the installer. Logs are one JSON line per event with ids and words only.
 */

export const SOFTWARE_VERSION = "1.0.0";

const CONFIG = process.env.RECORDER_CONFIG ?? "/etc/academorix-recorder/config.json";

function log(event: string, fields: Record<string, string | number | boolean> = {}): void {
  process.stdout.write(`${JSON.stringify({ at: new Date().toISOString(), event, ...fields })}\n`);
}

async function pairScreen(cfg: RecorderConfig): Promise<void> {
  const cloud = new HttpsCloud(cfg.apiRoot);
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  try {
    for (;;) {
      const code = (
        await rl.question("Pair this recorder. Type the code shown in Academorix: ")
      ).trim();
      if (!code) continue;
      try {
        const p = await cloud.pair(code, cfg.name, SOFTWARE_VERSION);
        await writePairing(cfg.stateDir, {
          recorderId: p.recorderId,
          credential: p.credential,
          venueName: p.venueName,
        });
        process.stdout.write(`Paired with ${p.venueName}. You can close this screen.\n`);
        return;
      } catch (e) {
        const why =
          e instanceof CloudError
            ? e.message
            : "Academorix could not be reached: check the network";
        process.stdout.write(`${why}\n`);
      }
    }
  } finally {
    rl.close();
  }
}

async function run(cfg: RecorderConfig): Promise<void> {
  const pairing = await readPairing(cfg.stateDir);
  if (!pairing) {
    log("not_paired");
    process.exitCode = 3;
    return;
  }
  const buffer = new RingBuffer(cfg.bufferDir, cfg.bufferCapacityBytes);
  await buffer.open();
  const agent = new Agent({
    cloud: new HttpsCloud(cfg.apiRoot),
    capturer: new FfmpegCapturer(),
    buffer,
    credential: pairing.credential,
    discover: () => discover(),
    streamUrl: async (cam) =>
      cfg.rtspByDevice[cam.deviceKey] ??
      (cfg.cameraLogin ? rtspAddress(cam, cfg.cameraLogin) : null),
    clock: () => Date.now(),
    newId: () => randomUUID(),
    softwareVersion: SOFTWARE_VERSION,
    log,
  });
  const signal = { stopping: false };
  const stop = () => {
    signal.stopping = true;
  };
  process.on("SIGTERM", stop);
  process.on("SIGINT", stop);
  log("started", { recorder: pairing.recorderId });
  while (!signal.stopping && agent.paired) {
    try {
      await agent.tick();
    } catch (e) {
      log("tick.failed", { error: e instanceof Error ? e.name : "unknown" });
    }
    await new Promise((r) => setTimeout(r, 1000));
  }
  await agent.stopAll();
  await agent.settle();
  if (agent.paired) return;
  // Not paired any more: delete the buffer first, then the pairing (a crash in between leaves the pairing, so the
  // next start is refused again and finishes the job), and exit 3: systemd starts the Pair screen (OnFailure=).
  await agent.forget();
  await removePairing(cfg.stateDir);
  log("pairing.removed");
  process.exitCode = 3;
}

async function listCameras(): Promise<void> {
  for (const c of await discover())
    process.stdout.write(`${c.deviceKey}  ${c.manufacturer ?? "?"}  ${c.model ?? "?"}\n`);
}

const command = process.argv[2] ?? "run";
const cfg = await loadConfig(CONFIG);
if (command === "pair") await pairScreen(cfg);
else if (command === "discover") await listCameras();
else await run(cfg);
