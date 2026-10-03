import { isApiError } from "@academorix/api";
import { useFamily, useRegistrationOptions, useSubmitRegistration } from "@academorix/api/react";
import { toIsoDate } from "@academorix/domain";
import { serverErrorToFieldErrors } from "@academorix/forms";
import {
  NativeFormField,
  useWatch,
  useZodForm,
  type NativeFieldSlots,
} from "@academorix/forms/native";
import {
  REGISTRATION_REQUEST_EMPTY,
  registrationRequestForm,
  type RegistrationRequestContext,
  type RegistrationRequestValues,
} from "@academorix/forms/schemas";
import * as Haptics from "expo-haptics";
import { router } from "expo-router";
import { Button, useToast } from "heroui-native";
import { useMemo, useState } from "react";
import { KeyboardAvoidingView, Platform, ScrollView, Text, View } from "react-native";

import { FilterChip } from "@/components/coach/filter-chip";
import { ButtonSpinner } from "@/components/ui/button-spinner";
import { ListSkeleton } from "@/components/ui/screen";
import { Title } from "@/components/ui/typography";
import { verticalScrollProps } from "@/lib/scroll";

const SLOTS: NativeFieldSlots = {
  Chip: FilterChip,
  onSelectionFeedback: () => void Haptics.selectionAsync(),
};

/** Server field paths → this form's names (see `registrationRequestForm`). */
const SERVER_PATHS: Record<string, keyof RegistrationRequestValues> = {
  "child.firstName": "firstName",
  "child.lastName": "lastName",
  "child.dateOfBirth": "dateOfBirth",
  "child.gender": "gender",
  sportKey: "sportKey",
  preferredTeamId: "teamId",
};

/**
 * Request a place (a native formSheet). The signed-in guardian asks for a child they already
 * have at the academy or a new one; fields and rules come from `registrationRequestForm`
 * (@academorix/forms → the domain's `validateRegistrationRequest`, which the API runs too).
 */
export default function RequestPlace() {
  const options = useRegistrationOptions();
  const family = useFamily();
  const submit = useSubmitRegistration();
  const { toast } = useToast();
  const [serverError, setServerError] = useState<string | null>(null);
  const definition = useMemo(() => registrationRequestForm(toIsoDate(new Date())), []);
  const form = useZodForm(definition, CTX_PLACEHOLDER, {
    mode: "onSubmit",
    defaultValues: REGISTRATION_REQUEST_EMPTY,
  });
  const values = useWatch({ control: form.control }) as RegistrationRequestValues;
  const sportKey = values.sportKey ?? "";

  const ctx = useMemo<RegistrationRequestContext>(() => {
    const programmes = options.data?.programmes ?? [];
    const chosen = programmes.find((p) => p.sportKey === sportKey);
    return {
      children: (family.data?.children ?? []).map((c) => ({
        id: c.athlete.id,
        name: `${c.athlete.firstName} ${c.athlete.lastName}`,
      })),
      programmes: programmes.map((p) => ({ sportKey: p.sportKey, label: p.label })),
      teams: (chosen?.teams ?? []).map((t) => ({
        id: t.id,
        label: `${t.name} · ${t.ageGroup}${t.full ? " (waitlist)" : ""}`,
      })),
    };
  }, [options.data, family.data, sportKey]);
  const fields = definition.fieldsFor(ctx);

  if (options.isPending || family.isPending) return <ListSkeleton rows={4} />;

  const send = form.handleSubmit(async (draft) => {
    setServerError(null);
    try {
      const r = await submit.mutateAsync(draft);
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      toast.show({
        variant: "success",
        label: "Request sent",
        description: `${options.data?.academyName ?? "The academy"} will review ${r.child.firstName}'s request.`,
      });
      router.back();
    } catch (e) {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      if (isApiError(e, "invalid_argument") && e.details.length) {
        for (const [path, message] of Object.entries(serverErrorToFieldErrors(e)))
          if (SERVER_PATHS[path]) form.setError(SERVER_PATHS[path], { message });
      } else setServerError(isApiError(e) ? e.message : "Something went wrong. Try again.");
    }
  });

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === "ios" ? "padding" : undefined}
      className="flex-1"
    >
      <ScrollView
        {...verticalScrollProps()}
        contentContainerClassName="gap-4 px-5 pb-10 pt-6"
        keyboardShouldPersistTaps="handled"
      >
        <View className="gap-1">
          <Title>Request a place</Title>
          <Text className="font-body text-sm text-muted">
            The academy reviews every request. If the team is full your child joins its waitlist and
            you'll see their place in line.
          </Text>
        </View>
        {fields.map((f) =>
          f.hidden?.(values) ? null : (
            <NativeFormField key={f.name} control={form.control} field={f} slots={SLOTS} />
          ),
        )}
        {serverError ? (
          <Text accessibilityRole="alert" className="font-body text-sm text-danger">
            {serverError}
          </Text>
        ) : null}
        <Button size="lg" isDisabled={submit.isPending} onPress={() => void send()}>
          {submit.isPending ? <ButtonSpinner /> : null}
          <Button.Label className="font-body-semibold">
            {submit.isPending ? "Sending…" : "Send request"}
          </Button.Label>
        </Button>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

/** The resolver only reads ctx for field visibility, which depends on values alone. */
const CTX_PLACEHOLDER: RegistrationRequestContext = { children: [], programmes: [], teams: [] };
