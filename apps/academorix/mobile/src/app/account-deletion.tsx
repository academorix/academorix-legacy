import { router } from "expo-router";
import { useRef, useState } from "react";
import { Archive, Trash2, type LucideIcon } from "lucide-react-native";
import { ScrollView, Text, View } from "react-native";
import { Button } from "heroui-native";
import { BusyButton } from "@/src/components/ui/busy-button";

import { CalmNotice } from "@/src/components/security/calm-notice";
import { ExternalLink } from "@/src/components/ui/external-mark";
import { Icon } from "@/src/components/ui/icon";
import { Title } from "@/src/components/ui/typography";
import { useSession } from "@/src/components/session/session";
import { toastFailure } from "@/src/components/commerce/feedback";
import { useI18n } from "@/src/components/i18n/i18n";
import { useToast } from "@/src/functions/toast.function";
import { useRequestAccountDeletion } from "@academorix/api/react";
import { isApiError } from "@academorix/api";
import { RETENTION_WINDOWS } from "@academorix/domain";
import { consoleUrl } from "@/src/functions/console-url.function";
import { AUTH_FORM_MAX_WIDTH } from "@/src/functions/layout.function";
import { verticalScrollProps } from "@/src/functions/scroll.function";
import { FormField } from "@/src/components/ui/form-field";
import * as Haptics from "@/src/functions/haptics.function";
import { useIsOnline } from "@/src/functions/connectivity.function";

/** On an iPad the sheet is wider than a phone: the form keeps the Auth Frame's column width. */
/** The identity service's stable refusal for an academy owner (spec 054 B9). */
const OWNER_REFUSED = "transfer ownership first";
/** Where an owner assigns another owner: the console's users settings. */
const OWNERSHIP_URL = consoleUrl("/settings/users");

const SHEET_CONTENT = {
  width: "100%",
  maxWidth: AUTH_FORM_MAX_WIDTH + 40,
  alignSelf: "center",
} as const;

/**
 * Account deletion screen (App Store guideline 5.1.1(v)).
 *
 * Explains that sign-in stops now and data is erased within 30 days (Legal v2.2, ACA-2557).
 * Requires typing DELETE to confirm, then calls the deletion hook,
 * signs out and returns to sign-in.
 */
