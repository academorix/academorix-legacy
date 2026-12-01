import { useFileUpload, usePickupOverview, useSavePickupPerson } from "@academorix/api/react";
import { toIsoDate, type Id } from "@academorix/domain";
import { FORM_ERROR } from "@academorix/forms";
import { useWatch, useZodForm, type NativeFieldSlots } from "@academorix/forms/native";
import {
  pickupPersonForm,
  type PickupPersonContext,
  type PickupPersonValues,
} from "@academorix/forms/schemas";
import * as Haptics from "@/src/functions/haptics.function";
import { discardLocal, isLocalUri } from "@/src/functions/media.function";
import { uploadSourceFromUri } from "@/src/functions/upload-source.function";
import { optionalUpload } from "@/src/functions/uploads-unavailable.function";
import { router, useLocalSearchParams } from "expo-router";
import { Button } from "heroui-native";
import { useMemo, useState } from "react";
import { Text, View } from "react-native";

import { useToast } from "@/src/functions/toast.function";
import { FilterChip } from "@/src/components/coach/filter-chip";
import { LocalizedFormField } from "@/src/components/shared/localized-form-field";
import { NativeDateField } from "@/src/components/shared/native-date-field";
import { PhotoField } from "@/src/components/shared/photo-field";
import {
  pickupDefaultValues,
  pickupFormReady,
  pickupLookup,
  pickupPhotoRef,
  pickupRecordToKeep,
  pickupValuesFrom,
  type PickupPersonRecord,
} from "@/src/components/safety/pickup-form-model";
import { RELATIONSHIP_LABEL_KEYS, WEEKDAYS } from "@/src/components/safety/labels";
import { errorText } from "@/src/functions/error-text.function";
import { ButtonSpinner } from "@/src/components/ui/button-spinner";
import { MessageScreen } from "@/src/components/ui/message-screen";
import { FormScreen } from "@/src/components/ui/form-screen";
import { QueryPending } from "@/src/components/ui/screen";
import { Title } from "@/src/components/ui/typography";
import { useI18n } from "@/src/components/i18n/i18n";
import { validationMessage } from "@/src/functions/validation-messages.function";
import { FormError } from "@/src/components/ui/form-field";

const SLOTS: NativeFieldSlots = {
  Chip: FilterChip,
  onSelectionFeedback: () => void Haptics.selectionAsync(),
  date: NativeDateField,
};

/**
 * Add or edit a person allowed to collect a child. A native formSheet route.
 * Fields and rules come from `pickupPersonForm` (@academorix/forms): the domain's
 * `validatePickupAuthorisation`, shown as one message once the person has tried to save.
 */
export default function PickupPersonSheet() {
  const { t } = useI18n();
  const { athleteId, id } = useLocalSearchParams<{ athleteId: Id<"athlete">; id?: string }>();
  const q = usePickupOverview(athleteId);
  const existing = id ? q.data?.people.find((p) => p.id === id) : undefined;
  // The record the form is filled from: the first one seen for this person, kept for the life of
  // the sheet so a refetch never refills the form (guarded "adjust state during render").
  const [filledFrom, setFilledFrom] = useState<typeof existing | null>(null);
  const keep = pickupRecordToKeep(id, filledFrom, existing);
  if (keep) setFilledFrom(keep);
  // A kept record from another person (the sheet reused for a different id) is never used.
  const kept = filledFrom && filledFrom.id === id ? filledFrom : null;

  const lookup = pickupLookup(id, q.data?.people, kept);
  if (lookup === "missing")
    return (
      <MessageScreen
        shell="plain"
        calm
        testID="pickupPerson.notFound"
        illustration="error"
        title={t("mobile.safety.pickupPerson.notFoundTitle")}
        description={t("mobile.safety.pickupPerson.notFoundBody")}
        action={{
          label: t("mobile.queryState.retry"),
          onPress: () => void q.refetch(),
          testID: "pickupPerson.notFound.retry",
        }}
      />
    );
  if (!q.data || !pickupFormReady(id, kept))
    return <QueryPending query={q} rows={4} title={t("mobile.queryState.title.pickupPeople")} />;

  return (
    <PickupPersonForm
      key={id ?? "new"}
      athleteId={athleteId}
      id={id}
      athleteName={q.data.athleteName}
      existing={existing}
      filledFrom={kept}
    />
  );
}

