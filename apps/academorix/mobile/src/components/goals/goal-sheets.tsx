import { isUploadsUnavailable, type GoalView } from "@academorix/api";
import {
  useCheckInGoal,
  useCheerGoal,
  useDecideGoal,
  useDropGoal,
  useExtendGoal,
  useFileUpload,
} from "@academorix/api/react";
import {
  GOAL_CHEER_MAX,
  GOAL_CHECK_IN_MAX_PHOTOS,
  validateCheer,
  validateCheckIn,
  type Id,
} from "@academorix/domain";
import * as Haptics from "@/src/functions/haptics.function";
import { Image } from "expo-image";
import { router } from "expo-router";
import { Button, Label } from "heroui-native";
import { NumberField } from "heroui-native-pro";
import { Camera, ImagePlus, Trash2 } from "lucide-react-native";
import { useRef, useState, type ReactNode } from "react";
import { Linking, ScrollView, Text, View } from "react-native";

import { PermissionPrimerModal, primerStatus } from "@/src/components/onboarding/permission-primer";
import { useToast } from "@/src/functions/toast.function";
import { ButtonSpinner } from "@/src/components/ui/button-spinner";
import { Icon } from "@/src/components/ui/icon";
import { useIsOnline } from "@/src/functions/connectivity.function";
import { useI18n } from "@/src/components/i18n/i18n";
import { discardLocal, pickImage, type ImageSource } from "@/src/functions/media.function";
import { uploadSourceFromUri } from "@/src/functions/upload-source.function";
import { validationMessage } from "@/src/functions/validation-messages.function";
import { FormField } from "@/src/components/ui/form-field";

import type { GoalAction } from "./goal-actions";
import { GoalDateField } from "./goal-date-field";
import { TeamGoalSheetHead } from "./team-goal-sheet-head";
import { todayIso } from "./labels";
import { dueBounds } from "./due-bounds-model";
import { useNow } from "@/src/components/coach/use-now";

/*
 * The goal actions — check in, cheer, decline / drop with a reason, extend — as the body of the
 * native formSheet route `/goals/action`. They used to be HeroUI `BottomSheet`s, but the goal
 * screen is pushed on the native stack and a portal renders beneath pushed screens (row 15.33,
 * same fix as `pay/[invoiceId]`). Each validates with the domain rule first, then lets the
 * server decide; a server refusal stays inline (a toast would sit under the sheet).
 */

/** Opens one goal action as a formSheet over the (pushed) goal screen. */
export const openGoalAction = (goalId: string, action: GoalAction) =>
  router.push({ pathname: "/goals/action", params: { goalId, action } });

/** Closes the sheet once the action is saved. */
type DoneProps = { onDone: () => void };

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));

function Frame({
  title,
  description,
  programme,
  children,
}: {
  title: string;
  description?: string;
  /** The goal's sport: the tone pool behind the head. */
  programme?: string | undefined;
  children: ReactNode;
}) {
  return (
    <ScrollView
      keyboardShouldPersistTaps="handled"
      contentContainerClassName="gap-4 p-6 pb-8"
      className="bg-background"
    >
      <TeamGoalSheetHead title={title} subtitle={description} programme={programme} />
      {children}
    </ScrollView>
  );
}

function Problem({ text }: { text: string | null }) {
  if (!text) return null;
  return (
    <Text accessibilityLiveRegion="polite" className="font-body text-sm text-danger">
      {text}
    </Text>
  );
}

function Submit({
  label,
  pending,
  disabled,
  onPress,
  variant = "primary",
}: {
  label: string;
  pending: boolean;
  disabled?: boolean;
  onPress: () => void;
  variant?: "primary" | "danger";
}) {
  const { t } = useI18n();
  const online = useIsOnline();
  // Check in, cheer, decline, extend and drop all send straight to the server (nothing is queued).
  return (
    <View className="gap-2">
      <Button
        testID="goals.sheet.submit"
        size="lg"
        variant={variant}
        isDisabled={disabled || pending || !online}
        onPress={onPress}
        accessibilityLabel={label}
      >
        {pending ? <ButtonSpinner /> : null}
        <Button.Label className="font-body-semibold">{label}</Button.Label>
      </Button>
      {!online ? (
        <Text
          testID="goals.sheet.offline"
          accessibilityLiveRegion="polite"
          className="px-1 text-center font-body text-xs text-muted"
        >
          {t("mobile.offline.needsConnection")}
        </Text>
      ) : null}
    </View>
  );
}

const success = () => void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);

/**
 * Up to three photos for a check-in (row 2.33): taken or chosen, kept on the phone until the
 * check-in is saved, then uploaded through the files service. Shown only where the server says
 * a photo may be added (`can.attachPhoto` — the minors photo-consent rule).
 */
