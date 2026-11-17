import { isApiError } from "@academorix/api";
import { useMedicalCard, useUpdateMedicalCard } from "@academorix/api/react";
import {
  validateMedicalCard,
  type Allergy,
  type EmergencyContact,
  type Id,
  type MedicalCondition,
} from "@academorix/domain";
import * as Haptics from "@/lib/haptics";
import { router, useLocalSearchParams } from "expo-router";
import { Button, FieldError, Input, Label, TextField } from "heroui-native";
import { Plus, Trash2 } from "lucide-react-native";
import { useEffect, useState, type ReactNode } from "react";
import { KeyboardAvoidingView, Platform, ScrollView, Text, View } from "react-native";

import { useToast } from "@/lib/toast";
import { FilterChip } from "@/components/coach/filter-chip";
import {
  ALLERGY_SEVERITIES,
  ALLERGY_SEVERITY,
  errorText,
  splitName,
} from "@/components/safety/labels";
import { ButtonSpinner } from "@/components/ui/button-spinner";
import { Icon } from "@/components/ui/icon";
import { PressableScale } from "@/components/ui/press";
import { Face } from "@/components/ui/staff-avatar";
import { QueryPending } from "@/components/ui/screen";
import { Eyebrow, Title } from "@/components/ui/typography";
import { LTR_INPUT, useI18n } from "@/lib/i18n";
import { validationMessage } from "@/lib/validation-messages";
import { verticalScrollProps } from "@/lib/scroll";

