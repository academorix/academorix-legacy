import { usePickupOverview, useSavePickupPerson } from "@academorix/api/react";
import {
  PICKUP_RELATIONSHIPS,
  toIsoDate,
  validatePickupAuthorisation,
  type Id,
  type PickupRelationship,
  type Weekday,
} from "@academorix/domain";
import * as Haptics from "expo-haptics";
import { router, useLocalSearchParams } from "expo-router";
import {
  Button,
  Description,
  FieldError,
  Input,
  Label,
  Switch,
  TextField,
  useToast,
} from "heroui-native";
import { Camera } from "lucide-react-native";
import { useEffect, useState } from "react";
import { KeyboardAvoidingView, Platform, ScrollView, Text, View } from "react-native";

import { FilterChip } from "@/components/coach/filter-chip";
import { RELATIONSHIP_LABELS, WEEKDAYS, errorText } from "@/components/safety/labels";
import { ButtonSpinner } from "@/components/ui/button-spinner";
import { Icon } from "@/components/ui/icon";
import { ListSkeleton } from "@/components/ui/screen";
import { Title } from "@/components/ui/typography";

/** Add or edit a person allowed to collect a child. A native formSheet route. */
export default function PickupPersonSheet() {
  const { athleteId, id } = useLocalSearchParams<{ athleteId: Id<"athlete">; id?: string }>();
  const q = usePickupOverview(athleteId);
  const save = useSavePickupPerson();
  const { toast } = useToast();
  const existing = id ? q.data?.people.find((p) => p.id === id) : undefined;

  const [loaded, setLoaded] = useState(!id);
  const [name, setName] = useState("");
  const [relationship, setRelationship] = useState<PickupRelationship>("grandparent");
  const [phone, setPhone] = useState("");
  const [validFrom, setValidFrom] = useState(toIsoDate(new Date()));
  const [validUntil, setValidUntil] = useState("");
  const [anyDay, setAnyDay] = useState(true);
  const [days, setDays] = useState<Weekday[]>([]);
  const [submitted, setSubmitted] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);

  useEffect(() => {
    if (!existing || loaded) return;
    setName(existing.name);
    setRelationship(existing.relationship);
    setPhone(existing.phone ?? "");
    setValidFrom(existing.validFrom);
    setValidUntil(existing.validUntil ?? "");
    setAnyDay(existing.days === null);
    setDays(existing.days ? [...existing.days] : []);
    setLoaded(true);
  }, [existing, loaded]);

  if (!q.data || !loaded) return <ListSkeleton rows={4} />;

  const draft = {
    name: name.trim(),
    relationship,
    phone: phone.trim() || null,
    validFrom: validFrom.trim(),
    validUntil: validUntil.trim() || null,
    days: anyDay ? null : days,
  };
  const problem = validatePickupAuthorisation(draft);
  const shown = submitted ? (problem ?? serverError) : null;
  const first = q.data.athleteName.split(" ")[0];

  const toggleDay = (d: Weekday) =>
    setDays((cur) => (cur.includes(d) ? cur.filter((x) => x !== d) : [...cur, d]));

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
        ...(id ? { id } : {}),
        ...draft,
        photoRef: existing?.photoRef ?? null,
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
  };

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === "ios" ? "padding" : undefined}
      className="flex-1"
    >
      <ScrollView
        contentContainerClassName="gap-5 px-5 pb-10 pt-6"
        keyboardShouldPersistTaps="handled"
      >
        <View className="gap-1">
          <Title>{id ? "Edit person" : "Add a person"}</Title>
          <Text className="font-body text-sm text-muted">Who may collect {first}</Text>
        </View>

        <TextField isRequired>
          <Label>Full name</Label>
          <Input
            value={name}
            onChangeText={setName}
            placeholder="e.g. Yusuf Haddad"
            autoCapitalize="words"
            maxLength={80}
          />
        </TextField>

        <View className="gap-2">
          <Text className="font-body-semibold text-sm text-foreground">Relationship</Text>
          <View className="flex-row flex-wrap gap-2" accessibilityRole="radiogroup">
            {PICKUP_RELATIONSHIPS.map((r) => (
              <FilterChip
                key={r}
                label={RELATIONSHIP_LABELS[r]}
                selected={relationship === r}
                onPress={() => setRelationship(r)}
              />
            ))}
          </View>
        </View>

        <TextField>
          <Label>Phone</Label>
          <Input
            value={phone}
            onChangeText={setPhone}
            placeholder="Optional"
            keyboardType="phone-pad"
            maxLength={24}
          />
          <Description>The coach can call if something doesn't look right at the gate.</Description>
        </TextField>

        <View className="flex-row gap-3">
          <TextField className="flex-1" isRequired>
            <Label>From</Label>
            <Input
              value={validFrom}
              onChangeText={setValidFrom}
              placeholder="YYYY-MM-DD"
              keyboardType="numbers-and-punctuation"
              maxLength={10}
            />
          </TextField>
          <TextField className="flex-1">
            <Label>Until</Label>
            <Input
              value={validUntil}
              onChangeText={setValidUntil}
              placeholder="No end date"
              keyboardType="numbers-and-punctuation"
              maxLength={10}
            />
          </TextField>
        </View>

        <View className="gap-3">
          <View className="flex-row items-center justify-between gap-3">
            <View className="flex-1">
              <Text className="font-body-semibold text-sm text-foreground">Any day</Text>
              <Text className="font-body text-xs text-muted">
                Switch off to allow only certain days.
              </Text>
            </View>
            <Switch
              isSelected={anyDay}
              onSelectedChange={(v) => {
                void Haptics.selectionAsync();
                setAnyDay(v);
              }}
              accessibilityLabel="Any day"
            />
          </View>
          {!anyDay ? (
            <View className="flex-row flex-wrap gap-2" accessibilityLabel="Days allowed">
              {WEEKDAYS.map((w) => (
                <FilterChip
                  key={w.day}
                  label={w.short}
                  selected={days.includes(w.day)}
                  onPress={() => toggleDay(w.day)}
                />
              ))}
            </View>
          ) : null}
        </View>

        <View className="flex-row items-center gap-2 rounded-md border border-border bg-surface-secondary p-3">
          <Icon as={Camera} size={16} color="muted" />
          <Text className="flex-1 font-body text-xs text-muted">
            {existing?.photoRef
              ? "A photo is on file — the coach compares it at the gate."
              : "Adding a photo from the app is coming soon. The academy can add one at the front desk."}
          </Text>
        </View>

        {shown ? (
          <TextField isInvalid>
            <FieldError>{shown}</FieldError>
          </TextField>
        ) : null}

        <Button
          size="lg"
          isDisabled={save.isPending}
          onPress={() => void submit()}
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
