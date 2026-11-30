import { normalizePath } from "@academorix/analytics";
import { useTrack } from "@academorix/analytics/native";
import { SUPPORT_TICKET_CATEGORIES, type SupportTicketCategory } from "@academorix/api";
import { useCreateSupportTicket } from "@academorix/api/react";
import * as Application from "expo-application";
import Constants from "expo-constants";
import * as Haptics from "@/src/functions/haptics.function";
import { router, useLocalSearchParams } from "expo-router";
import { Button } from "heroui-native";
import { Info } from "lucide-react-native";
import { useState } from "react";
import { Alert, Text, View } from "react-native";

import { useToast } from "@/src/functions/toast.function";
import { ChoiceChip, ChoiceGroup } from "@/src/components/commerce/choice-chip";
import { toastFailure } from "@/src/components/commerce/feedback";
import { NeedsConnection } from "@/src/components/ai/read-failed";
import { ButtonSpinner } from "@/src/components/ui/button-spinner";
import { FormScreen } from "@/src/components/ui/form-screen";
import { Icon } from "@/src/components/ui/icon";
import { Title } from "@/src/components/ui/typography";
import { useIsOnline } from "@/src/functions/connectivity.function";
import { useI18n } from "@/src/components/i18n/i18n";
import { FormField } from "@/src/components/ui/form-field";

const MESSAGE_MIN = 10;
const MESSAGE_MAX = 5000;

/** "1.4.0 (212)" — the store version plus the native build, else the bundled config version. */
function appVersion(): string {
  const version = Application.nativeApplicationVersion ?? Constants.expoConfig?.version ?? "0";
  const build = Application.nativeBuildVersion;
  return build ? `${version} (${build})` : version;
}

/**
 * Contact support (spec 046, criteria 6.3, 6.4, 7.3): a category and a message; the ticket
 * carries the surface, the screen it was opened from, the app version and the locale. No
 * screenshot is attached on mobile in this release, and the form says so. A native formSheet.
 */
export default function ContactSupport() {
  const { t, locale } = useI18n();
  const params = useLocalSearchParams<{ route?: string }>();
  const route = params.route && params.route.startsWith("/") ? params.route : "/help";
  const create = useCreateSupportTicket();
  const online = useIsOnline();
  const track = useTrack();
  const { toast } = useToast();
  const [category, setCategory] = useState<SupportTicketCategory>("question");
  const [message, setMessage] = useState("");
  const [submitted, setSubmitted] = useState(false);

  const tooShort = message.trim().length < MESSAGE_MIN;

  const submit = async () => {
    setSubmitted(true);
    if (tooShort) return;
    try {
      const ticket = await create.mutateAsync({
        surface: "mobile",
        route,
        category,
        message: message.trim(),
        appVersion: appVersion(),
        locale,
        screenshotRef: null,
      });
      track("help_ticket", { route: normalizePath(route), category });
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      Alert.alert(t("support.ticket.title"), t("support.ticket.sent", { id: ticket.id }), [
        { text: t("support.mobile.done"), onPress: () => router.back() },
      ]);
    } catch (e) {
      toastFailure(toast, t("support.mobile.failed"), e);
    }
  };

  return (
    <FormScreen>
      <Title>{t("support.ticket.title")}</Title>

      <ChoiceGroup label={t("support.ticket.category")}>
        {SUPPORT_TICKET_CATEGORIES.map((c) => (
          <ChoiceChip
            key={c}
            label={t(`support.ticket.category.${c}`)}
            selected={category === c}
            onPress={() => setCategory(c)}
          />
        ))}
      </ChoiceGroup>

      <FormField
        label={t("support.ticket.message")}
        required
        multiline
        rows={6}
        invalid={submitted && tooShort}
        error={t("support.mobile.ticket.tooShort")}
        value={message}
        onChangeText={setMessage}
        placeholder={t("support.ticket.messageHint")}
        inputProps={{
          accessibilityHint: t("support.ticket.messageHint"),
          maxLength: MESSAGE_MAX,
        }}
      />

      <View
        accessible
        accessibilityLabel={t("support.ticket.noScreenshot")}
        className="flex-row items-start gap-2 rounded-md border border-border bg-surface p-3"
      >
        <Icon as={Info} size={16} color="muted" />
        <Text className="flex-1 font-body text-sm text-muted">
          {t("support.ticket.noScreenshot")}
        </Text>
      </View>

      <Button
        size="lg"
        isDisabled={create.isPending || !online}
        onPress={() => void submit()}
        accessibilityLabel={t("support.ticket.send")}
      >
        {create.isPending ? <ButtonSpinner /> : null}
        <Button.Label className="font-body-semibold">{t("support.ticket.send")}</Button.Label>
      </Button>
      {!online ? <NeedsConnection testID="help-contact-offline" /> : null}
    </FormScreen>
  );
}
