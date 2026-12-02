import type { CommunityLiveStart } from "@academorix/api";
import { useCommunityHome, useLivePreflight, useStartLiveSession } from "@academorix/api/react";
import { router } from "expo-router";
import { Button } from "heroui-native";
import { TriangleAlert } from "lucide-react-native";
import { useEffect, useState } from "react";
import { ScrollView, Text, View } from "react-native";

import { AudiencePicker } from "@/src/components/community/audience-picker";
import { toastFailure } from "@/src/components/commerce/feedback";
import { ButtonSpinner } from "@/src/components/ui/button-spinner";
import { ERROR_COPY, errorKind } from "@/src/components/ui/error-kind";
import { Icon } from "@/src/components/ui/icon";
import { Notice } from "@/src/components/ui/notice";
import { QueryState } from "@/src/components/ui/screen";
import { Title } from "@/src/components/ui/typography";
import { SwitchRow } from "@/src/components/ui/switch-row";
import { useReachableAudiences } from "@/src/components/community/hooks";
import { playCommunitySound } from "@/src/functions/community-sound.function";
import { useIsOnline } from "@/src/functions/connectivity.function";
import * as Haptics from "@/src/functions/haptics.function";
import { useI18n, useTn } from "@/src/components/i18n/i18n";
import { verticalScrollProps } from "@/src/functions/scroll.function";
import { useToast } from "@/src/functions/toast.function";
import { FormField } from "@/src/components/ui/form-field";

/*
 * Go live (staff, only where `home.livePaths` is not empty). Before starting, the audience's photo
 * consent is checked: if any athlete lacks it, the broadcaster must confirm the camera will keep
 * them out of shot. The ingest address and stream key are shown once, here, and never stored,
 * logged or sent anywhere: leaving this screen discards them.
 */
