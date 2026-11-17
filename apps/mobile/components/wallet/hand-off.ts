/*
 * Hands a signed Apple pass to the system. There is no PassKit module in this app (the owner owns
 * the Apple account and the signing steps), so the pass goes through the share sheet, which offers
 * "Add to Wallet" for a `.pkpass` file. The file holds the pass code, so it lives in the cache only
 * for the length of the sheet and is deleted after, found or not. iOS only: React Native's Share
 * takes no file on Android (the Google link is used there).
 */
import { Directory, File, Paths } from "expo-file-system";
import { Share } from "react-native";

/** Resolves `true` when the system sheet was used, `false` when it was dismissed. Throws when it could not open. */
export async function openApplePass(base64: string, name: string): Promise<boolean> {
  const file = new File(Paths.cache, `${name}.pkpass`);
  try {
    file.create({ overwrite: true });
    file.write(base64, { encoding: "base64" });
    // The file holds the full pass (a name and a live code): offer Wallet and the Files apps, never
    // messages, mail or AirDrop.
    const res = await Share.share(
      { url: file.uri },
      {
        excludedActivityTypes: [
          "com.apple.UIKit.activity.Message",
          "com.apple.UIKit.activity.Mail",
          "com.apple.UIKit.activity.AirDrop",
        ],
      },
    );
    return res.action === Share.sharedAction;
  } finally {
    try {
      file.delete();
    } catch {
      // already gone
    }
  }
}

/** A file left behind (the app was closed while the sheet was open) is removed the next time a pass is opened. */
export function sweepPassFiles(): void {
  try {
    for (const entry of new Directory(Paths.cache).list()) {
      if (entry instanceof File && entry.name.endsWith(".pkpass")) entry.delete();
    }
  } catch {
    // nothing to sweep
  }
}
