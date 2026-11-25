import type { MyStaffPhoto } from "@academorix/api";
import { isApiError } from "@academorix/api";
import { useFileUpload, useMyStaffPhoto, useSubmitMyStaffPhoto } from "@academorix/api/react";
import { avatarRoleForAny, type Id } from "@academorix/domain";
import { Button, Spinner } from "heroui-native";
import { Camera, ImagePlus, SearchX, Send } from "lucide-react-native";
import { useEffect, useRef, useState } from "react";
import { Linking, Text, View } from "react-native";

import { PermissionPrimerModal, primerStatus } from "@/components/onboarding/permission-primer";
import { Callout } from "@/components/safety/callout";
import { Avatar } from "@/components/ui/avatar";
import { ButtonSpinner } from "@/components/ui/button-spinner";
import { Empty } from "@/components/ui/empty";
import { Icon } from "@/components/ui/icon";
import { MorphConfirmButton } from "@/components/ui/morph-confirm-button";
import { OfflineBanner } from "@/components/ui/offline-banner";
import { Pill } from "@/components/ui/pill";
import { QueryState, Screen } from "@/components/ui/screen";
import { Title } from "@/components/ui/typography";
import { useIsOnline } from "@/lib/connectivity";
import * as Haptics from "@/lib/haptics";
import { useT } from "@/lib/i18n";
import { discardLocal, pickImage, type ImageSource } from "@/lib/media";
import { useSignedIn } from "@/lib/session";
import { myStaffPhotoView, staffPhotoFailure } from "@/lib/staff-photo";
import { useToast } from "@/lib/toast";
import { uploadSourceFromUri } from "@/lib/upload-source";
import { uploadsUnavailableText } from "@/lib/uploads-unavailable";

/** While a sent photo is being checked (virus scan + the 256 / 1024 px copies): re-read. */
const CHECK_POLL_MS = 4000;
/** At most this many re-reads per sheet visit (about two minutes); pull to refresh after that. */
const CHECK_POLL_MAX = 30;

/**
 * Me › "Official photo" (owner decision 2026-11-14; docs/standards/ui.md "Avatars" › "Staff
 * official photos"), a formSheet over any tab and over the arrival journey. A staff member takes
 * or chooses a square photo, sends it for approval (upload purpose `staff_official_photo`, then
 * `PUT /tenancy/staff/me/photo`), and sees it being checked, waiting, failed, rejected with the
 * reviewer's reason, or approved. A waiting photo can be withdrawn; the approved one keeps showing
 * until a new one is approved. Links are 5-minute signed copies the hook renews; nothing is stored
 * and images stay in memory only.
 */
export default function OfficialPhotoSheet() {
  const q = useMyStaffPhoto();
  return <QueryState query={q}>{(d) => <Body data={d} refetch={q.refetch} />}</QueryState>;
}

