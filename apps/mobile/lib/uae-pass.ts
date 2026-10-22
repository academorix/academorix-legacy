import { Linking } from "react-native";

/** UAE PASS app-to-app (BL 16.5). The backend provider (BL 16.3) takes these as authorize params. */
export const UAE_PASS_ACR_APP = "urn:digitalid:authentication:flow:mobileondevice";
export const UAE_PASS_ACR_WEB = "urn:safelayer:tws:policies:authentication:level:low";
/** Own-scheme callback registered in app.json (`scheme: academorix`). */
export const UAE_PASS_CALLBACK = "academorix://uaepass-callback";

/** Production and staging apps register different schemes (whitelisted by the UAE PASS plugin in app.config.ts). */
export async function isUaePassInstalled(
  can: (url: string) => Promise<boolean> = Linking.canOpenURL,
): Promise<boolean> {
  for (const u of ["uaepass://", "uaepassstg://"]) {
    try {
      if (await can(u)) return true;
    } catch {
      /* scheme not queryable: treat as not installed */
    }
  }
  return false;
}

/** `mobileondevice` only when the app is there; otherwise the web fallback. */
export const uaePassAcr = (installed: boolean) => (installed ? UAE_PASS_ACR_APP : UAE_PASS_ACR_WEB);
