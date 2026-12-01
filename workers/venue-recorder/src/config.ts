import { chmod, mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { dirname } from "node:path";

import { assertOutboundOnly } from "./outbound.ts";

/*
 * The box's two files (ACA-2832). The installer's config (`/etc/academorix-recorder/config.json`, mode 0600): the
 * Academorix API address, the box's name, the buffer folder and its share of the disk, the camera login (or one
 * RTSP address per camera's device key). The box's pairing (`<stateDir>/pairing.json`, mode 0600): its recorder id
 * and credential, written once at pairing. Neither is ever sent anywhere but the credential, to Academorix only.
 */

export interface RecorderConfig {
  apiRoot: string;
  name: string;
  stateDir: string;
  bufferDir: string;
  bufferCapacityBytes: number;
  cameraLogin: { username: string; password: string } | null;
  /** An RTSP address per device key, for a camera whose ONVIF does not answer GetStreamUri. */
  rtspByDevice: Record<string, string>;
}

export interface Pairing {
  recorderId: string;
  credential: string;
  venueName: string;
}

const text = (o: Record<string, unknown>, k: string): string | null =>
  typeof o[k] === "string" && o[k].trim() ? o[k].trim() : null;

/** Read and check the installer's config; a plain error names the first thing to fix. */
export function parseConfig(raw: string): RecorderConfig {
  const parsed: unknown = JSON.parse(raw);
  if (!parsed || typeof parsed !== "object") throw new Error("The config is not a JSON object");
  const o: Record<string, unknown> = { ...parsed };
  const apiRoot = text(o, "apiRoot");
  if (!apiRoot) throw new Error("The config needs apiRoot (the Academorix API address)");
  assertOutboundOnly(apiRoot);
  const stateDir = text(o, "stateDir") ?? "/var/lib/academorix-recorder";
  const bufferDir = text(o, "bufferDir") ?? `${stateDir}/buffer`;
  const cap = o.bufferCapacityBytes;
  if (typeof cap !== "number" || !Number.isInteger(cap) || cap < 1_000_000_000)
    throw new Error("The config needs bufferCapacityBytes (at least 1 GB)");
  let cameraLogin: RecorderConfig["cameraLogin"] = null;
  const login = o.cameraLogin;
  if (login && typeof login === "object") {
    const l: Record<string, unknown> = { ...login };
    const username = text(l, "username");
    const password = typeof l.password === "string" ? l.password : null;
    if (username && password !== null) cameraLogin = { username, password };
  }
  const rtspByDevice: Record<string, string> = {};
  const map = o.rtspByDevice;
  if (map && typeof map === "object")
    for (const [k, v] of Object.entries(map))
      if (/^[0-9a-f]{64}$/.test(k) && typeof v === "string" && /^rtsps?:\/\//.test(v))
        rtspByDevice[k] = v;
  return {
    apiRoot,
    name: (text(o, "name") ?? "Recorder").slice(0, 60),
    stateDir,
    bufferDir,
    bufferCapacityBytes: cap,
    cameraLogin,
    rtspByDevice,
  };
}

export async function loadConfig(path: string): Promise<RecorderConfig> {
  return parseConfig(await readFile(path, "utf8"));
}

/** The box's pairing, or null when it has not been paired yet (or the file is not one). */
export async function readPairing(stateDir: string): Promise<Pairing | null> {
  try {
    const parsed: unknown = JSON.parse(await readFile(`${stateDir}/pairing.json`, "utf8"));
    if (!parsed || typeof parsed !== "object") return null;
    const o: Record<string, unknown> = { ...parsed };
    const recorderId = text(o, "recorderId");
    const credential = text(o, "credential");
    if (!recorderId || !credential) return null;
    return { recorderId, credential, venueName: text(o, "venueName") ?? "" };
  } catch {
    return null;
  }
}

/**
 * Forget the pairing (Academorix says the box is not paired any more): the credential is useless now, and with the
 * file gone the Pair screen starts again (its unit runs only while there is no pairing file).
 */
export async function removePairing(stateDir: string): Promise<void> {
  await rm(`${stateDir}/pairing.json`, { force: true });
}

/** Write the pairing atomically, readable by the recorder's user only (0600). */
export async function writePairing(stateDir: string, p: Pairing): Promise<void> {
  const path = `${stateDir}/pairing.json`;
  await mkdir(dirname(path), { recursive: true, mode: 0o700 });
  const tmp = `${path}.tmp`;
  await writeFile(tmp, JSON.stringify(p), { mode: 0o600 });
  await chmod(tmp, 0o600);
  await rename(tmp, path);
}
