import { isApiError, type PhoneStateView } from "@academorix/api";
import { useCheckPhoneState, useFlag, usePairPhone, usePhoneRecord } from "@academorix/api/react";
import { Stack } from "expo-router";
import { Button } from "heroui-native";
import { CircleDot, CirclePause, Smartphone, Square, Video } from "lucide-react-native";
import { useCallback, useEffect, useRef, useState } from "react";
import { Alert, Text, View } from "react-native";

import { toastFailure } from "@/src/components/commerce/feedback";
import { BusyButton } from "@/src/components/ui/busy-button";
import { ButtonSpinner } from "@/src/components/ui/button-spinner";
import { FormField } from "@/src/components/ui/form-field";
import { Icon } from "@/src/components/ui/icon";
import { MessageScreen } from "@/src/components/ui/message-screen";
import { Notice } from "@/src/components/ui/notice";
import { Pill } from "@/src/components/ui/pill";
import { Rise } from "@/src/components/ui/rise";
import { Screen } from "@/src/components/ui/screen";
import { Card } from "@/src/components/ui/section";
import { Title } from "@/src/components/ui/typography";
import {
  cameraCredential,
  forgetCameraCredential,
  keepCameraCredential,
} from "@/src/functions/camera-phone.function";
import {
  cleanCode,
  codeComplete,
  holdLine,
  phoneChip,
  pollMs,
  publishTarget,
  recordAction,
  shouldPublish,
} from "@/src/functions/camera-phone-words.function";
import {
  cameraPublisherReady,
  startPublishing,
  stopPublishing,
} from "@/src/functions/camera-publisher.function";
import { time } from "@/src/functions/format.function";
import * as Haptics from "@/src/functions/haptics.function";
import { useI18n } from "@/src/components/i18n/i18n";
import { useToast } from "@/src/functions/toast.function";

/**
 * A phone on a tripod (ACA-2830, Cameras 1; the console side is board VenueCameraAdd "A phone on a tripod"). Opened
 * from Me → Camera while the academy's cameras are switched on. The first time, a coach types the one-time code the
 * console shows (it works once, for 10 minutes, for that venue only); the phone keeps the credential it gets in the
 * secure store and nothing else. Then the screen shows the camera, the session running in its space and a line that
 * says why it is not recording (a word, never a child's name). Record works only for the session running now with
 * recording switched on; the consent gate on the server then decides at once, and the phone sends its picture only
 * while the server says it records (the address and key come with that answer and are never kept). Stop ends it at
 * once. "Stop using this phone" forgets the credential. The video sender is a native module this build may not have
 * yet: then Record stays off and the screen says so.
 */
export default function CameraPhoneScreen() {
  const { t } = useI18n();
  // Both switches are the server's answer (the academy's Ops switch and the platform kill switch).
  const academyOn = useFlag("venue.cameras") === true;
  const platformOn = useFlag("venue.cameras.available") === true;
  const on = academyOn && platformOn;
  const [credential, setCredential] = useState<string | null | undefined>(undefined);

  useEffect(() => {
    let live = true;
    void cameraCredential().then((c) => {
      if (live) setCredential(c);
    });
    return () => {
      live = false;
    };
  }, []);

  if (!on)
    return (
      <MessageScreen
        headerTitle={t("mobile.camera.title")}
        illustration="onboarding"
        title={t("mobile.camera.off.title")}
        description={t("mobile.camera.off.body")}
      />
    );

  return (
    <>
      <Stack.Screen options={{ title: t("mobile.camera.title"), headerLargeTitle: true }} />
      {credential === undefined ? (
        <Screen>
          <ButtonSpinner />
        </Screen>
      ) : credential === null ? (
        <PairPhone onPaired={setCredential} />
      ) : (
        <RecordPhone credential={credential} onForgotten={() => setCredential(null)} />
      )}
    </>
  );
}

