/*
 * The image moderation hook (COM-13, ACA-987; CTO decision 26 Nov). A neutral interface so the
 * provider can change without touching the community flow: Google Cloud Vision SafeSearch while
 * the platform runs on GCP (`safesearch.ts`), AWS Rekognition after the AWS move, the fake
 * (`fake.ts`) under test and on a developer's machine.
 *
 * What a scan may do is fixed here and in `../image-scan.ts`: it only ever HOLDS a post for a
 * human moderator. It never removes, deletes or bans, and a scan that can't finish holds too.
 * Only the derived, EXIF-free copy members would see is sent, as bytes (never a URL), and the
 * provider answers a value-free code: no label text, score dump or provider error travels.
 */

export type ImageScanOutcome = "clear" | "hold";

export interface ImageScanVerdict {
  outcome: ImageScanOutcome;
  /**
   * A value-free code for the moderation trail: `clear`, or what tipped it (`adult`, `violence`,
   * `racy`). Never a provider label, score or message.
   */
  code: string;
}

/** One photo to check. The bytes are read only when the provider needs them. */
export interface ImageToScan {
  /** The derived copy's bytes (WebP, EXIF stripped). */
  load(): Promise<Uint8Array>;
  /** The file slot, for the fake's test hooks only; never sent to a provider. */
  fileId: string;
}

export interface ImageModerationProvider {
  /** The key recorded nowhere but logs and tests (`google-safesearch` | `fake` | …). */
  readonly key: string;
  /**
   * Check one photo. Throws `ImageScanUnavailable` when it can't answer (no token, a timeout, a
   * refusal, an answer without a verdict): the caller treats that as "not scanned", which holds.
   */
  scan(image: ImageToScan): Promise<ImageScanVerdict>;
}

/** The provider couldn't answer. `code` is value-free (`auth`, `timeout`, `http_403`, …). */
export class ImageScanUnavailable extends Error {
  constructor(readonly code: string) {
    super(`image scan unavailable: ${code}`);
    this.name = "ImageScanUnavailable";
  }
}
