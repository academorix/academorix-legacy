import { useDeclineSignature, useSignatureRequest, useSignDocument } from "@academorix/api/react";
import { validateSignature, type Id } from "@academorix/domain";
import * as Haptics from "@/src/functions/haptics.function";
import { router, useLocalSearchParams } from "expo-router";
import { Button } from "heroui-native";
import { useCallback, useState } from "react";
import { Platform, Text, View } from "react-native";

import { DocumentSigned } from "@/src/components/care/document-signed";
import { DocumentSignedCopy } from "@/src/components/care/document-signed-copy";
import { SignaturePad } from "@/src/components/care/signature-pad";
import { TemplateText } from "@/src/components/care/template-text";
import { errorText } from "@/src/functions/error-text.function";
import { ButtonSpinner } from "@/src/components/ui/button-spinner";
import { CheckField } from "@/src/components/ui/check-field";
import { FormScreen } from "@/src/components/ui/form-screen";
import { QueryState } from "@/src/components/ui/screen";
import { Card } from "@/src/components/ui/section";
import { Eyebrow, Title } from "@/src/components/ui/typography";
import { useI18n, useTn } from "@/src/components/i18n/i18n";
import { validationMessage } from "@/src/functions/validation-messages.function";
import { FormError, FormField } from "@/src/components/ui/form-field";

/*
 * Sign a waiver / consent form. The guardian reads the exact text, types their name as it is
 * on their account, draws a signature (SVG path) and confirms. The server binds the signature
 * to a SHA-256 of that text (shown as the document fingerprint), the signer and the time; the
 * signing is audited and can't be changed afterwards.
 */
export default function SignForm() {
  const { t } = useI18n();
  const tn = useTn();
  const { id } = useLocalSearchParams<{ id: Id<"signatureRequest"> }>();
  const q = useSignatureRequest(id);
  const sign = useSignDocument();
  const decline = useDeclineSignature();
  const [typed, setTyped] = useState("");
  const [path, setPath] = useState("");
  const [agreed, setAgreed] = useState(false);
  const [tried, setTried] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);
  const onDraw = useCallback((p: string) => setPath(p), []);
  const [signedNow, setSignedNow] = useState<{ title: string; athlete: string } | null>(null);

  return (
    <QueryState query={q} title={t("mobile.queryState.title.document")}>
      {(doc) => {
        if (signedNow)
          return <DocumentSigned title={signedNow.title} athlete={signedNow.athlete} />;
        if (doc.signature) return <DocumentSignedCopy doc={doc} signature={doc.signature} />;
        const problem = doc.signerName
          ? validationMessage(
              t,
              validateSignature({
                typedName: typed,
                drawnSvgPath: path,
                signerName: doc.signerName,
                agreed,
              }),
            )
          : t("mobile.documents.signForm.notAddressed");
        const submit = async () => {
          setTried(true);
          setServerError(null);
          if (problem) {
            void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
            return;
          }
          try {
            await sign.mutateAsync({
              requestId: doc.id,
              typedName: typed,
              drawnSvgPath: path,
              agreed,
              deviceHint: `${Platform.OS} app`,
            });
            void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
            setSignedNow({ title: doc.templateTitle, athlete: doc.athleteName });
          } catch (e) {
            void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
            setServerError(errorText(t, e));
          }
        };
        return (
          <FormScreen testID="documentSign.root">
            <View className="gap-1">
              <Title>{doc.templateTitle}</Title>
              <Text className="font-body text-sm text-muted">
                {t("mobile.documents.signForm.forFrom", {
                  athlete: doc.athleteName,
                  requester: doc.requestedByName,
                })}
              </Text>
            </View>
            <Card className="rounded-lg">
              <TemplateText text={doc.text} />
            </Card>
            {doc.signBlocked ? (
              <Text
                testID="documentSign.blocked"
                accessibilityRole="alert"
                className="px-1 font-body-semibold text-sm text-danger"
              >
                {doc.signBlocked}
              </Text>
            ) : (
              <>
                <FormField
                  label={t("mobile.documents.signForm.fullName")}
                  required
                  testID="documentSign.typedName"
                  value={typed}
                  onChangeText={setTyped}
                  placeholder={
                    doc.signerName ? `${doc.signerName.firstName} ${doc.signerName.lastName}` : ""
                  }
                  accessibilityLabel={t("mobile.documents.signForm.fullNameA11y")}
                  inputClassName="font-body"
                  inputProps={{ autoCapitalize: "words" }}
                />
                <View className="gap-2">
                  <Eyebrow className="px-1">{t("mobile.documents.signForm.signature")}</Eyebrow>
                  <View testID="documentSign.signaturePad">
                    <SignaturePad onChange={onDraw} />
                  </View>
                </View>
                <CheckField
                  testID="documentSign.agree"
                  checked={agreed}
                  onCheckedChange={setAgreed}
                  accessibilityLabel={t("mobile.documents.signForm.agree", {
                    athlete: doc.athleteName,
                  })}
                  className="items-start"
                >
                  <Text className="flex-1 font-body text-sm text-foreground">
                    {tn("mobile.documents.signForm.agree", { athlete: doc.athleteName })}
                  </Text>
                </CheckField>
                <Text selectable className="px-1 font-body text-xs text-muted">
                  {t("mobile.documents.signForm.documentFingerprint", {
                    hash: doc.documentHash.slice(0, 16),
                  })}
                </Text>
                {tried && (problem ?? serverError) ? (
                  <FormError>{problem ?? serverError}</FormError>
                ) : null}
                <Button
                  testID="documentSign.sign"
                  size="lg"
                  isDisabled={sign.isPending}
                  onPress={() => void submit()}
                  accessibilityLabel={t("mobile.documents.signForm.signA11y")}
                >
                  {sign.isPending ? <ButtonSpinner /> : null}
                  <Button.Label className="font-body-semibold">
                    {t("mobile.documents.sign")}
                  </Button.Label>
                </Button>
                <Button
                  testID="documentSign.decline"
                  variant="ghost"
                  accessibilityLabel={t("mobile.documents.signForm.decline")}
                  isDisabled={decline.isPending}
                  onPress={() =>
                    void decline
                      .mutateAsync({
                        requestId: doc.id,
                        reason: t("mobile.documents.signForm.declineReason"),
                      })
                      .then(() => router.back())
                      .catch((e: unknown) => setServerError(errorText(t, e)))
                  }
                >
                  <Button.Label>{tn("mobile.documents.signForm.decline")}</Button.Label>
                </Button>
              </>
            )}
          </FormScreen>
        );
      }}
    </QueryState>
  );
}