/** Guardian edit of the medical card. A native formSheet route. */
export default function MedicalEditSheet() {
  const { t } = useI18n();
  const { athleteId } = useLocalSearchParams<{ athleteId: Id<"athlete"> }>();
  const q = useMedicalCard(athleteId);
  const save = useUpdateMedicalCard();
  const { toast } = useToast();
  const [loaded, setLoaded] = useState(false);
  const [allergies, setAllergies] = useState<Allergy[]>([]);
  const [conditions, setConditions] = useState<MedicalCondition[]>([]);
  const [medications, setMedications] = useState<string[]>([]);
  const [contacts, setContacts] = useState<EmergencyContact[]>([]);
  const [bloodType, setBloodType] = useState("");
  const [submitted, setSubmitted] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);
  // The card version this form's fields came from. The card is re-read every minute under the
  // open sheet, so the save names what the form shows, not the latest fetch.
  const [loadedVersion, setLoadedVersion] = useState(0);

  useEffect(() => {
    const c = q.data?.card;
    if (loaded || !q.data) return;
    setAllergies(c ? c.allergies.map((a) => ({ ...a })) : []);
    setConditions(c ? c.conditions.map((x) => ({ ...x })) : []);
    setMedications(c ? [...c.medications] : []);
    setContacts(
      c ? c.emergencyContacts.map((x) => ({ ...x })) : [{ name: "", relationship: "", phone: "" }],
    );
    setBloodType(c?.bloodType ?? "");
    setLoadedVersion(c?.version ?? 0);
    setLoaded(true);
  }, [q.data, loaded]);

  if (!loaded || !q.data) return <QueryPending query={q} rows={4} />;
  if (!q.data.canEdit)
    return (
      <View className="flex-1 items-center justify-center px-8">
        <Text className="text-center font-body text-muted">
          {t("mobile.safety.medicalEdit.onlyGuardian")}
        </Text>
      </View>
    );

  const meds = medications.map((m) => m.trim()).filter(Boolean);
  const draft = { allergies, conditions, emergencyContacts: contacts };
  const problem = validationMessage(t, validateMedicalCard(draft));
  const shown = submitted ? (problem ?? serverError) : null;

  const patch = <T,>(list: T[], set: (v: T[]) => void, i: number, v: Partial<T>) =>
    set(list.map((x, j) => (j === i ? { ...x, ...v } : x)));
  const drop = <T,>(list: T[], set: (v: T[]) => void, i: number) => {
    void Haptics.selectionAsync();
    set(list.filter((_, j) => j !== i));
  };

  const submit = async () => {
    setSubmitted(true);
    setServerError(null);
    if (problem) {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      return;
    }
    try {
      await save.mutateAsync({
        athleteId,
        allergies: allergies.map((a) => ({ ...a, name: a.name.trim(), action: a.action.trim() })),
        conditions: conditions.map((c) => ({ name: c.name.trim(), notes: c.notes.trim() })),
        medications: meds,
        emergencyContacts: contacts.map((c) => ({
          name: c.name.trim(),
          relationship: c.relationship.trim(),
          phone: c.phone.trim(),
        })),
        bloodType: bloodType.trim() || null,
        expectedVersion: loadedVersion,
      });
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      toast.show({ variant: "success", label: t("mobile.safety.medicalEdit.saved") });
      router.back();
    } catch (e) {
      if (isApiError(e, "aborted")) {
        // Someone else saved the card first (the other guardian, the medical team). Nothing was
        // replaced: load their version into the form, as the register does, and say so.
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
        toast.show({
          variant: "warning",
          label: t("mobile.safety.medicalEdit.staleTitle"),
          description: t("mobile.safety.medicalEdit.staleBody"),
        });
        setSubmitted(false);
        await q.refetch();
        setLoaded(false);
        return;
      }
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      setServerError(errorText(t, e));
    }
  };

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === "ios" ? "padding" : undefined}
      className="flex-1"
    >
      <ScrollView
        {...verticalScrollProps()}
        contentContainerClassName="gap-6 px-5 pb-10 pt-6"
        keyboardShouldPersistTaps="handled"
      >
        <View className="flex-row items-center gap-3">
          <Face
            kind="athlete"
            size="lg"
            face="initials"
            {...splitName(q.data.athleteName)}
            seed={athleteId}
          />
          <View className="min-w-0 flex-1 gap-1">
            <Title>{t("mobile.safety.common.medicalCard")}</Title>
            <Text className="font-body text-sm text-muted">
              {t("mobile.safety.medicalEdit.intro", { name: q.data.athleteName })}
            </Text>
          </View>
        </View>

        <Group
          testID="medicalEdit.add.allergy"
          title={t("mobile.safety.medicalEdit.allergies")}
          addLabel={t("mobile.safety.medicalEdit.addAllergy")}
          onAdd={() => setAllergies([...allergies, { name: "", severity: "mild", action: "" }])}
        >
          {allergies.map((a, i) => (
            <Row
              key={i}
              testID={`medicalEdit.remove.allergy.${i}`}
              label={t("mobile.safety.medicalEdit.allergyN", { n: i + 1 })}
              onRemove={() => drop(allergies, setAllergies, i)}
            >
              <TextField isRequired>
                <Label>{t("mobile.safety.medicalEdit.allergy")}</Label>
                <Input
                  value={a.name}
                  onChangeText={(v) => patch(allergies, setAllergies, i, { name: v })}
                  placeholder={t("mobile.safety.medicalEdit.allergyPlaceholder")}
                />
              </TextField>
              <View
                className="flex-row flex-wrap gap-2"
                accessibilityLabel={t("mobile.safety.medicalEdit.severity")}
              >
                {ALLERGY_SEVERITIES.map((s) => (
                  <FilterChip
                    key={s}
                    label={t(ALLERGY_SEVERITY[s].labelKey)}
                    selected={a.severity === s}
                    onPress={() => patch(allergies, setAllergies, i, { severity: s })}
                  />
                ))}
              </View>
              <TextField isRequired={a.severity === "severe" || a.severity === "anaphylaxis"}>
                <Label>{t("mobile.safety.medicalEdit.whatToDo")}</Label>
                <Input
                  value={a.action}
                  onChangeText={(v) => patch(allergies, setAllergies, i, { action: v })}
                  placeholder={t("mobile.safety.medicalEdit.actionPlaceholder")}
                />
              </TextField>
            </Row>
          ))}
        </Group>

        <Group
          testID="medicalEdit.add.condition"
          title={t("mobile.safety.medicalEdit.conditions")}
          addLabel={t("mobile.safety.medicalEdit.addCondition")}
          onAdd={() => setConditions([...conditions, { name: "", notes: "" }])}
        >
          {conditions.map((c, i) => (
            <Row
              key={i}
              testID={`medicalEdit.remove.condition.${i}`}
              label={t("mobile.safety.medicalEdit.conditionN", { n: i + 1 })}
              onRemove={() => drop(conditions, setConditions, i)}
            >
              <TextField isRequired>
                <Label>{t("mobile.safety.medicalEdit.condition")}</Label>
                <Input
                  value={c.name}
                  onChangeText={(v) => patch(conditions, setConditions, i, { name: v })}
                  placeholder={t("mobile.safety.medicalEdit.conditionPlaceholder")}
                />
              </TextField>
              <TextField>
                <Label>{t("mobile.safety.medicalEdit.notes")}</Label>
                <Input
                  value={c.notes}
                  onChangeText={(v) => patch(conditions, setConditions, i, { notes: v })}
                  placeholder={t("mobile.safety.medicalEdit.optional")}
                />
              </TextField>
            </Row>
          ))}
        </Group>

        <Group
          testID="medicalEdit.add.medication"
          title={t("mobile.safety.medicalEdit.medication")}
          addLabel={t("mobile.safety.medicalEdit.addMedication")}
          onAdd={() => setMedications([...medications, ""])}
        >
          {medications.map((m, i) => (
            <View key={i} className="flex-row items-end gap-2">
              <TextField className="flex-1">
                <Label>{t("mobile.safety.medicalEdit.medicationN", { n: i + 1 })}</Label>
                <Input
                  value={m}
                  onChangeText={(v) => setMedications(medications.map((x, j) => (j === i ? v : x)))}
                  placeholder={t("mobile.safety.medicalEdit.medicationPlaceholder")}
                />
              </TextField>
              <RemoveButton
                testID={`medicalEdit.remove.medication.${i}`}
                label={t("mobile.safety.medicalEdit.removeMedicationN", { n: i + 1 })}
                onPress={() => drop(medications, setMedications, i)}
              />
            </View>
          ))}
        </Group>

        <Group
          testID="medicalEdit.add.contact"
          title={t("mobile.safety.medicalEdit.emergencyContacts")}
          addLabel={t("mobile.safety.medicalEdit.addContact")}
          onAdd={() => setContacts([...contacts, { name: "", relationship: "", phone: "" }])}
        >
          {contacts.map((c, i) => (
            <Row
              key={i}
              testID={`medicalEdit.remove.contact.${i}`}
              label={t("mobile.safety.medicalEdit.contactN", { n: i + 1 })}
              onRemove={() => drop(contacts, setContacts, i)}
            >
              <TextField isRequired>
                <Label>{t("mobile.safety.medicalEdit.name")}</Label>
                <Input
                  value={c.name}
                  onChangeText={(v) => patch(contacts, setContacts, i, { name: v })}
                  autoCapitalize="words"
                />
              </TextField>
              <View className="flex-row gap-3">
                <TextField className="flex-1">
                  <Label>{t("mobile.safety.medicalEdit.relationship")}</Label>
                  <Input
                    value={c.relationship}
                    onChangeText={(v) => patch(contacts, setContacts, i, { relationship: v })}
                    placeholder={t("mobile.safety.medicalEdit.relationshipPlaceholder")}
                  />
                </TextField>
                <TextField className="flex-1" isRequired>
                  <Label>{t("mobile.safety.medicalEdit.phone")}</Label>
                  <Input
                    value={c.phone}
                    onChangeText={(v) => patch(contacts, setContacts, i, { phone: v })}
                    keyboardType="phone-pad"
                    style={LTR_INPUT}
                  />
                </TextField>
              </View>
            </Row>
          ))}
        </Group>

        <TextField>
          <Label>{t("mobile.safety.medicalEdit.bloodType")}</Label>
          <Input
            value={bloodType}
            onChangeText={setBloodType}
            placeholder={t("mobile.safety.medicalEdit.bloodPlaceholder")}
            autoCapitalize="characters"
            maxLength={4}
          />
        </TextField>

        {shown ? (
          <TextField isInvalid>
            <FieldError>{shown}</FieldError>
          </TextField>
        ) : null}

        <Button
          testID="medicalEdit.save"
          size="lg"
          isDisabled={save.isPending}
          onPress={() => void submit()}
          accessibilityLabel={t("mobile.safety.medicalEdit.saveLabel")}
        >
          {save.isPending ? <ButtonSpinner /> : null}
          <Button.Label className="font-body-semibold">
            {save.isPending ? t("mobile.safety.common.saving") : t("mobile.safety.common.save")}
          </Button.Label>
        </Button>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

