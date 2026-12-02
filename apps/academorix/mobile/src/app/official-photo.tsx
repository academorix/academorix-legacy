import type { MyStaffPhoto } from "@academorix/api";
import {
  useFileUpload,
  useMyStaffPhoto,
  useRemoveMyStaffPhoto,
  useSubmitMyStaffPhoto,
} from "@academorix/api/react";
import { avatarRoleForAny, type Id } from "@academorix/domain";
import { Button } from "heroui-native";
import { Camera, ImagePlus, SearchX, Send } from "lucide-react-native";
import { useEffect, useRef, useState } from "react";
import { Linking, Text, View } from "react-native";

import { toastFailure } from "@/src/components/commerce/feedback";
import { PermissionPrimerModal, primerStatus } from "@/src/components/onboarding/permission-primer";
import { Callout } from "@/src/components/safety/callout";
import { MePhotoStage } from "@/src/components/staff/me-photo-stage";
import { ButtonSpinner } from "@/src/components/ui/button-spinner";
import { Empty } from "@/src/components/ui/empty";
import { Icon } from "@/src/components/ui/icon";
import { MorphConfirmButton } from "@/src/components/ui/morph-confirm-button";
import { Pill } from "@/src/components/ui/pill";
import { QueryState, Screen } from "@/src/components/ui/screen";
import { Rise } from "@/src/components/ui/rise";
import { ToneGlow } from "@/src/components/ui/tone-glow";
import { Title } from "@/src/components/ui/typography";
import { useIsOnline } from "@/src/functions/connectivity.function";
import * as Haptics from "@/src/functions/haptics.function";
import { useT } from "@/src/components/i18n/i18n";
import { memberText } from "@/src/functions/member-text.function";
import { discardLocal, pickImage, type ImageSource } from "@/src/functions/media.function";
import { useSignedIn } from "@/src/components/session/session";
import { myStaffPhotoView, staffPhotoFailure } from "@/src/functions/staff-photo.function";
import { useToast } from "@/src/functions/toast.function";
import { uploadSourceFromUri } from "@/src/functions/upload-source.function";
import { uploadsUnavailableText } from "@/src/functions/uploads-unavailable.function";

/** While a sent photo is being checked (virus scan + the 256 / 1024 px copies): re-read. */
const CHECK_POLL_MS = 4000;
/** At most this many re-reads per sheet visit (about two minutes); pull to refresh after that. */
const CHECK_POLL_MAX = 30;

/**
 * Me › "Official photo" (owner decision 2026-11-14; apps/academorix/docs/src/internal/standards/ui.md "Avatars" › "Staff
 * official photos"), a formSheet over any tab and over the arrival journey. A staff member takes
 * or chooses a square photo, sends it for approval (upload purpose `staff_official_photo`, then
 * `PUT /tenancy/staff/me/photo`), and sees it being checked, waiting, failed, rejected with the
 * reviewer's reason, or approved. A waiting photo can be withdrawn; the approved one keeps showing
 * until a new one is approved, and its owner can remove it at any time with no reviewer step (SP-8:
 * `DELETE /tenancy/staff/me/photo`, the file is deleted at once and the character shows). Links are 5-minute signed copies the hook renews; nothing is stored
 * and images stay in memory only.
 */
export default function OfficialPhotoSheet() {
  const t = useT();
  const q = useMyStaffPhoto();
  return (
    <QueryState query={q} title={t("mobile.queryState.title.officialPhoto")}>
      {(d) => <Body data={d} refetch={q.refetch} />}
    </QueryState>
  );
}

