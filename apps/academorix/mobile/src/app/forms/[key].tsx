import { usePublishedForm } from "@academorix/api/react";
import type { StoredForm } from "@academorix/forms/stored";
import { localize } from "@academorix/forms/stored";
import { Stack, useLocalSearchParams } from "expo-router";
import { useMemo } from "react";
import { Text, View } from "react-native";

import { StoredFormView } from "@/src/components/shared/stored-form-view";
import { QueryPending, Screen } from "@/src/components/ui/screen";
import * as Haptics from "@/src/functions/haptics.function";
import { useI18n } from "@/src/components/i18n/i18n";
import { useToast } from "@/src/functions/toast.function";

/*
 * A published academy form (row 12.37), drawn with the native renderer — the same version the
 * console previews, so v2 can be checked side by side. `?version=` opens an older published
 * version (what an earlier answer used). Drafts never reach this screen: the server answers
 * published versions only. Answers are checked here, not sent: the registration and enrolment
 * flows that store them with the form key + version pick the form up separately.
 */
export default function PublishedFormScreen() {
  const { t, locale } = useI18n();
  const { toast } = useToast();
  const params = useLocalSearchParams<{ key: string; version?: string }>();
  const version = params.version ? Number(params.version) : undefined;
  const q = usePublishedForm(
    params.key
      ? {
          key: params.key,
          ...(version !== undefined && Number.isInteger(version) ? { version } : {}),
        }
      : null,
  );
  const locales = useMemo(() => [locale, "en"], [locale]);

  if (!q.data) return <QueryPending query={q} rows={4} title={t("mobile.queryState.title.form")} />;
  const doc = q.data.document as StoredForm;

  return (
    <Screen testID="form.root">
      <Stack.Screen options={{ title: localize(doc.title, locales) ?? t("mobile.header.form") }} />
      <View testID="form.version" className="gap-1">
        <Text className="font-body text-sm text-muted">
          {t("mobile.forms.stored.version", { version: q.data.version })}
        </Text>
      </View>
      <StoredFormView
        document={doc}
        locales={locales}
        submitLabel={t("mobile.forms.stored.check")}
        onSubmit={() => {
          void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
          toast.show({ variant: "success", label: t("mobile.forms.stored.valid") });
        }}
      />
    </Screen>
  );
}