function Group({
  testID,
  title,
  addLabel,
  onAdd,
  children,
}: {
  testID: string;
  title: string;
  addLabel: string;
  onAdd: () => void;
  children: ReactNode;
}) {
  return (
    <View className="gap-3">
      <Eyebrow accessibilityRole="header" className="px-1">
        {title}
      </Eyebrow>
      {children}
      <Button
        testID={testID}
        size="sm"
        variant="tertiary"
        onPress={onAdd}
        accessibilityLabel={addLabel}
      >
        <Icon as={Plus} size={14} />
        <Button.Label className="font-body-semibold">{addLabel}</Button.Label>
      </Button>
    </View>
  );
}

function Row({
  testID,
  label,
  onRemove,
  children,
}: {
  testID: string;
  label: string;
  onRemove: () => void;
  children: ReactNode;
}) {
  const { t } = useI18n();
  return (
    <View className="gap-3 rounded-md border border-border bg-surface p-3">
      <View className="flex-row items-center justify-between">
        <Text className="font-body-semibold text-sm text-muted">{label}</Text>
        <RemoveButton
          testID={testID}
          label={t("mobile.safety.medicalEdit.removeItem", { label: label.toLowerCase() })}
          onPress={onRemove}
        />
      </View>
      {children}
    </View>
  );
}

function RemoveButton({
  testID,
  label,
  onPress,
}: {
  testID: string;
  label: string;
  onPress: () => void;
}) {
  return (
    <PressableScale
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={10}
      onPress={onPress}
      className="min-h-11 min-w-11 items-center justify-center"
    >
      <Icon as={Trash2} size={16} color="danger" />
    </PressableScale>
  );
}
