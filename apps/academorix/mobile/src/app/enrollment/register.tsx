import { isApiError } from "@academorix/api";
import { useFamily, useRegistrationOptions, useSubmitRegistration } from "@academorix/api/react";
import { toIsoDate } from "@academorix/domain";
import { serverErrorToFieldErrors } from "@academorix/forms";
import { useWatch, useZodForm, type NativeFieldSlots } from "@academorix/forms/native";
import {
  REGISTRATION_REQUEST_EMPTY,
  registrationRequestForm,
  type RegistrationRequestContext,
  type RegistrationRequestValues,
} from "@academorix/forms/schemas";
import * as Haptics from "@/src/functions/haptics.function";
import { router, useLocalSearchParams } from "expo-router";
import { Button } from "heroui-native";
import { useEffect, useMemo, useRef, useState } from "react";
import { Text } from "react-native";

import { useToast } from "@/src/functions/toast.function";
import { familySafeMessage } from "@/src/components/commerce/feedback";
import { FilterChip } from "@/src/components/coach/filter-chip";
import { LocalizedFormField } from "@/src/components/shared/localized-form-field";
import {
  StoredFormFields,
  type StoredFormHandle,
} from "@/src/components/shared/stored-form-fields";
import { ButtonSpinner } from "@/src/components/ui/button-spinner";
import { FormScreen } from "@/src/components/ui/form-screen";
import { QueryPending } from "@/src/components/ui/screen";
import { Rise } from "@/src/components/ui/rise";
import { Title } from "@/src/components/ui/typography";
import { useIsOnline } from "@/src/functions/connectivity.function";
import { useI18n } from "@/src/components/i18n/i18n";
import { clearPendingReferral, readPendingReferral } from "@/src/functions/referral.function";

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
 *
 * The look (mobile revamp B9, `MobileFamilyHousehold` frame 2): the tone pool behind the top in the
 * chosen programme's tone (accent until a sport is picked), the title and what happens next, the
 * fields, then the one accent action; the blocks arrive in order once. Opened from the Family tab
 * (`?add=child`) it is titled "Add a child"; from Places it keeps "Request a place". Same form,
 * same request, same errors either way.
 */
export default function RequestPlace() {
  const { t } = useI18n();
  const { add } = useLocalSearchParams<{ add?: string }>();
  const options = useRegistrationOptions();
  const family = useFamily();
  const submit = useSubmitRegistration();
  const { toast } = useToast();
  const online = useIsOnline();
  const [serverError, setServerError] = useState<string | null>(null);
  // Row 12.37: the academy's own questions, when it assigned a form to registration.
  const questions = useRef<StoredFormHandle>(null);
  // Row 15.25: a friend's code kept from their join link rides on the first request.
  const [referralCode, setReferralCode] = useState<string | null>(null);
  useEffect(() => {
    void readPendingReferral().then(setReferralCode);
  }, []);
  const [today] = useState(() => toIsoDate(new Date()));
  const definition = useMemo(() => registrationRequestForm(today), [today]);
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
      teams: (chosen?.teams ?? []).map((team) => ({
        id: team.id,
        label: t("mobile.enrollment.register.teamLabel", {
          name: team.name,
          ageGroup: team.ageGroup,
          full: team.full ? "yes" : "no",
        }),
      })),
    };
  }, [options.data, family.data, sportKey, t]);
  const fields = definition.fieldsFor(ctx);

  if (options.isPending || family.isPending)
    return (
      <QueryPending
        query={[options, family]}
        rows={4}
        title={t("mobile.queryState.title.registration")}
      />
    );

  const academyForm = options.data?.form ?? null;
  // Built on press, so the questions ref is read in the handler and never during render.
  const send = () =>
    form.handleSubmit(async (draft) => {
      setServerError(null);
      const answers = academyForm ? await questions.current?.answers() : null;
      if (academyForm && !answers) return;
      try {
        const r = await submit.mutateAsync({
          ...draft,
          referralCode,
          form:
            academyForm && answers
              ? { key: academyForm.key, version: academyForm.version, answers }
              : null,
        });
        if (referralCode) void clearPendingReferral();
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        toast.show({
          variant: "success",
          label: t("mobile.enrollment.register.sent"),
          description: t("mobile.enrollment.register.sentDesc", {
            academy: options.data?.academyName ?? t("mobile.enrollment.register.academyFallback"),
            child: r.child.firstName,
          }),
        });
        router.back();
      } catch (e) {
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
        if (isApiError(e, "invalid_argument") && e.details.length) {
          let shown = 0;
          for (const [path, message] of Object.entries(serverErrorToFieldErrors(e)))
            if (SERVER_PATHS[path]) {
              form.setError(SERVER_PATHS[path], { message });
              shown++;
            }
          // No field this form shows: the server's message, never silence.
          if (!shown) setServerError(e.message);
        } else {
          // The academy changed its questions while this was open: load the current ones.
          if (isApiError(e, "failed_precondition")) void options.refetch();
          setServerError(
            familySafeMessage(e) ?? (isApiError(e) ? e.message : t("mobile.auth.error.generic")),
          );
        }
      }
    })();

  return (
    <FormScreen
      contentClassName="gap-4 px-5 pb-10 pt-6"
      glow={{ height: 220, programme: sportKey || undefined, testID: "register.glow" }}
    >
      <Rise index={0} className="gap-1">
        <Title>
          {add === "child"
            ? t("mobile.family.household.addChild")
            : t("mobile.enrollment.requestPlace")}
        </Title>
        <Text className="font-body text-sm text-muted">
          {t("mobile.enrollment.register.intro")}
        </Text>
      </Rise>
      <Rise index={1} className="gap-4">
        {fields.map((f) =>
          f.hidden?.(values) ? null : (
            <LocalizedFormField
              key={f.name}
              form="register"
              control={form.control}
              field={f}
              slots={SLOTS}
            />
          ),
        )}
        {academyForm ? (
          <StoredFormFields
            key={`${academyForm.key}:${academyForm.version}`}
            ref={questions}
            document={academyForm.document}
            slots={SLOTS}
          />
        ) : null}
        {referralCode ? (
          <Text className="font-body text-sm text-muted">
            {t("mobile.enrollment.register.referral", { code: referralCode })}
          </Text>
        ) : null}
        {serverError ? (
          <Text accessibilityRole="alert" className="font-body text-sm text-danger">
            {serverError}
          </Text>
        ) : null}
      </Rise>
      <Rise index={2}>
        <Button
          size="lg"
          testID="enrollment.register.send"
          accessibilityLabel={t("mobile.enrollment.register.send")}
          isDisabled={submit.isPending || !online}
          onPress={() => void send()}
        >
          {submit.isPending ? <ButtonSpinner /> : null}
          <Button.Label className="font-body-semibold">
            {submit.isPending
              ? t("mobile.enrollment.register.sending")
              : t("mobile.enrollment.register.send")}
          </Button.Label>
        </Button>
        {!online ? (
          <Text testID="enrollment.register.offline" className="pt-2 font-body text-sm text-muted">
            {t("mobile.offline.needsConnection")}
          </Text>
        ) : null}
      </Rise>
    </FormScreen>
  );
}

/** The resolver only reads ctx for field visibility, which depends on values alone. */
const CTX_PLACEHOLDER: RegistrationRequestContext = { children: [], programmes: [], teams: [] };
