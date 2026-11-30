import { Button } from "heroui-native";
import { CloudOff, WifiOff } from "lucide-react-native";
import { Text } from "react-native";

import { ERROR_COPY, errorKind } from "@/src/components/ui/error-kind";
import { Notice } from "@/src/components/ui/notice";
import { useI18n } from "@/src/components/i18n/i18n";

/**
 * A read that did not answer, inside a screen that keeps drawing the rest (ui.md section 5): what
 * did not load (`title`), the shared description for the kind of failure (the connection one while
 * offline) and Try again only when trying again can help. Never the server's own words.
 */
export function ReadFailed({
  title,
  error,
  online,
  onRetry,
  testID,
}: {
  title: string;
  error: unknown;
  online: boolean;
  onRetry: () => void;
  testID: string;
}) {
  const { t } = useI18n();
  const copy = ERROR_COPY[errorKind(error, online)];
  return (
    <Notice
      testID={testID}
      tone={online ? "danger" : "warning"}
      icon={online ? CloudOff : WifiOff}
      role="alert"
      title={title}
      {...(copy.action === "retry"
        ? {
            action: (
              <Button
                testID={`${testID}.retry`}
                variant="secondary"
                size="sm"
                className="min-h-11 self-start"
                accessibilityLabel={t("mobile.queryState.retry")}
                onPress={onRetry}
              >
                <Button.Label className="font-body-semibold">
                  {t("mobile.queryState.retry")}
                </Button.Label>
              </Button>
            ),
          }
        : {})}
    >
      {t(copy.descriptionKey)}
    </Notice>
  );
}

/** The one line under a control that is switched off while there is no connection. */
export function NeedsConnection({ testID }: { testID: string }) {
  const { t } = useI18n();
  return (
    <Text testID={testID} accessibilityLiveRegion="polite" className="font-body text-sm text-muted">
      {t("mobile.offline.needsConnection")}
    </Text>
  );
}