/** The form itself: mounted once the record (when editing) is here, so it starts filled. */
function PickupPersonForm({
  athleteId,
  id,
  athleteName,
  existing,
  filledFrom,
}: {
  athleteId: Id<"athlete">;
  id: string | undefined;
  athleteName: string;
  existing: (PickupPersonRecord & { photoRef?: string | null }) | undefined;
  filledFrom: (PickupPersonRecord & { photoRef?: string | null }) | null;
}) {
  const { t } = useI18n();
  const ctx = useMemo<PickupPersonContext>(
    () => ({
      relationshipLabel: (r) => t(RELATIONSHIP_LABEL_KEYS[r]),
      weekdays: WEEKDAYS.map((w) => ({ day: w.day, short: t(w.shortKey) })),
    }),
    [t],
  );
  const fields = useMemo(
    () => new Map(pickupPersonForm.fieldsFor(ctx).map((f) => [f.name, f])),
    [ctx],
  );
  const field = (name: keyof PickupPersonValues) => fields.get(name)!;
  const save = useSavePickupPerson();
  const upload = useFileUpload({ purpose: "pickup_photo" });
  const [uploading, setUploading] = useState(false);
  const pending = save.isPending || uploading;
  const { toast } = useToast();

  const [serverError, setServerError] = useState<string | null>(null);
  // A picked local file URI until saved (then uploaded); `undefined` = unchanged from what's on file.
  const [photo, setPhoto] = useState<string | null | undefined>(undefined);
  // Fixed when the sheet opens: a new person is valid from that day.
  const [startValues] = useState(() =>
    filledFrom ? pickupValuesFrom(filledFrom) : pickupDefaultValues(toIsoDate(new Date())),
  );
  const form = useZodForm(pickupPersonForm, ctx, {
    mode: "onSubmit",
    defaultValues: startValues,
  });
  const values = useWatch({ control: form.control }) as PickupPersonValues;

  // Live after the first save attempt, exactly as before the port.
  const problem = pickupPersonForm.validate(values, ctx)[FORM_ERROR] ?? null;
  const shown = form.formState.isSubmitted ? (validationMessage(t, problem) ?? serverError) : null;
  const first = athleteName.split(" ")[0];

  const submit = form.handleSubmit(
    async (draft) => {
      try {
        let photoRef = pickupPhotoRef(id, existing, photo);
        if (photo !== undefined && isLocalUri(photoRef)) {
          // The face photo is uploaded privately; the server attaches it for the gate.
          setUploading(true);
          try {
            const local = photoRef;
            // No scanner here (ACA-2192): save without the new photo, keep the one on file, say why.
            const ref = await optionalUpload(
              async () => upload.upload(await uploadSourceFromUri(local, "pickup-photo")),
              () =>
                toast.show({
                  variant: "warning",
                  label: t("error.code.files_scanning_unavailable"),
                }),
            );
            photoRef = ref ? ref.id : (existing?.photoRef ?? null);
            // A retry after a failed save reuses the upload.
            discardLocal(photo);
            setPhoto(ref ? ref.id : undefined);
          } finally {
            setUploading(false);
          }
        }
        await save.mutateAsync({ athleteId, ...(id ? { id } : {}), ...draft, photoRef });
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        toast.show({
          variant: "success",
          label: id
            ? t("mobile.safety.pickupPerson.saved")
            : t("mobile.safety.pickupPerson.added", { name: draft.name, first: first ?? "" }),
        });
        router.back();
      } catch (e) {
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
        setServerError(errorText(t, e));
      }
    },
    () => void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error),
  );

  return (
    <FormScreen>
      <View className="gap-1">
        <Title>
          {id
            ? t("mobile.safety.pickupPerson.editTitle")
            : t("mobile.safety.pickupPerson.addTitle")}
        </Title>
        <Text className="font-body text-sm text-muted">
          {t("mobile.safety.pickupPerson.whoMayCollect", { first: first ?? "" })}
        </Text>
      </View>

      <LocalizedFormField
        form="pickup"
        control={form.control}
        field={field("name")}
        showError={false}
      />
      <LocalizedFormField
        form="pickup"
        control={form.control}
        field={field("relationship")}
        slots={SLOTS}
        showError={false}
      />
      <LocalizedFormField
        form="pickup"
        control={form.control}
        field={field("phone")}
        showError={false}
      />

      <View className="flex-row gap-3">
        <LocalizedFormField
          form="pickup"
          className="flex-1"
          control={form.control}
          field={field("validFrom")}
          slots={SLOTS}
          showError={false}
        />
        <LocalizedFormField
          form="pickup"
          className="flex-1"
          control={form.control}
          field={field("validUntil")}
          slots={SLOTS}
          showError={false}
        />
      </View>

      <View className="gap-3">
        <LocalizedFormField
          form="pickup"
          control={form.control}
          field={field("anyDay")}
          slots={SLOTS}
          showError={false}
        />
        {!values.anyDay ? (
          <LocalizedFormField
            form="pickup"
            control={form.control}
            field={field("days")}
            slots={SLOTS}
            showError={false}
          />
        ) : null}
      </View>

      <PhotoField
        purpose="pickup-photo"
        label={t("mobile.safety.pickupPerson.photo")}
        value={pickupPhotoRef(id, existing, photo)}
        onChange={setPhoto}
        hint={t("mobile.safety.pickupPerson.photoHint")}
      />

      {shown ? <FormError>{shown}</FormError> : null}

      <Button
        testID="pickupPerson.save"
        size="lg"
        isDisabled={pending}
        onPress={() => {
          setServerError(null);
          void submit();
        }}
        accessibilityLabel={
          id
            ? t("mobile.safety.pickupPerson.saveChanges")
            : t("mobile.safety.pickupPerson.addPerson")
        }
      >
        {pending ? <ButtonSpinner /> : null}
        <Button.Label className="font-body-semibold">
          {pending
            ? t("mobile.safety.common.saving")
            : id
              ? t("mobile.safety.pickupPerson.saveChanges")
              : t("mobile.safety.pickupPerson.addPerson")}
        </Button.Label>
      </Button>
    </FormScreen>
  );
}
