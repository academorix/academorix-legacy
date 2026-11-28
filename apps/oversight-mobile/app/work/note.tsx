import * as Haptics from "expo-haptics";
import { useLocalSearchParams, useRouter } from "expo-router";
import { Button, useToast } from "heroui-native";
import { useState } from "react";
import { ScrollView, Text } from "react-native";

import { Loading } from "@/components/screen";
import { PROBLEM_WORD, SheetTitle, WordsField } from "@/components/work";
import { useI18n } from "@/lib/i18n";
import { QUICK_NOTE_MAX, planNote, type ActionProblem } from "@/lib/inspect/actions";
import { useVisitWork } from "@/lib/inspect/use-visit-work";

/*
 * A quick note on the visit's record (M2, ACA-1329): a few words, without opening an item. Never a
 * child's name (the field says so; the phone and the server both check). Kept on the phone and sent
 * when there is a connection.
 */
export default function NoteSheet() {
  const { t, text } = useI18n();
  const router = useRouter();
  const { toast } = useToast();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { work, act } = useVisitWork(id);
  const [words, setWords] = useState("");
  const [problem, setProblem] = useState<ActionProblem | null>(null);
  const [saving, setSaving] = useState(false);
  if (!work) return <Loading label={t("oversight.mobile.loading")} />;

  const save = async () => {
    const check = planNote(work, words);
    if (!check.ok) {
      setProblem(check.problem);
      return;
    }
    setSaving(true);
    const kept = await act(check);
    setSaving(false);
    if (!kept) {
      toast.show({ variant: "danger", label: t("oversight.mobile.work.keepFailed") });
      return;
    }
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    router.back();
  };

  return (
    <ScrollView
      className="flex-1 bg-background"
      contentContainerClassName="gap-4 px-4 pb-10 pt-6"
      keyboardShouldPersistTaps="handled"
    >
      <SheetTitle
        subtitle={work.visit ? text(work.visit.row.academy.name) : undefined}
        title={t("oversight.mobile.work.note.title")}
      />
      <WordsField
        multiline
        description={t("oversight.mobile.work.noNames")}
        error={problem ? t(PROBLEM_WORD[problem]) : null}
        label={t("oversight.mobile.work.note.words")}
        maxLength={QUICK_NOTE_MAX}
        value={words}
        onChangeText={(v) => {
          setProblem(null);
          setWords(v);
        }}
      />
      <Button
        accessibilityState={{ busy: saving }}
        isDisabled={saving}
        size="lg"
        variant="primary"
        onPress={() => void save()}
      >
        <Button.Label>{t("oversight.mobile.work.note.save")}</Button.Label>
      </Button>
      <Text className="font-body text-xs text-muted">{t("oversight.mobile.work.keptFirst")}</Text>
    </ScrollView>
  );
}