export default function AccountDeletionScreen() {
  const { t } = useI18n();
  // The registry default of `retention.account.deletionGraceDays`: the same number the privacy notice states.
  const graceDays = t("retention.period.days", {
    count: RETENTION_WINDOWS["retention.account.deletionGraceDays"].default,
  });
  const { signOut } = useSession();
  const [confirmText, setConfirmText] = useState("");
  const { toast } = useToast();
  const [ownerRefused, setOwnerRefused] = useState(false);
  const deletionMutation = useRequestAccountDeletion();

  const online = useIsOnline();

  // The approved word is DELETE; the field's own placeholder word (its language's, e.g. Arabic or
  // Russian) is accepted too, so what the field shows is never refused. Stray spaces and case are
  // not a mismatch.
  const typed = confirmText.trim().toUpperCase();
  const canConfirm =
    typed === "DELETE" || typed === t("accountDeletion.placeholder").trim().toUpperCase();
  // One request per press, from the press until this device is signed out: a ref (so two taps in one
  // frame cannot both pass) and `submitted` (kept after the server accepted, while sign-out runs).
  const inFlight = useRef(false);
  const [submitted, setSubmitted] = useState(false);
  const isDeleting = deletionMutation.isPending || submitted;

  const handleConfirm = async () => {
    if (!canConfirm || isDeleting || !online || inFlight.current) return;
    inFlight.current = true;

    setOwnerRefused(false);
    try {
      await deletionMutation.mutateAsync({});
    } catch (e) {
      if (isApiError(e, "failed_precondition") && e.message === OWNER_REFUSED) {
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
        setOwnerRefused(true);
        inFlight.current = false;
        return;
      }
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      // The shared failure path (rule 4): the approved failure line as the title, the server's own message
      // as the description, an `aborted` answer says it changed meanwhile (X8).
      toastFailure(toast, t("accountDeletion.error"), e);
      inFlight.current = false;
      return;
    }
    setSubmitted(true);
    // The request is saved on the server (its sessions are already gone): end this device's session too,
    // even if clearing local state fails, and go back to sign-in.
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    try {
      await signOut();
    } catch {
      // Local clean-up failed; the server session is already gone, so go back to sign-in anyway.
    } finally {
      router.replace("/sign-in");
    }
  };

  const handleCancel = () => {
    router.back();
  };

  return (
    <ScrollView
      {...verticalScrollProps({ refreshable: false })}
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={{ ...SHEET_CONTENT, gap: 24, padding: 20 }}
    >
      <View className="gap-4">
        <Title>{t("accountDeletion.title")}</Title>
        <View className="gap-2" testID="accountDeletion.consequences">
          {/* The approved words, word for word (X8): sign-in stops and the grace-period statement are one sentence set; the days come from the registry. */}
          <Consequence
            icon={Trash2}
            text={t("accountDeletion.explanation", { period: graceDays })}
          />
          <Consequence icon={Archive} text={t("accountDeletion.retention")} />
        </View>
      </View>

      <FormField
        label={t("accountDeletion.confirmLabel")}
        labelClassName="font-body-semibold"
        disabled={isDeleting}
        testID="accountDeletion.confirmInput"
        accessibilityLabel={t("accountDeletion.confirmHint")}
        value={confirmText}
        onChangeText={setConfirmText}
        placeholder={t("accountDeletion.placeholder")}
        inputClassName="font-body"
        inputProps={{ autoCapitalize: "characters", autoCorrect: false }}
      />

      {!online ? (
        <CalmNotice
          kind="warning"
          testID="accountDeletion.offline"
          text={t("mobile.offline.needsConnection")}
        />
      ) : null}

      {ownerRefused ? (
        <CalmNotice
          kind="warning"
          testID="accountDeletion.ownerRefused"
          text={t("accountDeletion.ownerRefused")}
        >
          {OWNERSHIP_URL ? (
            <ExternalLink
              testID="accountDeletion.openConsole"
              label={t("accountDeletion.openConsole")}
              url={OWNERSHIP_URL}
            />
          ) : null}
        </CalmNotice>
      ) : null}

      <View style={{ gap: 12, paddingTop: 8 }}>
        <BusyButton
          busy={isDeleting}
          testID="accountDeletion.confirm"
          variant="danger"
          size="lg"
          isDisabled={!canConfirm || isDeleting || !online}
          onPress={handleConfirm}
          accessibilityLabel={t("accountDeletion.deleteButton")}
        >
          <Button.Label className="font-body-semibold">
            {isDeleting ? t("accountDeletion.deleting") : t("accountDeletion.deleteButton")}
          </Button.Label>
        </BusyButton>
        <Button
          variant="secondary"
          size="lg"
          isDisabled={isDeleting}
          testID="accountDeletion.cancel"
          onPress={handleCancel}
          accessibilityLabel={t("common.cancel")}
        >
          <Button.Label className="font-body-semibold">{t("common.cancel")}</Button.Label>
        </Button>
      </View>
    </ScrollView>
  );
}

/** One thing that happens when the account is deleted: an icon and a sentence. */
function Consequence({ icon, text }: { icon: LucideIcon; text: string }) {
  return (
    <View className="flex-row items-start gap-3 rounded-lg border border-border bg-surface p-3">
      <Icon as={icon} size={20} color="foreground" />
      <Text
        maxFontSizeMultiplier={1.4}
        className="min-w-0 flex-1 font-body text-sm leading-5 text-foreground"
      >
        {text}
      </Text>
    </View>
  );
}
