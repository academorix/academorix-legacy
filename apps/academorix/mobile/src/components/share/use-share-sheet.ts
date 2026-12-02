import type { ShareSubject } from "@academorix/api";
import { useCreateShareLink } from "@academorix/api/react";
import { ACADEMORIX_LOCALES } from "@academorix/i18n/definitions/locales";
import * as Haptics from "@/src/functions/haptics.function";
import { useRef, useState } from "react";
import { Platform, Share as NativeShare, type ViewInstance } from "react-native";
import { captureRef } from "react-native-view-shot";

import { useToast } from "@/src/functions/toast.function";
import { toastFailure } from "@/src/components/commerce/feedback";
import { useI18n } from "@/src/components/i18n/i18n";
import { shareLocale, shareMessage, type ShareGate } from "@/src/functions/share.function";

export interface ShareRequest {
  /** What the public link points at (the server builds the snapshot from the record); none = no link. */
  subject?: ShareSubject | undefined;
  gate: Extract<ShareGate, { kind: "allowed" }>;
  /** The caption when the link can't be made — already safe (public name, no place). */
  text: string;
  /** The share sheet's subject line (Android / mail). */
  title: string;
}

/** The share's locale ("en" | "ar"): the app's current language, for the snapshot's words. */
export function useShareLocale(): "en" | "ar" {
  const { locale } = useI18n();
  return shareLocale(ACADEMORIX_LOCALES.get(locale).catalog);
}

/**
 * The one share flow: ask the server for a public link (when consent allows), draw the SAFE
 * picture that `ShareSheet` renders off-screen, and open the native share sheet with picture +
 * message + link. A link that can't be made (offline, refused) doesn't stop the share: the
 * picture and caption still go, and the server's reason is toasted.
 *
 * Android: React Native's `Share` takes text only and `expo-sharing` isn't installed (adding
 * it needs a native rebuild), so Android shares the caption + link without the picture.
 */
export function useShareSheet() {
  const snapshot = useRef<ViewInstance>(null);
  const create = useCreateShareLink();
  const { toast } = useToast();
  const { t } = useI18n();
  const locale = useShareLocale();
  const [busy, setBusy] = useState(false);

  const share = async ({ subject, gate, text, title }: ShareRequest) => {
    setBusy(true);
    try {
      let link: { url: string; text: string } | null = null;
      if (gate.link && subject) {
        try {
          link = await create.mutateAsync({ ...subject, locale });
        } catch (e) {
          toastFailure(toast, t("mobile.share.linkFailed"), e);
        }
      }
      let file: string | undefined;
      if (Platform.OS === "ios" && gate.image) {
        file = await captureRef(snapshot, { format: "png", quality: 1, result: "tmpfile" }).catch(
          () => undefined,
        );
      }
      const message = shareMessage(link?.text ?? text, link?.url);
      const res = await NativeShare.share(file ? { url: file, message } : { message, title });
      if (res.action === NativeShare.sharedAction)
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(
          () => undefined,
        );
    } catch {
      // The sheet was dismissed or unavailable — nothing to recover.
    } finally {
      setBusy(false);
    }
  };

  return { snapshot, share, busy };
}
