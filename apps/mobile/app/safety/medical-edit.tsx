import { useMedicalCard, useUpdateMedicalCard } from "@academorix/api/react";
import {
  validateMedicalCard,
  type Allergy,
  type EmergencyContact,
  type Id,
  type MedicalCondition,
} from "@academorix/domain";
import * as Haptics from "expo-haptics";
import { router, useLocalSearchParams } from "expo-router";
import { Button, FieldError, Input, Label, TextField, useToast } from "heroui-native";
import { Plus, Trash2 } from "lucide-react-native";
import { useEffect, useState, type ReactNode } from "react";
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, Text, View } from "react-native";

import { FilterChip } from "@/components/coach/filter-chip";
import { ALLERGY_SEVERITIES, ALLERGY_SEVERITY, errorText } from "@/components/safety/labels";
import { ButtonSpinner } from "@/components/ui/button-spinner";
import { Icon } from "@/components/ui/icon";
import { ListSkeleton } from "@/components/ui/screen";
import { Eyebrow, Title } from "@/components/ui/typography";
import { LTR_INPUT } from "@/lib/i18n";
import { verticalScrollProps } from "@/lib/scroll";

/** Guardian edit of the medical card. A native formSheet route. */
export default function MedicalEditSheet() {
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
    setLoaded(true);
  }, [q.data, loaded]);

  if (!loaded || !q.data) return <ListSkeleton rows={4} />;
  if (!q.data.canEdit)
    return (
      <View className="flex-1 items-center justify-center px-8">
        <Text className="text-center font-body text-muted">
          Only a guardian can edit this card.
        </Text>
      </View>
    );

  const meds = medications.map((m) => m.trim()).filter(Boolean);
  const draft = { allergies, conditions, emergencyContacts: contacts };
  const problem = validateMedicalCard(draft);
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
      });
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      toast.show({ variant: "success", label: "Medical card saved" });
      router.back();
    } catch (e) {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      setServerError(errorText(e));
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
        <View className="gap-1">
          <Title>Medical card</Title>
          <Text className="font-body text-sm text-muted">
            {q.data.athleteName} · the on-duty coach sees this only during sessions.
          </Text>
        </View>

        <Group
          title="Allergies"
          addLabel="Add allergy"
          onAdd={() => setAllergies([...allergies, { name: "", severity: "mild", action: "" }])}
        >
          {allergies.map((a, i) => (
            <Row
              key={i}
              label={`Allergy ${i + 1}`}
              onRemove={() => drop(allergies, setAllergies, i)}
            >
              <TextField isRequired>
                <Label>Allergy</Label>
                <Input
                  value={a.name}
                  onChangeText={(v) => patch(allergies, setAllergies, i, { name: v })}
                  placeholder="e.g. Peanuts"
                />
              </TextField>
              <View className="flex-row flex-wrap gap-2" accessibilityLabel="Severity">
                {ALLERGY_SEVERITIES.map((s) => (
                  <FilterChip
                    key={s}
                    label={ALLERGY_SEVERITY[s].label}
                    selected={a.severity === s}
                    onPress={() => patch(allergies, setAllergies, i, { severity: s })}
                  />
                ))}
              </View>
              <TextField isRequired={a.severity === "severe" || a.severity === "anaphylaxis"}>
                <Label>What to do</Label>
                <Input
                  value={a.action}
                  onChangeText={(v) => patch(allergies, setAllergies, i, { action: v })}
                  placeholder="e.g. Adrenaline pen in the kit bag front pocket"
                />
              </TextField>
            </Row>
          ))}
        </Group>

        <Group
          title="Conditions"
          addLabel="Add condition"
          onAdd={() => setConditions([...conditions, { name: "", notes: "" }])}
        >
          {conditions.map((c, i) => (
            <Row
              key={i}
              label={`Condition ${i + 1}`}
              onRemove={() => drop(conditions, setConditions, i)}
            >
              <TextField isRequired>
                <Label>Condition</Label>
                <Input
                  value={c.name}
                  onChangeText={(v) => patch(conditions, setConditions, i, { name: v })}
                  placeholder="e.g. Asthma"
                />
              </TextField>
              <TextField>
                <Label>Notes</Label>
                <Input
                  value={c.notes}
                  onChangeText={(v) => patch(conditions, setConditions, i, { notes: v })}
                  placeholder="Optional"
                />
              </TextField>
            </Row>
          ))}
        </Group>

        <Group
          title="Medication"
          addLabel="Add medication"
          onAdd={() => setMedications([...medications, ""])}
        >
          {medications.map((m, i) => (
            <View key={i} className="flex-row items-end gap-2">
              <TextField className="flex-1">
                <Label>Medication {i + 1}</Label>
                <Input
                  value={m}
                  onChangeText={(v) => setMedications(medications.map((x, j) => (j === i ? v : x)))}
                  placeholder="e.g. Salbutamol inhaler, as needed"
                />
              </TextField>
              <RemoveButton
                label={`Remove medication ${i + 1}`}
                onPress={() => drop(medications, setMedications, i)}
              />
            </View>
          ))}
        </Group>

        <Group
          title="Emergency contacts"
          addLabel="Add contact"
          onAdd={() => setContacts([...contacts, { name: "", relationship: "", phone: "" }])}
        >
          {contacts.map((c, i) => (
            <Row key={i} label={`Contact ${i + 1}`} onRemove={() => drop(contacts, setContacts, i)}>
              <TextField isRequired>
                <Label>Name</Label>
                <Input
                  value={c.name}
                  onChangeText={(v) => patch(contacts, setContacts, i, { name: v })}
                  autoCapitalize="words"
                />
              </TextField>
              <View className="flex-row gap-3">
                <TextField className="flex-1">
                  <Label>Relationship</Label>
                  <Input
                    value={c.relationship}
                    onChangeText={(v) => patch(contacts, setContacts, i, { relationship: v })}
                    placeholder="e.g. Mother"
                  />
                </TextField>
                <TextField className="flex-1" isRequired>
                  <Label>Phone</Label>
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
          <Label>Blood type</Label>
          <Input
            value={bloodType}
            onChangeText={setBloodType}
            placeholder="Optional, e.g. O+"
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
          size="lg"
          isDisabled={save.isPending}
          onPress={() => void submit()}
          accessibilityLabel="Save medical card"
        >
          {save.isPending ? <ButtonSpinner /> : null}
          <Button.Label className="font-body-semibold">
            {save.isPending ? "Saving…" : "Save"}
          </Button.Label>
        </Button>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

function Group({
  title,
  addLabel,
  onAdd,
  children,
}: {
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
      <Button size="sm" variant="tertiary" onPress={onAdd} accessibilityLabel={addLabel}>
        <Icon as={Plus} size={14} />
        <Button.Label className="font-body-semibold">{addLabel}</Button.Label>
      </Button>
    </View>
  );
}

function Row({
  label,
  onRemove,
  children,
}: {
  label: string;
  onRemove: () => void;
  children: ReactNode;
}) {
  return (
    <View className="gap-3 rounded-md border border-border bg-surface p-3">
      <View className="flex-row items-center justify-between">
        <Text className="font-body-semibold text-sm text-muted">{label}</Text>
        <RemoveButton label={`Remove ${label.toLowerCase()}`} onPress={onRemove} />
      </View>
      {children}
    </View>
  );
}

function RemoveButton({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={10}
      onPress={onPress}
      className="p-2"
    >
      <Icon as={Trash2} size={16} color="danger" />
    </Pressable>
  );
}
