import { spawn } from "node:child_process";

/*
 * Capturing a camera's RTSP stream into a file (ACA-2832): ffmpeg copies the video as it comes (no re-encode, so a
 * mini PC records several cameras), drops the audio (children's voices are never recorded), and writes fragmented
 * MP4 so a file cut short by a power loss is still readable. A capture stops at its length, or early when the box
 * loses its arm lease ('q' on ffmpeg's input: a clean close). The stream address carries the camera login: it is
 * passed to ffmpeg only and never logged.
 */

export interface CaptureRequest {
  /** The camera's RTSP address (with its login), from ONVIF or the installer's config. */
  url: string;
  /** Where the file goes (inside the buffer folder). */
  out: string;
  /** At most this long. */
  seconds: number;
}

export interface Capture {
  /** Settles when the capture ends, however it ended. */
  done: Promise<{ ok: boolean }>;
  /** Stop now (lease lost, camera removed, shutting down). */
  stop(): void;
}

/** What the agent needs to record and to check a camera; the tests give it a fake. */
export interface Capturer {
  start(req: CaptureRequest): Capture;
  /** Does the camera give a picture now? (one frame read, nothing kept) */
  probe(url: string): Promise<boolean>;
}

/** The ffmpeg arguments for one capture (pure, tested): copy video, no audio, fragmented MP4. */
export function ffmpegArgs(req: CaptureRequest): string[] {
  return [
    "-hide_banner",
    "-loglevel",
    "error",
    "-rtsp_transport",
    "tcp",
    "-i",
    req.url,
    "-an",
    "-c:v",
    "copy",
    "-t",
    String(Math.max(1, Math.floor(req.seconds))),
    "-movflags",
    "+frag_keyframe+empty_moov+default_base_moof",
    "-f",
    "mp4",
    "-y",
    req.out,
  ];
}

/** The real capturer: ffmpeg (from the image's packages) as a child process. */
export class FfmpegCapturer implements Capturer {
  readonly bin: string;
  constructor(bin = "ffmpeg") {
    this.bin = bin;
  }

  start(req: CaptureRequest): Capture {
    const child = spawn(this.bin, ffmpegArgs(req), { stdio: ["pipe", "ignore", "ignore"] });
    const done = new Promise<{ ok: boolean }>((resolve) => {
      child.on("error", () => resolve({ ok: false }));
      child.on("exit", (code) => resolve({ ok: code === 0 }));
    });
    return {
      done,
      stop: () => {
        if (child.exitCode === null && child.stdin) child.stdin.end("q");
      },
    };
  }

  probe(url: string): Promise<boolean> {
    const child = spawn(
      this.bin,
      [
        "-hide_banner",
        "-loglevel",
        "error",
        "-rtsp_transport",
        "tcp",
        "-i",
        url,
        "-an",
        "-frames:v",
        "1",
        "-f",
        "null",
        "-",
      ],
      { stdio: ["ignore", "ignore", "ignore"] },
    );
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        child.kill("SIGTERM");
        resolve(false);
      }, 10_000);
      child.on("error", () => {
        clearTimeout(timer);
        resolve(false);
      });
      child.on("exit", (code) => {
        clearTimeout(timer);
        resolve(code === 0);
      });
    });
  }
}
