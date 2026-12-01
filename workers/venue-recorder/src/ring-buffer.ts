import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { mkdir, readdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";

/*
 * The box's local ring buffer (ACA-2832): every recording file it made, with what it knows about it, kept in one
 * folder on the encrypted buffer volume with an index file written atomically (temporary file, then rename). It
 * keeps working when the internet is down: files wait here until Academorix decides them, and are uploaded oldest
 * first when it comes back. Bounded twice: nothing older than 30 days stays (the video rule), and when the volume's
 * share is full the oldest UPLOADED files go first (they are safe in the cloud and only serve the replay desk);
 * only then the oldest waiting file, counted as lost and reported.
 */

export type SegmentStatus = "recording" | "ready" | "uploaded";

export interface Segment {
  id: string;
  cameraId: string;
  sessionId: string;
  leaseId: string;
  startedAt: string;
  endedAt: string | null;
  file: string;
  sizeBytes: number;
  sha256: string | null;
  status: SegmentStatus;
  /** The recording Academorix made for it, once announced and accepted. */
  recordingId: string | null;
  /** Ask again after this time (a `later` answer or a network error); null = now. */
  nextAttemptAt: string | null;
  attempts: number;
}

export const RETENTION_MS = 30 * 86_400_000;

interface IndexFile {
  version: 1;
  lostFiles: number;
  segments: Segment[];
}

/** The SHA-256 of a file, streamed (a recording can be gigabytes). */
export async function sha256File(path: string): Promise<string> {
  const h = createHash("sha256");
  for await (const chunk of createReadStream(path)) h.update(chunk);
  return h.digest("hex");
}

export class RingBuffer {
  readonly dir: string;
  readonly capacityBytes: number;
  private index: IndexFile = { version: 1, lostFiles: 0, segments: [] };

  constructor(dir: string, capacityBytes: number) {
    this.dir = dir;
    this.capacityBytes = capacityBytes;
  }

  private get indexPath(): string {
    return join(this.dir, "index.json");
  }

  /** Open the buffer: read the index, and treat a file left `recording` by a crash as ready if it has bytes. */
  async open(): Promise<void> {
    await mkdir(this.dir, { recursive: true, mode: 0o700 });
    try {
      const parsed: unknown = JSON.parse(await readFile(this.indexPath, "utf8"));
      if (
        parsed &&
        typeof parsed === "object" &&
        "segments" in parsed &&
        Array.isArray(parsed.segments)
      )
        this.index = {
          version: 1,
          lostFiles:
            "lostFiles" in parsed && typeof parsed.lostFiles === "number" ? parsed.lostFiles : 0,
          segments: parsed.segments.flatMap((x: unknown) => toSegment(x) ?? []),
        };
    } catch {
      this.index = { version: 1, lostFiles: 0, segments: [] };
    }
    for (const s of this.index.segments.filter((x) => x.status === "recording"))
      await this.finish(s.id, s.endedAt ?? new Date().toISOString());
    await this.save();
  }

  private async save(): Promise<void> {
    const tmp = `${this.indexPath}.tmp`;
    await writeFile(tmp, JSON.stringify(this.index), { mode: 0o600 });
    await rename(tmp, this.indexPath);
  }

  all(): readonly Segment[] {
    return this.index.segments;
  }

  get lostFiles(): number {
    return this.index.lostFiles;
  }

  /** Bytes held now (every file's last known size). */
  usedBytes(): number {
    return this.index.segments.reduce((t, s) => t + s.sizeBytes, 0);
  }

  /** Files waiting for a decision or an upload. */
  pending(): Segment[] {
    return this.index.segments
      .filter((s) => s.status === "ready")
      .sort(
        (a, b) => Date.parse(a.startedAt) - Date.parse(b.startedAt) || a.id.localeCompare(b.id),
      );
  }

  /** A new file being recorded; its path is inside the buffer folder. */
  async begin(
    s: Pick<Segment, "id" | "cameraId" | "sessionId" | "leaseId" | "startedAt">,
  ): Promise<Segment> {
    const seg: Segment = {
      ...s,
      endedAt: null,
      file: join(this.dir, `${s.id}.mp4`),
      sizeBytes: 0,
      sha256: null,
      status: "recording",
      recordingId: null,
      nextAttemptAt: null,
      attempts: 0,
    };
    this.index.segments.push(seg);
    await this.save();
    return seg;
  }

  /** A file is closed: its size and SHA-256 are taken; an empty or missing file is dropped. */
  async finish(id: string, endedAt: string): Promise<Segment | null> {
    const seg = this.index.segments.find((s) => s.id === id);
    if (!seg) return null;
    let size = 0;
    try {
      size = (await stat(seg.file)).size;
    } catch {
      size = 0;
    }
    if (size === 0) {
      await this.remove(id);
      return null;
    }
    seg.sizeBytes = size;
    seg.sha256 = await sha256File(seg.file);
    seg.endedAt = endedAt;
    seg.status = "ready";
    await this.save();
    return seg;
  }

  async update(
    id: string,
    patch: Partial<Pick<Segment, "recordingId" | "nextAttemptAt" | "attempts" | "status">>,
  ): Promise<void> {
    const seg = this.index.segments.find((s) => s.id === id);
    if (!seg) return;
    Object.assign(seg, patch);
    await this.save();
  }

  /** Delete a file and its entry (a `discard` answer, an empty file, retention). */
  async remove(id: string): Promise<void> {
    const seg = this.index.segments.find((s) => s.id === id);
    if (!seg) return;
    await rm(seg.file, { force: true });
    this.index.segments = this.index.segments.filter((s) => s.id !== id);
    await this.save();
  }

  /**
   * Delete every file the buffer holds, whatever its state, and any recording file left outside the index (a crash
   * between writing and indexing). For a box Academorix says is not paired any more: those files can never be
   * uploaded (a new pairing is a new recorder, and the server refuses another recorder's leases), so keeping them
   * would only keep video on a box that may be lost or stolen. Returns how many files went.
   */
  async purge(): Promise<number> {
    const files = new Set(this.index.segments.map((s) => s.file));
    for (const name of await readdir(this.dir))
      if (name.endsWith(".mp4")) files.add(join(this.dir, name));
    for (const f of files) await rm(f, { force: true });
    this.index = { version: 1, lostFiles: this.index.lostFiles, segments: [] };
    await this.save();
    return files.size;
  }

  /**
   * Keep the buffer inside its bounds at `now`: files older than 30 days go whatever their state (a file still
   * recording is never touched); then, over capacity, the oldest uploaded files, then the oldest waiting ones
   * (counted as lost). Returns the ids removed.
   */
  async enforce(now: number): Promise<string[]> {
    const gone: string[] = [];
    // remove() swaps in a new array, so this loop walks the one it started with.
    for (const s of this.index.segments)
      if (s.status !== "recording" && now - Date.parse(s.startedAt) > RETENTION_MS) {
        if (s.status === "ready") this.index.lostFiles++;
        await this.remove(s.id);
        gone.push(s.id);
      }
    const oldest = (status: SegmentStatus) =>
      this.index.segments
        .filter((s) => s.status === status)
        .sort((a, b) => Date.parse(a.startedAt) - Date.parse(b.startedAt))[0];
    while (this.usedBytes() > this.capacityBytes) {
      const victim = oldest("uploaded") ?? oldest("ready");
      if (!victim) break;
      if (victim.status === "ready") this.index.lostFiles++;
      await this.remove(victim.id);
      gone.push(victim.id);
    }
    if (gone.length) await this.save();
    return gone;
  }
}

const str = (o: Record<string, unknown>, k: string): string | null =>
  typeof o[k] === "string" ? o[k] : null;
const num = (o: Record<string, unknown>, k: string): number =>
  typeof o[k] === "number" && Number.isFinite(o[k]) ? o[k] : 0;

/** One index entry read back from disk, field by field; null when it is not a segment. */
function toSegment(v: unknown): Segment | null {
  if (!v || typeof v !== "object") return null;
  const o: Record<string, unknown> = { ...v };
  const id = str(o, "id");
  const file = str(o, "file");
  const cameraId = str(o, "cameraId");
  const sessionId = str(o, "sessionId");
  const leaseId = str(o, "leaseId");
  const startedAt = str(o, "startedAt");
  const status =
    o.status === "recording" || o.status === "ready" || o.status === "uploaded" ? o.status : null;
  if (!id || !file || !cameraId || !sessionId || !leaseId || !startedAt || !status) return null;
  return {
    id,
    cameraId,
    sessionId,
    leaseId,
    startedAt,
    endedAt: str(o, "endedAt"),
    file,
    sizeBytes: num(o, "sizeBytes"),
    sha256: str(o, "sha256"),
    status,
    recordingId: str(o, "recordingId"),
    nextAttemptAt: str(o, "nextAttemptAt"),
    attempts: num(o, "attempts"),
  };
}
