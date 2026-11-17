import { router } from "expo-router";
import { useState } from "react";
import { Archive, LogOut, Trash2, type LucideIcon } from "lucide-react-native";
import { ScrollView, Text, View } from "react-native";
import { Button, Input, Label, Spinner, TextField } from "heroui-native";

import { CalmNotice } from "@/components/security/calm-notice";
import { ExternalLink } from "@/components/ui/external-mark";
import { Icon } from "@/components/ui/icon";
import { Title } from "@/components/ui/typography";
import * as Haptics from "@/lib/haptics";
import { useToast } from "@/lib/toast";
import { useSession } from "@/lib/session";
import { useI18n } from "@/lib/i18n";
import { useRequestAccountDeletion } from "@academorix/api/react";
import { ApiError, isApiError } from "@academorix/api";
import { consoleUrl } from "@/lib/console-url";
import { AUTH_FORM_MAX_WIDTH } from "@/lib/layout";
import { verticalScrollProps } from "@/lib/scroll";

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
 * Explains that sign-in stops now and data is erased after 30 days.
 * Requires typing DELETE to confirm, then calls the deletion hook,
 * signs out and returns to sign-in.
 */
export default function AccountDeletionScreen() {
  const { t } = useI18n();
  const { toast } = useToast();
  const { signOut } = useSession();
  const [confirmText, setConfirmText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [ownerRefused, setOwnerRefused] = useState(false);
  const deletionMutation = useRequestAccountDeletion();

  const canConfirm = confirmText === "DELETE";
  const isDeleting = deletionMutation.isPending;

  const handleConfirm = async () => {
    if (!canConfirm || isDeleting) return;

    setError(null);
    setOwnerRefused(false);
    try {
      await deletionMutation.mutateAsync({});
      // Sign out and return to sign-in screen
      signOut();
      router.replace("/sign-in");
    } catch (e) {
      if (isApiError(e, "failed_precondition") && e.message === OWNER_REFUSED) {
        setOwnerRefused(true);
        return;
      }
      const err = e instanceof ApiError ? e : null;
      const message = err?.message ?? t("accountDeletion.error");
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      toast.show({ variant: "danger", label: message });
      setError(message);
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
          <Consequence icon={LogOut} text={t("mobile.accountDeletion.signInStops")} />
          <Consequence icon={Trash2} text={t("mobile.accountDeletion.erased")} />
          <Consequence icon={Archive} text={t("accountDeletion.retention")} />
        </View>
      </View>

      <TextField isDisabled={isDeleting}>
        <Label className="font-body-semibold">{t("accountDeletion.confirmLabel")}</Label>
        <Input
          testID="accountDeletion.confirmInput"
          accessibilityLabel={t("accountDeletion.confirmHint")}
          value={confirmText}
          onChangeText={setConfirmText}
          placeholder={t("accountDeletion.placeholder")}
          className="font-body"
          autoCapitalize="characters"
          autoCorrect={false}
        />
      </TextField>

      {error ? <CalmNotice kind="danger" testID="accountDeletion.error" text={error} /> : null}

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
        <Button
          testID="accountDeletion.confirm"
          variant="danger"
          size="lg"
          isDisabled={!canConfirm || isDeleting}
          onPress={handleConfirm}
          accessibilityLabel={t("accountDeletion.deleteButton")}
        >
          {isDeleting ? <Spinner size="sm" /> : null}
          <Button.Label className="font-body-semibold">
            {isDeleting ? t("accountDeletion.deleting") : t("accountDeletion.deleteButton")}
          </Button.Label>
        </Button>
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
    <View className="flex-row items-start gap-3 rounded-lg bg-surface-secondary p-3">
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
