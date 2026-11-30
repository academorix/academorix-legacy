import { randomBytes, randomUUID } from "node:crypto";

import type { LivePlayback, LiveViewProvider, ProviderIngest } from "./live-provider";

/*
 * The fake live view provider (ACA-2833, ADR 0081, ADR 0017 style): deterministic shapes, a call log tests assert
 * on, no network, never a real picture. The registry hands it out only in tests and on a developer's machine
 * (`live-provider-registry.ts`); it can't be chosen in staging or production.
 */

export interface FakeLiveCall {
  op: "createInput" | "ingest" | "playback" | "deleteInput";
  ref: string;
}

export class FakeLiveProvider implements LiveViewProvider {
  readonly key = "fake";
  readonly calls: FakeLiveCall[] = [];
  private readonly inputs = new Set<string>();
  /** Tests: the protocol the next ingest answers with (a provider that would hand out WHIP, say). */
  ingestProtocol = "srt";

  async createInput(cameraId: string): Promise<{ inputRef: string }> {
    const inputRef = `fake_live_${cameraId}_${randomUUID()}`;
    this.inputs.add(inputRef);
    this.calls.push({ op: "createInput", ref: inputRef });
    return { inputRef };
  }

  async ingest(inputRef: string): Promise<ProviderIngest> {
    this.calls.push({ op: "ingest", ref: inputRef });
    if (!this.inputs.has(inputRef)) throw new Error("fake live input not found");
    const id = encodeURIComponent(inputRef);
    if (this.ingestProtocol === "rtmps")
      return { protocol: "rtmps", url: `rtmps://live.invalid:443/live/${id}` };
    if (this.ingestProtocol === "srt")
      return {
        protocol: "srt",
        url: `srt://live.invalid:778?streamid=${id}&passphrase=${randomBytes(16).toString("hex")}`,
      };
    // Anything else is what a WHIP answer would look like; `safeFeed` must drop it.
    return { protocol: this.ingestProtocol, url: `https://live.invalid/${id}/webRTC/publish` };
  }

  async playback(inputRef: string, validUntil: Date): Promise<LivePlayback> {
    this.calls.push({ op: "playback", ref: inputRef });
    if (!this.inputs.has(inputRef)) throw new Error("fake live input not found");
    return {
      whepUrl: `https://live.invalid/${randomBytes(24).toString("base64url")}/webRTC/play`,
      expiresAt: validUntil.toISOString(),
    };
  }

  async deleteInput(inputRef: string): Promise<void> {
    this.calls.push({ op: "deleteInput", ref: inputRef });
    this.inputs.delete(inputRef);
  }
}