function CheckInPhotoPicker({
  photos,
  onChange,
  disabled,
}: {
  photos: readonly string[];
  onChange: (next: string[]) => void;
  disabled: boolean;
}) {
  const { t } = useI18n();
  const { toast } = useToast();
  const [busy, setBusy] = useState(false);
  const [primer, setPrimer] = useState(false);
  const label = t("mobile.goals.checkIn.photos");
  const full = photos.length >= GOAL_CHECK_IN_MAX_PHOTOS;

  const pick = async (source: ImageSource) => {
    setBusy(true);
    const r = await pickImage(source, { purpose: "goal-photo" });
    setBusy(false);
    if (r.ok) {
      onChange([...photos, r.uri]);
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
    void primerStatus("camera").then((s) =>
      s === "undetermined" || s === "denied" ? setPrimer(true) : pick("camera"),
    );

  return (
    <View className="gap-2">
      <PermissionPrimerModal
        kind="camera"
        visible={primer}
        onClose={() => setPrimer(false)}
        onGranted={() => void pick("camera")}
      />
      <Text className="font-body-semibold text-sm text-foreground">{label}</Text>
      {photos.length ? (
        <View className="flex-row flex-wrap gap-3">
          {photos.map((uri, n) => (
            <View key={uri} className="items-center gap-1">
              <Image
                source={{ uri }}
                style={{ width: 72, height: 72, borderRadius: 6 }}
                contentFit="cover"
                accessibilityLabel={t("mobile.goals.checkIn.photoA11y", {
                  n: n + 1,
                  total: photos.length,
                })}
              />
              <Button
                testID="goals.photo.remove"
                variant="ghost"
                size="sm"
                className="min-h-11 min-w-11"
                isIconOnly
                isDisabled={disabled}
                onPress={() => {
                  discardLocal(uri);
                  onChange(photos.filter((p) => p !== uri));
                }}
                accessibilityLabel={t("mobile.goals.checkIn.photoRemoveA11y", { n: n + 1 })}
              >
                <Icon as={Trash2} size={18} color="danger" />
              </Button>
            </View>
          ))}
        </View>
      ) : null}
      <View className="flex-row gap-2">
        <Button
          testID="goals.photo.take"
          className="min-h-11 flex-1"
          variant="secondary"
          size="sm"
          isDisabled={busy || disabled || full}
          onPress={takePhoto}
          accessibilityLabel={t("mobile.photoField.takeA11y", { label: label.toLowerCase() })}
        >
          <Icon as={Camera} size={16} />
          <Button.Label className="font-body-semibold">{t("mobile.photoField.take")}</Button.Label>
        </Button>
        <Button
          testID="goals.photo.choose"
          className="min-h-11 flex-1"
          variant="secondary"
          size="sm"
          isDisabled={busy || disabled || full}
          onPress={() => void pick("library")}
          accessibilityLabel={t("mobile.photoField.chooseA11y", { label: label.toLowerCase() })}
        >
          <Icon as={ImagePlus} size={16} />
          <Button.Label className="font-body-semibold">
            {t("mobile.photoField.choose")}
          </Button.Label>
        </Button>
      </View>
      <Text className="font-body text-xs text-muted">
        {t("mobile.goals.checkIn.photosHint", { count: GOAL_CHECK_IN_MAX_PHOTOS })}
      </Text>
    </View>
  );
}

/**
 * Check in on a goal: a value (performance goals, when numbers are shown), a note, the day and,
 * where the server allows it, up to three photos. A check-in commitment counts the check-in
 * itself, so it asks for no value.
 */
export function CheckInForm({
  goal,
  onDone,
}: DoneProps & {
  goal: Pick<
    GoalView,
    "id" | "type" | "title" | "sport" | "numbersHidden" | "startedOn" | "target" | "can"
  >;
}) {
  const { t } = useI18n();
  const { toast } = useToast();
  const m = useCheckInGoal();
  const upload = useFileUpload({ purpose: "goal_photo" });
  const today = todayIso();
  const [value, setValue] = useState("");
  const [note, setNote] = useState("");
  const [date, setDate] = useState(today);
  const [photos, setPhotos] = useState<string[]>([]);
  const [uploading, setUploading] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  // Local photo → its uploaded file, so a retry after a refusal never uploads twice.
  const uploaded = useRef(new Map<string, Id<"file">>());
  const askValue = goal.type === "performance" && !goal.numbersHidden;
  const canPhoto = goal.can.attachPhoto;

  const submit = async () => {
    const parsed = askValue && value.trim() ? Number(value.replace(",", ".")) : null;
    if (parsed !== null && Number.isNaN(parsed))
      return setProblem(t("mobile.goals.checkIn.badValue"));
    const input = { value: parsed, note: note.trim() || null, date };
    const picked = canPhoto ? photos : [];
    if (input.value === null && !input.note && picked.length === 0)
      return setProblem(t("mobile.goals.checkIn.empty"));
    const invalid = validateCheckIn(
      { ...input, photoCount: picked.length },
      { startedOn: goal.startedOn > today ? today : goal.startedOn, today },
    );
    if (invalid) return setProblem(validationMessage(t, invalid));
    setProblem(null);
    const photoFileIds: Id<"file">[] = [];
    if (picked.length) {
      setUploading(true);
      try {
        for (const uri of picked) {
          let id = uploaded.current.get(uri);
          if (!id) {
            id = (await upload.upload(await uploadSourceFromUri(uri, "goal-photo"))).id;
            uploaded.current.set(uri, id);
          }
          photoFileIds.push(id);
        }
      } catch (e) {
        setUploading(false);
        // No scanner here (ACA-2192): the photos are optional, so say so plainly; the member can
        // remove them and save the check-in without.
        if (isUploadsUnavailable(e)) return setProblem(t("error.code.files_scanning_unavailable"));
        return setProblem(errorText(e));
      }
      setUploading(false);
    }
    m.mutate(
      { goalId: goal.id, ...input, ...(photoFileIds.length ? { photoFileIds } : {}) },
      {
        onSuccess: () => {
          for (const uri of picked) discardLocal(uri);
          success();
          onDone();
          toast.show({ variant: "success", label: t("mobile.goals.checkIn.saved") });
        },
        onError: (e) => setProblem(errorText(e)),
      },
    );
  };

  return (
    <Frame title={t("mobile.goals.checkIn.title")} description={goal.title} programme={goal.sport}>
      {askValue ? (
        <NumberField
          value={value.trim() === "" ? Number.NaN : Number(value.replace(",", "."))}
          onChange={(n) => setValue(Number.isNaN(n) ? "" : String(n))}
          formatOptions={{ maximumFractionDigits: 3 }}
        >
          <Label className="font-body-semibold">
            {goal.target.unit
              ? t("mobile.goals.checkIn.valueUnit", { unit: goal.target.unit })
              : t("mobile.goals.checkIn.value")}
          </Label>
          <NumberField.Group>
            <NumberField.DecrementButton accessibilityLabel={t("mobile.goals.form.less")} />
            <NumberField.Input
              placeholder={t("mobile.goals.checkIn.valuePlaceholder")}
              className="font-body"
            />
            <NumberField.IncrementButton accessibilityLabel={t("mobile.goals.form.more")} />
          </NumberField.Group>
        </NumberField>
      ) : null}
      <FormField
        label={t("mobile.goals.checkIn.note")}
        labelClassName="font-body-semibold"
        multiline
        rows={3}
        value={note}
        onChangeText={setNote}
        placeholder={t("mobile.goals.checkIn.notePlaceholder")}
        inputClassName="font-body"
        inputProps={{ maxLength: 500 }}
      />
      <GoalDateField
        label={t("mobile.goals.checkIn.date")}
        value={date}
        onChange={setDate}
        minimumDate={goal.startedOn < today ? goal.startedOn : today}
        maximumDate={today}
      />
      {canPhoto ? (
        <CheckInPhotoPicker
          photos={photos}
          onChange={setPhotos}
          disabled={uploading || m.isPending}
        />
      ) : null}
      <Problem text={problem} />
      <Submit
        label={t("mobile.goals.checkIn.save")}
        pending={uploading || m.isPending}
        onPress={() => void submit()}
      />
    </Frame>
  );
}

/** Guardians only: one short encouragement (≤ 140 characters). No replies, no thread. */
export function CheerForm({
  goal,
  onDone,
}: DoneProps & { goal: Pick<GoalView, "id" | "title" | "sport" | "athleteName"> }) {
  const { t } = useI18n();
  const { toast } = useToast();
  const m = useCheerGoal();
  const [message, setMessage] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const first = goal.athleteName.split(" ")[0] ?? goal.athleteName;

  const submit = () => {
    const invalid = validateCheer(message);
    if (invalid) return setProblem(validationMessage(t, invalid));
    m.mutate(
      { goalId: goal.id, message: message.trim() },
      {
        onSuccess: () => {
          success();
          onDone();
          toast.show({ variant: "success", label: t("mobile.goals.cheer.sent", { name: first }) });
        },
        onError: (e) => setProblem(errorText(e)),
      },
    );
  };

  return (
    <Frame
      title={t("mobile.goals.cheer.title", { name: first })}
      description={t("mobile.goals.cheer.hint", { name: first })}
      programme={goal.sport}
    >
      <FormField
        label={goal.title}
        labelClassName="font-body-semibold"
        multiline
        rows={2}
        value={message}
        onChangeText={setMessage}
        placeholder={t("mobile.goals.cheer.placeholder")}
        inputClassName="font-body"
        inputProps={{ maxLength: GOAL_CHEER_MAX, autoFocus: true }}
      />
      <Text className="self-end font-body text-xs text-muted">
        {t("mobile.goals.cheer.counter", { used: message.length, max: GOAL_CHEER_MAX })}
      </Text>
      <Problem text={problem} />
      <Submit
        label={t("mobile.goals.cheer.send")}
        pending={m.isPending}
        disabled={!message.trim()}
        onPress={submit}
      />
    </Frame>
  );
}

/** Decline a proposal, or drop a goal — both need a reason the athlete and family will see. */
export function ReasonForm({
  goal,
  action,
  onDone,
}: DoneProps & { goal: Pick<GoalView, "id" | "title" | "sport">; action: "decline" | "drop" }) {
  const { t } = useI18n();
  const { toast } = useToast();
  const decide = useDecideGoal();
  const drop = useDropGoal();
  const pending = decide.isPending || drop.isPending;
  const [reason, setReason] = useState("");
  const [problem, setProblem] = useState<string | null>(null);

  const done = (label: string) => ({
    onSuccess: () => {
      success();
      onDone();
      toast.show({ variant: "success", label });
    },
    onError: (e: unknown) => setProblem(errorText(e)),
  });
  const submit = () => {
    const r = reason.trim();
    if (!r) return setProblem(t("mobile.goals.reason.required"));
    if (action === "decline")
      decide.mutate(
        { goalId: goal.id, decision: "decline", reason: r },
        done(t("mobile.goals.decline.done")),
      );
    else drop.mutate({ goalId: goal.id, reason: r }, done(t("mobile.goals.drop.done")));
  };

  return (
    <Frame
      title={t(action === "decline" ? "mobile.goals.decline.title" : "mobile.goals.drop.title")}
      description={goal.title}
      programme={goal.sport}
    >
      <FormField
        label={t("mobile.goals.reason.label")}
        labelClassName="font-body-semibold"
        required
        multiline
        rows={3}
        value={reason}
        onChangeText={setReason}
        placeholder={t("mobile.goals.reason.placeholder")}
        inputClassName="font-body"
        inputProps={{ maxLength: 300, autoFocus: true }}
      />
      <Problem text={problem} />
      <Submit
        variant="danger"
        label={t(
          action === "decline" ? "mobile.goals.decline.confirm" : "mobile.goals.drop.confirm",
        )}
        pending={pending}
        disabled={!reason.trim()}
        onPress={submit}
      />
    </Frame>
  );
}

/** Move the due date (an active or missed goal). */
export function ExtendForm({
  goal,
  onDone,
}: DoneProps & { goal: Pick<GoalView, "id" | "title" | "sport" | "dueDate"> }) {
  const { t } = useI18n();
  const { toast } = useToast();
  const m = useExtendGoal();
  const { today, tomorrow } = dueBounds(useNow(60_000));
  const start = goal.dueDate > today ? goal.dueDate : tomorrow;
  const [date, setDate] = useState(start);
  const [reason, setReason] = useState("");
  const [problem, setProblem] = useState<string | null>(null);

  const submit = () =>
    m.mutate(
      { goalId: goal.id, dueDate: date, reason: reason.trim() || null },
      {
        onSuccess: () => {
          success();
          onDone();
          toast.show({ variant: "success", label: t("mobile.goals.extend.done") });
        },
        onError: (e) => setProblem(errorText(e)),
      },
    );

  return (
    <Frame title={t("mobile.goals.extend.title")} description={goal.title} programme={goal.sport}>
      <GoalDateField
        label={t("mobile.goals.form.dueDate")}
        value={date}
        onChange={setDate}
        minimumDate={tomorrow}
      />
      <FormField
        label={t("mobile.goals.extend.reason")}
        labelClassName="font-body-semibold"
        multiline
        rows={2}
        value={reason}
        onChangeText={setReason}
        inputClassName="font-body"
        inputProps={{ maxLength: 300 }}
      />
      <Problem text={problem} />
      <Submit
        label={t("mobile.goals.extend.confirm")}
        pending={m.isPending}
        disabled={date <= today}
        onPress={submit}
      />
    </Frame>
  );
}
