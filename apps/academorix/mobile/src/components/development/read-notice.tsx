import { Button } from "heroui-native";

import { Notice } from "@/src/components/ui/notice";
import { ERROR_COPY, errorKind } from "@/src/components/ui/error-kind";
import { useIsOnline } from "@/src/functions/connectivity.function";
import { useI18n } from "@/src/components/i18n/i18n";

/**
 * A read that did not finish, said inside a screen that still has something else to show: what did
 * not load (the title), why (the shared description for the kind of failure, or a screen's own
 * `note`), and Try again only when trying again can help. Same shape as `HistoryFailed` on the
 * payments screen; a warning notice, so the icon and words carry it, not the colour.
 */
export function ReadNotice({
  title,
  error,
  onRetry,
  testID,
  note,
}: {
  title: string;
  error: unknown;
  onRetry: () => void;
  testID: string;
  /** Replaces the shared description when the screen can say something more exact. */
  note?: string;
}) {
  const { t } = useI18n();
  const online = useIsOnline();
  const copy = ERROR_COPY[errorKind(error, online)];
  return (
    <Notice
      tone="warning"
      title={title}
      testID={testID}
      action={
        copy.action === "retry" ? (
          <Button
            size="sm"
            variant="secondary"
            className="min-h-11 self-start"
            testID={`${testID}.retry`}
            accessibilityLabel={t("mobile.queryState.retry")}
            onPress={onRetry}
          >
            <Button.Label>{t("mobile.queryState.retry")}</Button.Label>
          </Button>
        ) : undefined
      }
    >
      {note ?? t(copy.descriptionKey)}
    </Notice>
  );
}