function Body({ data, refetch }: { data: MyStaffPhoto; refetch: () => Promise<unknown> }) {
  const t = useT();
  const { toast } = useToast();
  const { me } = useSignedIn();
  const online = useIsOnline();
  const upload = useFileUpload({ purpose: "staff_official_photo" });
  const submit = useSubmitMyStaffPhoto();
  const remove = useRemoveMyStaffPhoto();
  const v = myStaffPhotoView(data);

  // A photo picked on this phone (`file://` in pending-uploads) until it is sent.
  const [picked, setPicked] = useState<string | null>(null);
  // The upload of `picked`, kept so a retry after a refused send does not upload it again.
  const [uploaded, setUploaded] = useState<{ uri: string; id: Id<"file"> } | null>(null);
  const [busy, setBusy] = useState<"pick" | "send" | "withdraw" | "remove" | null>(null);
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
    const unavailable = uploadsUnavailableText(t, e, t("mobile.staffPhoto.uploadsUnavailable"));
    if (unavailable) {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
      return void toast.show({ variant: "warning", label: unavailable });
    }
    const { reload } = staffPhotoFailure(e);
    toastFailure(toast, t("mobile.labels.error.generic"), e);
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

  const removeApproved = async () => {
    setBusy("remove");
    try {
      await remove.mutateAsync({});
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      toast.show({ variant: "success", label: t("mobile.staffPhoto.removed") });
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
      <ToneGlow height={300} testID="officialPhoto.glow" />
      <Rise index={0} className="gap-2">
        <Title>{t("mobile.staffPhoto.title")}</Title>
        <Text className="font-body text-base text-muted">{t("mobile.staffPhoto.intro")}</Text>
        <View className="flex-row" accessibilityLiveRegion="polite" testID="officialPhoto.status">
          <Pill label={t(v.pill.labelKey)} tone={v.pill.tone} />
        </View>
      </Rise>

      {!online && (picked || v.canWithdraw || data.approved) ? (
        <Text testID="officialPhoto.offline" className="font-body text-sm text-muted">
          {t("mobile.offline.needsConnection")}
        </Text>
      ) : null}

      {v.blockNotice ? (
        <Callout tone="warning" title={t("staffPhoto.needed")}>
          {t("console.staffPhoto.blockNotice")}
        </Callout>
      ) : null}

      <Rise index={1}>
        <MePhotoStage
          art={art}
          name={name}
          picked={picked}
          approvedUrl={v.approvedUrl}
          waiting={v.waiting}
          waitingLine={waitingLine}
        />
      </Rise>

      {v.rejectedReason && !v.waiting && !picked ? (
        <Callout tone="danger" title={t("staffPhoto.status.rejected")}>
          {t("mobile.staffPhoto.rejected", { reason: memberText(v.rejectedReason) })}
        </Callout>
      ) : null}

      <Rise index={2} className="gap-2">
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
              className="min-h-11"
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
          {/* One accent action: taking the photo while nothing is picked, "Send" once one is. */}
          <Button
            className="min-h-11 flex-1"
            size={picked ? "md" : "lg"}
            variant={picked ? "secondary" : "primary"}
            testID="officialPhoto.take"
            accessibilityLabel={t("mobile.staffPhoto.take")}
            isDisabled={disabled}
            onPress={takePhoto}
          >
            <Icon as={Camera} size={16} color={picked ? "foreground" : "accent-foreground"} />
            <Button.Label className="font-body-semibold">
              {t("mobile.staffPhoto.take")}
            </Button.Label>
          </Button>
          <Button
            className="min-h-11 flex-1"
            size={picked ? "md" : "lg"}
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
        {data.approved && !picked ? (
          // Deletes the approved file at once; a new one needs approval again: asks first.
          <MorphConfirmButton
            testID="officialPhoto.remove"
            direction="top"
            isDisabled={disabled || !online}
            label={t("mobile.staffPhoto.remove")}
            prompt={t("mobile.staffPhoto.removePrompt")}
            confirmLabel={t("mobile.staffPhoto.remove")}
            keepLabel={t("mobile.ui.reason.keep")}
            onConfirm={() => void removeApproved()}
          />
        ) : null}
      </Rise>
    </Screen>
  );
}
