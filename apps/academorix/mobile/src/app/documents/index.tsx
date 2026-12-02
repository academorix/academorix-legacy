import { useMyDocuments } from "@academorix/api/react";
import { View } from "react-native";

import { DocumentCard } from "@/src/components/care/document-card";
import { DocumentSignatureRow } from "@/src/components/care/document-signature-row";
import { Empty } from "@/src/components/ui/empty";
import { QueryState, Screen } from "@/src/components/ui/screen";
import { Section } from "@/src/components/ui/section";
import { useI18n } from "@/src/components/i18n/i18n";

/*
 * Documents & forms — families. Forms waiting for a signature first, then each child's
 * document records with their review state. A document the academy returned shows the
 * reason and "Upload a new copy" (the file stays on this device until storage exists).
 * Calm: rows and pills, no poster, no motion.
 */
export default function FamilyDocuments() {
  const { t } = useI18n();
  const q = useMyDocuments();
  return (
    <Screen testID="documents.root" onRefresh={() => q.refetch()}>
      <QueryState query={q} title={t("mobile.queryState.title.documents")}>
        {(d) => (
          <>
            <Section title={t("mobile.documents.formsToSign")}>
              {d.signatures.length ? (
                <View className="gap-3">
                  {d.signatures.map((s) => (
                    <DocumentSignatureRow key={s.id} request={s} />
                  ))}
                </View>
              ) : (
                <Empty
                  calm
                  compact
                  pictogram="report"
                  testID="documents.signatures.empty"
                  title={t("mobile.empty.signatures")}
                />
              )}
            </Section>
            {d.children.map((c) => (
              <Section key={c.athleteId} title={c.name}>
                {c.documents.length ? (
                  <View className="gap-2">
                    {c.documents.map((doc) => (
                      <DocumentCard key={doc.id} doc={doc} />
                    ))}
                  </View>
                ) : (
                  <Empty
                    calm
                    compact
                    illustration="signed-document"
                    testID={`documents.empty.${c.athleteId}`}
                    title={t("mobile.documents.noDocs.title")}
                    description={t("mobile.documents.noDocs.description")}
                  />
                )}
              </Section>
            ))}
          </>
        )}
      </QueryState>
    </Screen>
  );
}
