/*
 * The signed Apple pass is never handed to the system from this app (HIGH RISK, verdict M15). There
 * is no PassKit module here (the owner owns the Apple account and the signing steps), and the only
 * hand-off without one is a share sheet, which can send the file on through any app: it holds the
 * child's name and a live gate code. So the file is not written, not shared, and no `Share` /
 * `expo-sharing` call exists in the pass flow (`hand-off.test.ts` pins that). An Apple add needs the
 * native PassKit decision (gaps row 9); until then the Google link or the code in the app is used.
 *
 * What stays: a `.pkpass` file left in the cache by an earlier build (written for its share sheet)
 * is removed the next time a pass is opened.
 */
import { Directory, File, Paths } from "expo-file-system";

/** A file left behind by an earlier build is removed the next time a pass is opened. */
export function sweepPassFiles(): void {
  try {
    for (const entry of new Directory(Paths.cache).list()) {
      if (entry instanceof File && entry.name.endsWith(".pkpass")) entry.delete();
    }
  } catch {
    // nothing to sweep
  }
}
