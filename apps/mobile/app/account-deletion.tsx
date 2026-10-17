import { router } from "expo-router";
import { useState } from "react";
import { Linking, ScrollView, Text, View, TextInput } from "react-native";
import { Button } from "heroui-native";

import { Title } from "@/components/ui/typography";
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
      await deletionMutation.mutateAsync();
      // Sign out and return to sign-in screen
      signOut();
      router.replace("/sign-in");
    } catch (e) {
      if (isApiError(e, "failed_precondition") && e.message === OWNER_REFUSED) {
        setOwnerRefused(true);
        return;
      }
      const err = e instanceof ApiError ? e : null;
      setError(err?.message ?? t("accountDeletion.error"));
    }
  };

  const handleCancel = () => {
    router.back();
  };

  return (
    <ScrollView
      {...verticalScrollProps({ refreshable: false })}
      contentContainerStyle={{ ...SHEET_CONTENT, gap: 24, padding: 20 }}
    >
      <View style={{ gap: 16 }}>
        <Title>{t("accountDeletion.title")}</Title>
        <Text className="font-body text-muted">{t("accountDeletion.explanation")}</Text>
        <Text className="font-body text-muted">{t("accountDeletion.retention")}</Text>
      </View>

      <View style={{ gap: 12 }}>
        <Text className="font-body-semibold text-text">{t("accountDeletion.confirmLabel")}</Text>
        <TextInput
          testID="accountDeletion.confirmInput"
          accessibilityLabel={t("accountDeletion.confirmHint")}
          value={confirmText}
          onChangeText={setConfirmText}
          placeholder={t("accountDeletion.placeholder")}
          className="rounded-md border border-border bg-surface px-3 py-2 font-body text-text"
          editable={!isDeleting}
          autoCapitalize="characters"
          autoCorrect={false}
        />
      </View>

      {error ? <Text className="font-body text-destructive">{error}</Text> : null}

      {ownerRefused ? (
        <View style={{ gap: 12 }}>
          <Text className="font-body text-destructive">{t("accountDeletion.ownerRefused")}</Text>
          {OWNERSHIP_URL ? (
            <Button
              variant="secondary"
              onPress={() => void Linking.openURL(OWNERSHIP_URL)}
              accessibilityLabel={t("accountDeletion.openConsole")}
            >
              <Button.Label className="font-body-semibold">
                {t("accountDeletion.openConsole")}
              </Button.Label>
            </Button>
          ) : null}
        </View>
      ) : null}

      <View style={{ gap: 12, paddingTop: 16 }}>
        <Button
          testID="accountDeletion.confirm"
          variant="danger"
          size="lg"
          isDisabled={!canConfirm || isDeleting}
          onPress={handleConfirm}
          accessibilityLabel={t("accountDeletion.deleteButton")}
        >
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