export default function GoLive() {
  const { t } = useI18n();
  const tn = useTn();
  const { toast } = useToast();
  const online = useIsOnline();
  const home = useCommunityHome();
  const preflight = useLivePreflight();
  const start = useStartLiveSession();
  const [path, setPath] = useState<string | null>(null);
  const [title, setTitle] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const [started, setStarted] = useState<CommunityLiveStart | null>(null);
  const livePaths = useReachableAudiences(home.data?.livePaths);
  const scopePath = path ?? livePaths[0] ?? null;

  const { mutate: check } = preflight;
  useEffect(() => {
    if (scopePath) check({ scopePath });
  }, [scopePath, check]);

  const without = preflight.data?.athletesWithoutConsent ?? 0;
  const needsConfirm = without > 0;
  const ready =
    !!scopePath &&
    title.trim().length >= 2 &&
    !!preflight.data &&
    preflight.data.video &&
    (!needsConfirm || confirmed) &&
    !start.isPending;

  const go = () => {
    if (!scopePath) return;
    start
      .mutateAsync({
        scopePath,
        title: title.trim(),
        ...(needsConfirm ? { cameraExcludesConfirmed: confirmed } : {}),
      })
      .then((s) => {
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        playCommunitySound("liveStart");
        setStarted(s);
      })
      .catch((e: unknown) => {
        toastFailure(toast, t("mobile.feedback.wentWrong"), e);
      });
  };

  return (
    <ScrollView
      {...verticalScrollProps()}
      keyboardShouldPersistTaps="handled"
      contentContainerClassName="gap-4 px-5 pb-10 pt-6"
    >
      <Title>{t("mobile.community.live.goLive")}</Title>
      {started ? (
        <View className="gap-4">
          <View
            className="gap-2 rounded-md border border-border bg-surface p-4"
            testID="community.live.ingest"
          >
            <Text className="font-body-semibold text-base text-foreground">
              {t("mobile.community.live.ingestTitle")}
            </Text>
            <Text className="font-body text-sm text-muted">
              {t("mobile.community.live.ingestOnce")}
            </Text>
            <Text className="font-body text-sm text-foreground">
              {t("mobile.community.live.ingestGuide")}
            </Text>
            {started.ingest ? (
              <>
                <Text className="font-body-semibold text-xs text-muted">
                  {t("mobile.community.live.ingestUrl")}
                </Text>
                <Text selectable className="font-body text-sm text-foreground">
                  {started.ingest.url}
                </Text>
                <Text className="font-body-semibold text-xs text-muted">
                  {t("mobile.community.live.streamKey")}
                </Text>
                <Text selectable className="font-body text-sm text-foreground">
                  {started.ingest.streamKey}
                </Text>
              </>
            ) : (
              <Text className="font-body text-sm text-foreground">
                {t("mobile.community.live.noIngest")}
              </Text>
            )}
          </View>
          <Button
            size="lg"
            testID="community.live.open"
            accessibilityLabel={t("mobile.community.live.open")}
            onPress={() =>
              router.replace({ pathname: "/community/live/[id]", params: { id: started.id } })
            }
          >
            <Button.Label className="font-body-semibold">
              {t("mobile.community.live.open")}
            </Button.Label>
          </Button>
        </View>
      ) : (
        <QueryState query={home} title={t("mobile.queryState.title.community")}>
          {() => (
            <View className="gap-4">
              <AudiencePicker
                paths={livePaths}
                value={scopePath}
                onChange={(p) => {
                  setPath(p);
                  setConfirmed(false);
                }}
              />
              <FormField
                label={t("mobile.community.live.titleLabel")}
                hideLabel
                required
                testID="community.live.title"
                value={title}
                onChangeText={setTitle}
                placeholder={t("mobile.community.live.titlePlaceholder")}
                inputClassName="font-body"
                inputProps={{ maxLength: 80 }}
              />
              {preflight.isPending && scopePath ? (
                <Text
                  testID="community.live.preflight.checking"
                  accessibilityRole="progressbar"
                  className="px-1 font-body text-sm text-muted"
                >
                  {t("mobile.community.state.preflightChecking")}
                </Text>
              ) : null}
              {preflight.isError && scopePath ? (
                <Notice
                  tone="warning"
                  compact
                  testID="community.live.preflight.error"
                  title={t("mobile.community.state.preflightFailed")}
                  action={
                    ERROR_COPY[errorKind(preflight.error, online)].action === "retry" ? (
                      <Button
                        size="sm"
                        variant="secondary"
                        className="min-h-11 self-start"
                        testID="community.live.preflight.retry"
                        accessibilityLabel={t("mobile.queryState.retry")}
                        onPress={() => check({ scopePath })}
                      >
                        <Button.Label className="font-body-semibold">
                          {t("mobile.queryState.retry")}
                        </Button.Label>
                      </Button>
                    ) : undefined
                  }
                >
                  {t(ERROR_COPY[errorKind(preflight.error, online)].descriptionKey)}
                </Notice>
              ) : null}
              {preflight.data && !preflight.data.video ? (
                <Text className="font-body text-sm text-muted">
                  {t("mobile.community.live.videoOff")}
                </Text>
              ) : null}
              {preflight.data && needsConfirm ? (
                <View
                  testID="community.live.consent"
                  className="gap-3 rounded-md border border-border bg-surface p-4"
                >
                  <View className="flex-row items-start gap-2">
                    <Icon as={TriangleAlert} size={18} color="warning" />
                    <Text className="flex-1 font-body text-sm text-foreground">
                      {t("mobile.community.live.noConsent", { count: without })}
                    </Text>
                  </View>
                  <SwitchRow
                    variant="plain"
                    titleClassName="font-body-semibold text-sm text-foreground"
                    title={tn("mobile.community.live.confirmCamera")}
                    switchTestID="community.live.confirm"
                    accessibilityLabel={t("mobile.community.live.confirmCamera")}
                    selected={confirmed}
                    onSelectedChange={setConfirmed}
                  />
                </View>
              ) : null}
              <Button
                size="lg"
                isDisabled={!ready || !online}
                testID="community.live.start"
                accessibilityLabel={t("mobile.community.live.start")}
                onPress={go}
              >
                {start.isPending ? <ButtonSpinner /> : null}
                <Button.Label className="font-body-semibold">
                  {t("mobile.community.live.start")}
                </Button.Label>
              </Button>
              {!online ? (
                <Text testID="community.live.offline" className="px-1 font-body text-sm text-muted">
                  {t("mobile.offline.needsConnection")}
                </Text>
              ) : null}
            </View>
          )}
        </QueryState>
      )}
    </ScrollView>
  );
}