function PairPhone({ onPaired }: { onPaired: (credential: string) => void }) {
  const { t } = useI18n();
  const { toast } = useToast();
  const pair = usePairPhone();
  const [code, setCode] = useState("");
  const [wrong, setWrong] = useState(false);

  const submit = async () => {
    if (!codeComplete(code)) return;
    try {
      const out = await pair.mutateAsync({ code: cleanCode(code) });
      await keepCameraCredential(out.credential);
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      onPaired(out.credential);
    } catch (e) {
      if (isApiError(e)) {
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
        setWrong(true);
      } else toastFailure(toast, t("mobile.camera.pair.failed"), e);
    }
  };

  return (
    <Screen keyboardShouldPersistTaps="handled">
      <Rise index={0} className="gap-1">
        <Title>{t("mobile.camera.pair.title")}</Title>
        <Text className="font-body text-sm text-muted">{t("mobile.camera.pair.body")}</Text>
      </Rise>
      <Rise index={1}>
        <FormField
          label={t("mobile.camera.pair.label")}
          labelClassName="font-body-semibold"
          kind="url"
          required
          invalid={wrong}
          error={t("mobile.camera.pair.wrong")}
          testID="camera.pair.code"
          value={code}
          onChangeText={(v) => {
            setCode(v);
            setWrong(false);
          }}
          inputClassName="font-body"
          inputProps={{
            autoFocus: true,
            autoCapitalize: "characters",
            returnKeyType: "go",
            onSubmitEditing: () => void submit(),
          }}
        />
      </Rise>
      <Rise index={2}>
        <BusyButton
          busy={pair.isPending}
          size="lg"
          testID="camera.pair.submit"
          isDisabled={!codeComplete(code) || pair.isPending}
          onPress={() => void submit()}
          accessibilityLabel={t("mobile.camera.pair.submit")}
        >
          <Button.Label className="font-body-semibold">
            {t("mobile.camera.pair.submit")}
          </Button.Label>
        </BusyButton>
      </Rise>
      <Notice tone="info" title={t("mobile.camera.pair.noteTitle")}>
        {t("mobile.camera.pair.note")}
      </Notice>
    </Screen>
  );
}