function Body({ data, refetch }: { data: MyStaffPhoto; refetch: () => Promise<unknown> }) {
  const t = useT();
  const { toast } = useToast();
  const { me } = useSignedIn();
  const online = useIsOnline();
  const upload = useFileUpload({ purpose: "staff_official_photo" });
  const submit = useSubmitMyStaffPhoto();
  const v = myStaffPhotoView(data);

  // A photo picked on this phone (`file://` in pending-uploads) until it is sent.
  const [picked, setPicked] = useState<string | null>(null);
  // The upload of `picked`, kept so a retry after a refused send does not upload it again.
  const [uploaded, setUploaded] = useState<{ uri: string; id: Id<"file"> } | null>(null);
  const [busy, setBusy] = useState<"pick" | "send" | "withdraw" | null>(null);
  const [primer, setPrimer] = useState(false);

  // The picked copy never outlives the sheet.
  const pickedRef = useRef<string | null>(null);
  useEffect(() => {
    pickedRef.current = picked;
  }, [picked]);
  useEffect(() => () => discardLocal(pickedRef.current), []);

  // Being checked: re-read every few seconds (bounded) until the check finishes.
  const polls = useRef(0);
  useEffect(() => {
    if (!v.pollWhileChecking) return;
    const id = setInterval(() => {
      if (polls.current >= CHECK_POLL_MAX) return clearInterval(id);
      polls.current += 1;
      void refetch();
    }, CHECK_POLL_MS);
    return () => clearInterval(id);
  }, [v.pollWhileChecking, refetch]);

  const name = `${me.user.firstName} ${me.user.lastName}`.trim();
  const art = {
    role: avatarRoleForAny(me.grants.map((g) => g.role)),
    firstName: me.user.firstName,
    lastName: me.user.lastName,
    seed: me.user.id,
    avatar: me.user.avatar,
    size: "xl" as const,
  };

  if (!v.eligible)
    return (
      <Empty
        testID="officialPhoto.notStaff"
        icon={SearchX}
        title={t("mobile.queryState.notFound.title")}
        description={t("mobile.queryState.notFound.description")}
      />
    );

  const fail = (e: unknown) => {
    // No scanner here (ACA-2192): the photo can't be sent yet; say so plainly.
    const unavailable = uploadsUnavailableText(t, e);
    if (unavailable) {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
      return void toast.show({ variant: "warning", label: unavailable });
    }
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
    const { reload } = staffPhotoFailure(e);
    toast.show({
      variant: "danger",
      label: t("mobile.labels.error.generic"),
      description: isApiError(e, "aborted")
        ? t("mobile.labels.error.aborted")
        : e instanceof Error
          ? e.message
          : undefined,
    });
    // Something changed meanwhile (another device, a reviewer): show what is true now.
    if (reload) void refetch();
  };

  const pick = async (source: ImageSource) => {
    setBusy("pick");
    const r = await pickImage(source, { purpose: "staff-photo" });
    setBusy(null);
    if (r.ok) {
      discardLocal(picked);
      setPicked(r.uri);
      void Haptics.selectionAsync();
      return;
    }
    if (r.reason === "denied")
      toast.show({
        label:
          source === "camera" ? t("mobile.photoField.cameraOff") : t("mobile.photoField.photosOff"),
        description: t("mobile.photoField.turnOn"),
        actionLabel: t("mobile.header.settings"),
        onActionPress: () => void Linking.openSettings(),
      });
    else if (r.reason === "unavailable") {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      toast.show({
        variant: "danger",
        label:
          source === "camera"
            ? t("mobile.photoField.noCamera")
            : t("mobile.photoField.photosFailed"),
      });
    }
  };

  // First use of the camera: the primer before the OS prompt (spec 057 V.34).
  const takePhoto = () =>
    void primerStatus("camera").then((p) =>
      p === "undetermined" || p === "denied" ? setPrimer(true) : pick("camera"),
    );

  const send = async () => {
    if (!picked) return;
    setBusy("send");
    try {
      const fileId =
        uploaded?.uri === picked
          ? uploaded.id
          : (await upload.upload(await uploadSourceFromUri(picked, "staff-photo"))).id;
      setUploaded({ uri: picked, id: fileId });
      await submit.mutateAsync({ fileId });
      discardLocal(picked);
      setPicked(null);
      setUploaded(null);
      polls.current = 0;
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      toast.show({ variant: "success", label: t("mobile.staffPhoto.waiting") });
    } catch (e) {
      fail(e);
    } finally {
      setBusy(null);
    }
  };

  const withdraw = async () => {
    setBusy("withdraw");
    try {
      await submit.mutateAsync({ fileId: null });
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    } catch (e) {
      fail(e);
    } finally {
      setBusy(null);
    }
  };

  const discardPick = () => {
    discardLocal(picked);
    setPicked(null);
    setUploaded(null);
    void Haptics.selectionAsync();
  };

  const waitingLine =
    v.waiting?.state === "checking"
      ? t("console.staffPhoto.checking")
      : v.waiting?.state === "failed"
        ? t("console.staffPhoto.failed")
        : t("mobile.staffPhoto.waiting");
  const disabled = busy !== null;

  return (
    <Screen onRefresh={refetch} testID="officialPhoto.sheet" contentClassName="pt-6">
      <PermissionPrimerModal
        kind="camera"
        visible={primer}
        onClose={() => setPrimer(false)}
        onGranted={() => void pick("camera")}
      />
      <View className="gap-2">
        <Title>{t("mobile.staffPhoto.title")}</Title>
        <Text className="font-body text-base text-muted">{t("mobile.staffPhoto.intro")}</Text>
        <View className="flex-row" accessibilityLiveRegion="polite" testID="officialPhoto.status">
          <Pill label={t(v.pill.labelKey)} tone={v.pill.tone} />
        </View>
      </View>

      <OfflineBanner />

      {v.blockNotice ? (
        <Callout tone="warning" title={t("staffPhoto.needed")}>
          {t("console.staffPhoto.blockNotice")}
        </Callout>
      ) : null}

      {picked ? (
        <View className="items-center gap-2">
          <View
            accessible
            accessibilityRole="image"
            accessibilityLabel={t("mobile.photoField.addedA11y", {
              label: t("mobile.staffPhoto.title"),
            })}
            testID="officialPhoto.picked"
          >
            <Avatar {...art} photoUrl={picked} />
          </View>
        </View>
      ) : (
        <View className="flex-row flex-wrap justify-center gap-8">
          {v.approvedUrl ? (
            <View
              accessible
              accessibilityRole="image"
              accessibilityLabel={`${t("staffPhoto.verifiedA11y", { name })}, ${t("mobile.staffPhoto.approved")}`}
              testID="officialPhoto.approved"
              className="items-center gap-2"
            >
              <Avatar {...art} photoUrl={v.approvedUrl} verified photoCachePolicy="memory" />
              <Text className="font-body-semibold text-sm text-foreground">
                {t("mobile.staffPhoto.approved")}
              </Text>
            </View>
          ) : null}
          {v.waiting ? (
            <View
              accessible
              accessibilityRole="image"
              accessibilityLabel={`${name}, ${waitingLine}`}
              testID={`officialPhoto.waiting.${v.waiting.state}`}
              className="max-w-40 items-center gap-2"
            >
              <Avatar {...art} photoUrl={v.waiting.url} photoCachePolicy="memory" />
              <View className="flex-row items-center gap-1.5">
                {v.waiting.state === "checking" ? <Spinner size="sm" /> : null}
                <Text
                  className={`text-center font-body text-sm ${v.waiting.state === "failed" ? "text-danger" : "text-muted"}`}
                >
                  {waitingLine}
                </Text>
              </View>
            </View>
          ) : null}
          {!v.approvedUrl && !v.waiting ? (
            <View className="items-center gap-2" testID="officialPhoto.none">
              <Avatar {...art} />
            </View>
          ) : null}
        </View>
      )}

      {v.rejectedReason && !v.waiting && !picked ? (
        <Callout tone="danger" title={t("staffPhoto.status.rejected")}>
          {t("mobile.staffPhoto.rejected", { reason: v.rejectedReason })}
        </Callout>
      ) : null}

      <View className="gap-2">
        {picked ? (
          <>
            <Button
              size="lg"
              testID="officialPhoto.send"
              accessibilityLabel={t("mobile.staffPhoto.send")}
              isDisabled={disabled || !online}
              onPress={() => void send()}
            >
              {busy === "send" ? (
                <ButtonSpinner />
              ) : (
                <Icon as={Send} size={18} mirror color="accent-foreground" />
              )}
              <Button.Label className="font-body-semibold">
                {t("mobile.staffPhoto.send")}
              </Button.Label>
            </Button>
            <Button
              variant="ghost"
              testID="officialPhoto.discard"
              accessibilityLabel={t("common.cancel")}
              isDisabled={disabled}
              onPress={discardPick}
            >
              <Button.Label className="font-body-semibold">{t("common.cancel")}</Button.Label>
            </Button>
          </>
        ) : null}
        <View className="flex-row gap-2">
          <Button
            className="flex-1"
            variant="secondary"
            testID="officialPhoto.take"
            accessibilityLabel={t("mobile.staffPhoto.take")}
            isDisabled={disabled}
            onPress={takePhoto}
          >
            <Icon as={Camera} size={16} />
            <Button.Label className="font-body-semibold">
              {t("mobile.staffPhoto.take")}
            </Button.Label>
          </Button>
          <Button
            className="flex-1"
            variant="secondary"
            testID="officialPhoto.choose"
            accessibilityLabel={t("mobile.staffPhoto.choose")}
            isDisabled={disabled}
            onPress={() => void pick("library")}
          >
            <Icon as={ImagePlus} size={16} />
            <Button.Label className="font-body-semibold">
              {t("mobile.staffPhoto.choose")}
            </Button.Label>
          </Button>
        </View>
        {v.canWithdraw && !picked ? (
          // Asks first (ui.md "Confirming"): the panel says what withdrawing does.
          <MorphConfirmButton
            testID="officialPhoto.withdraw"
            direction="top"
            isDisabled={disabled || !online}
            label={t("mobile.staffPhoto.withdraw")}
            prompt={t("mobile.staffPhoto.withdrawPrompt")}
            confirmLabel={t("mobile.staffPhoto.withdraw")}
            keepLabel={t("mobile.ui.reason.keep")}
            onConfirm={() => void withdraw()}
          />
        ) : null}
      </View>
    </Screen>
  );
}
