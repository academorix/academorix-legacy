import { isApiError } from "@academorix/api";
import { useAddDocument, useAthlete } from "@academorix/api/react";
import {
  DOCUMENT_TYPES,
  toIsoDate,
  validateDocumentDraft,
  type DocumentType,
  type Id,
} from "@academorix/domain";
import * as Haptics from "expo-haptics";
import { router, useLocalSearchParams } from "expo-router";
import { Button, Description, FieldError, Input, Label, TextField, useToast } from "heroui-native";
import { useState } from "react";
import { KeyboardAvoidingView, Platform, ScrollView, Text, View } from "react-native";

import { DOCUMENT_TYPE_OPTIONS } from "@/components/athlete-profile/labels";
import { PhotoField } from "@/components/shared/photo-field";
import { rememberPendingUpload } from "@/lib/media";
import { FilterChip } from "@/components/coach/filter-chip";
import { ButtonSpinner } from "@/components/ui/button-spinner";
import { Title } from "@/components/ui/typography";
import { verticalScrollProps } from "@/lib/scroll";

/**
 * Add a document record for a child (family) — type, number, issue and expiry dates. The
 * record is what the academy checks eligibility against; attaching the scan itself arrives
 * with the Documents & Media module (§10.10), and the academy verifies the record meanwhile.
 * A native formSheet route (HeroUI sheets render beneath pushed screens).
 */
export default function NewDocument() {
  const { athleteId } = useLocalSearchParams<{ athleteId: Id<"athlete"> }>();
  const athlete = useAthlete(athleteId);
  const add = useAddDocument();
  const { toast } = useToast();
  const [type, setType] = useState<DocumentType>("passport");
  const [label, setLabel] = useState("");
  const [number, setNumber] = useState("");
  const [issuedOn, setIssuedOn] = useState("");
  const [expiresOn, setExpiresOn] = useState("");
  const [submitted, setSubmitted] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);
  const [scan, setScan] = useState<string | null>(null);

  const draft = {
    type,
    label: label.trim() || null,
    number: number.trim() || null,
    issuedOn: issuedOn.trim() || null,
    expiresOn: expiresOn.trim() || null,
  };
  const problem = validateDocumentDraft(draft, toIsoDate(new Date()));
  const showProblem = submitted ? (problem ?? serverError) : null;
  const expires = DOCUMENT_TYPES[type].expires;
  const firstName = athlete.data?.athlete.firstName ?? "your child";

  const save = async () => {
    setSubmitted(true);
    setServerError(null);
    if (problem) {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      return;
    }
    try {
      const doc = await add.mutateAsync({ athleteId, ...draft });
      // No storage yet: the scan stays on this phone, indexed by the record it belongs to.
      if (scan) rememberPendingUpload(`document:${doc.id}`, scan);
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      toast.show({
        variant: "success",
        label: "Document added",
        description: "The academy will verify it.",
      });
      router.back();
    } catch (e) {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      setServerError(isApiError(e) ? e.message : "Something went wrong. Try again.");
    }
  };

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
          <Title>Add document</Title>
          <Text className="font-body text-sm text-muted">For {firstName}</Text>
        </View>

        <View className="gap-2">
          <Text className="font-body-semibold text-sm text-foreground">Type</Text>
          <View className="flex-row flex-wrap gap-2" accessibilityRole="radiogroup">
            {DOCUMENT_TYPE_OPTIONS.map((o) => (
              <FilterChip
                key={o.type}
                label={o.label}
                selected={type === o.type}
                onPress={() => setType(o.type)}
              />
            ))}
          </View>
        </View>

        {type === "other" ? (
          <TextField isRequired>
            <Label>Document name</Label>
            <Input
              value={label}
              onChangeText={setLabel}
              placeholder="e.g. School letter"
              maxLength={60}
            />
          </TextField>
        ) : null}

        <TextField>
          <Label>Document number</Label>
          <Input
            value={number}
            onChangeText={setNumber}
            placeholder="Optional"
            autoCapitalize="characters"
            autoCorrect={false}
            maxLength={40}
          />
          <Description>Only the last four characters are shown after saving.</Description>
        </TextField>

        <View className="flex-row gap-3">
          <TextField className="flex-1">
            <Label>Issued</Label>
            <Input
              value={issuedOn}
              onChangeText={setIssuedOn}
              placeholder="YYYY-MM-DD"
              keyboardType="numbers-and-punctuation"
              maxLength={10}
            />
          </TextField>
          <TextField className="flex-1" isRequired={expires}>
            <Label>Expires</Label>
            <Input
              value={expiresOn}
              onChangeText={setExpiresOn}
              placeholder={expires ? "YYYY-MM-DD" : "Optional"}
              keyboardType="numbers-and-punctuation"
              maxLength={10}
            />
          </TextField>
        </View>

        {showProblem ? (
          <TextField isInvalid>
            <FieldError>{showProblem}</FieldError>
          </TextField>
        ) : null}

        <PhotoField
          purpose="document"
          label="Photo or scan"
          value={scan}
          onChange={setScan}
          hint="Optional. The academy still checks the original at the front desk."
        />

        <Button
          size="lg"
          isDisabled={add.isPending}
          onPress={() => void save()}
          accessibilityLabel="Save document"
        >
          {add.isPending ? <ButtonSpinner /> : null}
          <Button.Label className="font-body-semibold">
            {add.isPending ? "Saving…" : "Save document"}
          </Button.Label>
        </Button>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
