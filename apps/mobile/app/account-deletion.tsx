import { router } from "expo-router";
import { useState } from "react";
import { ScrollView, Text, View, TextInput } from "react-native";
import { Button } from "heroui-native";

import { Title } from "@/components/ui/typography";
import { useSession } from "@/lib/session";
import { useI18n } from "@/lib/i18n";
import { useRequestAccountDeletion } from "@academorix/api/react";
import { ApiError } from "@academorix/api";
import { AUTH_FORM_MAX_WIDTH } from "@/lib/layout";
import { verticalScrollProps } from "@/lib/scroll";

/** On an iPad the sheet is wider than a phone: the form keeps the Auth Frame's column width. */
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
  const deletionMutation = useRequestAccountDeletion();

  const canConfirm = confirmText === "DELETE";
  const isDeleting = deletionMutation.isPending;

  const handleConfirm = async () => {
    if (!canConfirm || isDeleting) return;

    setError(null);
    try {
      await deletionMutation.mutateAsync();
      // Sign out and return to sign-in screen
      signOut();
      router.replace("/sign-in");
    } catch (e) {
      const err = e instanceof ApiError ? e : null;
      setError(err?.message ?? "An error occurred");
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
        <Text className="font-body text-muted">
          {t("accountDeletion.explanation")}
        </Text>
        <Text className="font-body text-muted">
          {t("accountDeletion.retention")}
        </Text>
      </View>

      <View style={{ gap: 12 }}>
        <Text className="font-body-semibold text-text">
          {t("accountDeletion.confirmLabel")}
        </Text>
        <TextInput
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

      {error ? (
        <Text className="font-body text-destructive">{error}</Text>
      ) : null}

      <View style={{ gap: 12, paddingTop: 16 }}>
        <Button
          variant="danger"
          size="lg"
          isDisabled={!canConfirm || isDeleting}
          onPress={handleConfirm}
          accessibilityLabel={t("accountDeletion.deleteButton")}
        >
          <Button.Label className="font-body-semibold">
            {isDeleting
              ? t("accountDeletion.deleting")
              : t("accountDeletion.deleteButton")}
          </Button.Label>
        </Button>
        <Button
          variant="secondary"
          size="lg"
          isDisabled={isDeleting}
          onPress={handleCancel}
          accessibilityLabel={t("common.cancel")}
        >
          <Button.Label className="font-body-semibold">{t("common.cancel")}</Button.Label>
        </Button>
      </View>
    </ScrollView>
  );
}