function RecordPhone({ credential, onForgotten }: { credential: string; onForgotten: () => void }) {
  const { t } = useI18n();
  const { toast } = useToast();
  const check = useCheckPhoneState();
  const press = usePhoneRecord();
  const [state, setState] = useState<PhoneStateView | null>(null);
  const [refused, setRefused] = useState(false);
  const ready = cameraPublisherReady();
  const sending = useRef<string | null>(null);
  const checkRef = useRef(check.mutateAsync);
  useEffect(() => {
    checkRef.current = check.mutateAsync;
  });

  const forget = useCallback(async () => {
    await stopPublishing();
    sending.current = null;
    await forgetCameraCredential();
    onForgotten();
  }, [onForgotten]);

  // Ask the server again every `pollSeconds` it says; a refused credential (the camera was removed) is forgotten.
  useEffect(() => {
    let live = true;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const ask = async () => {
      let wait = pollMs(undefined);
      try {
        const s = await checkRef.current({ credential });
        if (!live) return;
        setState(s);
        wait = pollMs(s.pollSeconds);
      } catch (e) {
        if (!live) return;
        if (isApiError(e, "unauthenticated") || isApiError(e, "not_found")) {
          setRefused(true);
          await forget();
          return;
        }
      }
      if (live) timer = setTimeout(() => void ask(), wait);
    };
    void ask();
    return () => {
      live = false;
      if (timer) clearTimeout(timer);
    };
  }, [credential, forget]);

  // Send the picture only while the server says it records; stop the moment it says otherwise.
  useEffect(() => {
    if (!state) return;
    const target = publishTarget(state.ingest);
    if (shouldPublish(state, ready) && target) {
      const id = `${target.protocol}:${target.url}`;
      if (sending.current === id) return;
      sending.current = id;
      void startPublishing(target).then((ok) => {
        if (!ok) sending.current = null;
      });
    } else if (sending.current) {
      sending.current = null;
      void stopPublishing();
    }
  }, [state, ready]);

  // Leaving the screen stops the sender (the server's gate still decides what is recorded).
  useEffect(
    () => () => {
      void stopPublishing();
    },
    [],
  );

  const act = async (on: boolean) => {
    try {
      const s = await press.mutateAsync({ credential, on });
      setState(s);
      void Haptics.notificationAsync(
        on ? Haptics.NotificationFeedbackType.Success : Haptics.NotificationFeedbackType.Warning,
      );
    } catch (e) {
      toastFailure(toast, on ? t("mobile.camera.recordFailed") : t("mobile.camera.stopFailed"), e);
    }
  };

  const confirmForget = () =>
    Alert.alert(t("mobile.camera.forget.title"), t("mobile.camera.forget.body"), [
      { text: t("mobile.camera.forget.keep"), style: "cancel" },
      {
        text: t("mobile.camera.forget.confirm"),
        style: "destructive",
        onPress: () => void forget(),
      },
    ]);

  if (refused) return <PairPhone onPaired={() => setRefused(false)} />;
  if (!state)
    return (
      <Screen>
        <ButtonSpinner />
      </Screen>
    );

  const chip = phoneChip(state.state);
  const hold = holdLine(state);
  const action = recordAction(state.state);
  const chipIcon =
    state.state === "recording" ? CircleDot : state.state === "held" ? CirclePause : Video;

  return (
    <Screen>
      <Rise index={0}>
        <Card className="gap-3">
          <View className="flex-row items-center gap-3">
            <View className="size-10 items-center justify-center rounded-md bg-surface-secondary">
              <Icon as={Smartphone} size={20} color="muted" />
            </View>
            <View className="min-w-0 flex-1">
              <Text className="font-body-semibold text-base text-foreground" numberOfLines={1}>
                {state.cameraName}
              </Text>
              <Text className="font-body text-sm text-muted" numberOfLines={1}>
                {state.spaceName
                  ? t("mobile.camera.where", { venue: state.venueName, space: state.spaceName })
                  : state.venueName}
              </Text>
            </View>
          </View>
          <Pill
            icon={chipIcon}
            label={
              chip.key === "recording"
                ? t("mobile.camera.state.recording")
                : chip.key === "held"
                  ? t("mobile.camera.state.held")
                  : chip.key === "ready"
                    ? t("mobile.camera.state.ready")
                    : chip.key === "no_session"
                      ? t("mobile.camera.state.no_session")
                      : t("mobile.camera.state.not_added")
            }
            tone={chip.tone}
          />
          {state.session ? (
            <Text className="font-body text-sm text-foreground">
              {t("mobile.camera.session", {
                team: state.session.teamName ?? t("mobile.camera.sessionUnnamed"),
                time: time(state.session.endsAt),
              })}
            </Text>
          ) : null}
          {hold ? (
            <Text className="font-body text-sm text-muted" accessibilityLiveRegion="polite">
              {hold === "consent_missing"
                ? t("mobile.camera.hold.consent_missing")
                : hold === "nobody_checked_in"
                  ? t("mobile.camera.hold.nobody_checked_in")
                  : hold === "recording_off"
                    ? t("mobile.camera.hold.recording_off")
                    : hold === "no_session"
                      ? t("mobile.camera.hold.no_session")
                      : hold === "switched_off"
                        ? t("mobile.camera.hold.switched_off")
                        : t("mobile.camera.hold.unknown")}
            </Text>
          ) : null}
          {state.state === "not_added" ? (
            <Text className="font-body text-sm text-muted">{t("mobile.camera.notAdded")}</Text>
          ) : null}
        </Card>
      </Rise>

      {!ready ? (
        <Notice tone="warning" title={t("mobile.camera.noSender.title")}>
          {t("mobile.camera.noSender.body")}
        </Notice>
      ) : null}

      {action === "record" ? (
        <Button
          size="lg"
          testID="camera.record"
          isDisabled={!ready || press.isPending}
          onPress={() => void act(true)}
          accessibilityLabel={t("mobile.camera.record")}
          accessibilityHint={t("mobile.camera.recordHint")}
        >
          <Icon as={CircleDot} size={18} color="accent-foreground" />
          <Button.Label className="font-body-semibold">{t("mobile.camera.record")}</Button.Label>
        </Button>
      ) : action === "stop" ? (
        <Button
          size="lg"
          variant="danger"
          testID="camera.stop"
          isDisabled={press.isPending}
          onPress={() => void act(false)}
          accessibilityLabel={t("mobile.camera.stop")}
        >
          <Icon as={Square} size={18} color="background" />
          <Button.Label className="font-body-semibold">{t("mobile.camera.stop")}</Button.Label>
        </Button>
      ) : null}

      <Text className="font-body text-sm text-muted">{t("mobile.camera.footnote")}</Text>

      <Button
        variant="secondary"
        testID="camera.forget"
        onPress={confirmForget}
        accessibilityLabel={t("mobile.camera.forget.action")}
      >
        <Button.Label className="font-body-semibold">
          {t("mobile.camera.forget.action")}
        </Button.Label>
      </Button>
    </Screen>
  );
}
