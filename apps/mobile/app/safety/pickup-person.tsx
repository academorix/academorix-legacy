import { usePickupOverview, useSavePickupPerson } from "@academorix/api/react";
import { toIsoDate, type Id } from "@academorix/domain";
import { FORM_ERROR } from "@academorix/forms";
import {
  NativeFormField,
  useWatch,
  useZodForm,
  type NativeFieldSlots,
} from "@academorix/forms/native";
import {
  pickupPersonForm,
  type PickupPersonContext,
  type PickupPersonValues,
} from "@academorix/forms/schemas";
import * as Haptics from "expo-haptics";
import { router, useLocalSearchParams } from "expo-router";
import { Button, FieldError, TextField, useToast } from "heroui-native";
import { useEffect, useState } from "react";
import { KeyboardAvoidingView, Platform, ScrollView, Text, View } from "react-native";

import { FilterChip } from "@/components/coach/filter-chip";
import { NativeDateField } from "@/components/shared/native-date-field";
import { PhotoField } from "@/components/shared/photo-field";
import { RELATIONSHIP_LABELS, WEEKDAYS, errorText } from "@/components/safety/labels";
import { ButtonSpinner } from "@/components/ui/button-spinner";
import { ListSkeleton } from "@/components/ui/screen";
import { Title } from "@/components/ui/typography";
import { verticalScrollProps } from "@/lib/scroll";

const CTX: PickupPersonContext = {
  relationshipLabel: (r) => RELATIONSHIP_LABELS[r],
  weekdays: WEEKDAYS,
};
const FIELDS = new Map(pickupPersonForm.fieldsFor(CTX).map((f) => [f.name, f]));
const field = (name: keyof PickupPersonValues) => FIELDS.get(name)!;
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
  const { athleteId, id } = useLocalSearchParams<{ athleteId: Id<"athlete">; id?: string }>();
  const q = usePickupOverview(athleteId);
  const save = useSavePickupPerson();
  const { toast } = useToast();
  const existing = id ? q.data?.people.find((p) => p.id === id) : undefined;

  const [loaded, setLoaded] = useState(!id);
  const [serverError, setServerError] = useState<string | null>(null);
  // Local file URI until storage exists; `undefined` = unchanged from what's on file.
  const [photo, setPhoto] = useState<string | null | undefined>(undefined);
  const form = useZodForm(pickupPersonForm, CTX, {
    mode: "onSubmit",
    defaultValues: {
      name: "",
      relationship: "grandparent",
      phone: "",
      validFrom: toIsoDate(new Date()),
      validUntil: "",
      anyDay: true,
      days: [],
    },
  });
  const values = useWatch({ control: form.control }) as PickupPersonValues;

  useEffect(() => {
    if (!existing || loaded) return;
    form.reset({
      name: existing.name,
      relationship: existing.relationship,
      phone: existing.phone ?? "",
      validFrom: existing.validFrom,
      validUntil: existing.validUntil ?? "",
      anyDay: existing.days === null,
      days: existing.days
        ? existing.days.map((d) => String(d) as PickupPersonValues["days"][number])
        : [],
    });
    setLoaded(true);
  }, [existing, loaded, form]);

  if (!q.data || !loaded) return <ListSkeleton rows={4} />;

  // Live after the first save attempt, exactly as before the port.
  const problem = pickupPersonForm.validate(values, CTX)[FORM_ERROR] ?? null;
  const shown = form.formState.isSubmitted ? (problem ?? serverError) : null;
  const first = q.data.athleteName.split(" ")[0];

  const submit = form.handleSubmit(
    async (draft) => {
      try {
        await save.mutateAsync({
          athleteId,
          ...(id ? { id } : {}),
          ...draft,
          photoRef: photo === undefined ? (existing?.photoRef ?? null) : photo,
        });
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        toast.show({
          variant: "success",
          label: id ? "Changes saved" : `${draft.name} can now collect ${first}`,
        });
        router.back();
      } catch (e) {
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
        setServerError(errorText(e));
      }
    },
    () => void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error),
  );

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === "ios" ? "padding" : undefined}
      className="flex-1"
    >
      <ScrollView
        {...verticalScrollProps()}
        contentContainerClassName="gap-5 px-5 pb-10 pt-6"
        keyboardShouldPersistTaps="handled"
      >
        <View className="gap-1">
          <Title>{id ? "Edit person" : "Add a person"}</Title>
          <Text className="font-body text-sm text-muted">Who may collect {first}</Text>
        </View>

        <NativeFormField control={form.control} field={field("name")} showError={false} />
        <NativeFormField
          control={form.control}
          field={field("relationship")}
          slots={SLOTS}
          showError={false}
        />
        <NativeFormField control={form.control} field={field("phone")} showError={false} />

        <View className="flex-row gap-3">
          <NativeFormField
            className="flex-1"
            control={form.control}
            field={field("validFrom")}
            slots={SLOTS}
            showError={false}
          />
          <NativeFormField
            className="flex-1"
            control={form.control}
            field={field("validUntil")}
            slots={SLOTS}
            showError={false}
          />
        </View>

        <View className="gap-3">
          <NativeFormField
            control={form.control}
            field={field("anyDay")}
            slots={SLOTS}
            showError={false}
          />
          {!values.anyDay ? (
            <NativeFormField
              control={form.control}
              field={field("days")}
              slots={SLOTS}
              showError={false}
            />
          ) : null}
        </View>

        <PhotoField
          purpose="pickup-photo"
          label="Photo"
          value={photo === undefined ? (existing?.photoRef ?? null) : photo}
          onChange={setPhoto}
          hint="A clear face photo helps the coach recognise them at the gate."
        />

        {shown ? (
          <TextField isInvalid>
            <FieldError>{shown}</FieldError>
          </TextField>
        ) : null}

        <Button
          size="lg"
          isDisabled={save.isPending}
          onPress={() => {
            setServerError(null);
            void submit();
          }}
          accessibilityLabel={id ? "Save changes" : "Add person"}
        >
          {save.isPending ? <ButtonSpinner /> : null}
          <Button.Label className="font-body-semibold">
            {save.isPending ? "Saving…" : id ? "Save changes" : "Add person"}
          </Button.Label>
        </Button>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
