import {
  ImageScanUnavailable,
  type ImageModerationProvider,
  type ImageScanVerdict,
  type ImageToScan,
} from "./provider";

/*
 * The fake image moderation provider: no network, never reads the bytes. Clears every photo
 * unless a test says otherwise for one file (`answer`) or for all (`answerAll`); an `unavailable`
 * answer throws as a real outage would. The registry hands it out under test and on a developer's
 * machine only (`registry.ts`).
 */

export type FakeImageAnswer = ImageScanVerdict | "unavailable";

export class FakeImageModeration implements ImageModerationProvider {
  readonly key = "fake";
  readonly scanned: string[] = [];
  private readonly perFile = new Map<string, FakeImageAnswer>();
  private all: FakeImageAnswer | null = null;

  /** The answer for one file slot (`fil_…`). */
  answer(fileId: string, a: FakeImageAnswer): void {
    this.perFile.set(fileId, a);
  }

  /** The answer for every file without its own; `null` = clear. */
  answerAll(a: FakeImageAnswer | null): void {
    this.all = a;
  }

  reset(): void {
    this.perFile.clear();
    this.all = null;
    this.scanned.length = 0;
  }

  async scan(image: ImageToScan): Promise<ImageScanVerdict> {
    this.scanned.push(image.fileId);
    const a = this.perFile.get(image.fileId) ?? this.all ?? { outcome: "clear", code: "clear" };
    if (a === "unavailable") throw new ImageScanUnavailable("fake_unavailable");
    return a;
  }
}
