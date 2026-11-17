import { useDeclineSignature, useSignatureRequest, useSignDocument } from "@academorix/api/react";
import { validateSignature, type Id } from "@academorix/domain";
import * as Haptics from "@/lib/haptics";
import { router, useLocalSearchParams } from "expo-router";
import { Button, FieldError, Input, Label, TextField } from "heroui-native";
import { useCallback, useState } from "react";
import { KeyboardAvoidingView, Platform, ScrollView, Text, View } from "react-native";

import { useToast } from "@/lib/toast";
import { DocumentSigned } from "@/components/care/document-signed";
import { DocumentSignedCopy } from "@/components/care/document-signed-copy";
import { SignaturePad } from "@/components/care/signature-pad";
import { TemplateText } from "@/components/care/template-text";
import { errorText } from "@/components/safety/labels";
import { ButtonSpinner } from "@/components/ui/button-spinner";
import { CheckField } from "@/components/ui/check-field";
import { QueryState } from "@/components/ui/screen";
import { Card } from "@/components/ui/section";
import { Eyebrow, Title } from "@/components/ui/typography";
import { verticalScrollProps } from "@/lib/scroll";
import { useI18n } from "@/lib/i18n";
import { validationMessage } from "@/lib/validation-messages";

/*
 * Sign a waiver / consent form. The guardian reads the exact text, types their name as it is
 * on their account, draws a signature (SVG path) and confirms. The server binds the signature
 * to a SHA-256 of that text (shown as the document fingerprint), the signer and the time; the
 * signing is audited and can't be changed afterwards.
 */
export default function SignForm() {
  const { t } = useI18n();
  const { id } = useLocalSearchParams<{ id: Id<"signatureRequest"> }>();
  const q = useSignatureRequest(id);
  const sign = useSignDocument();
  const decline = useDeclineSignature();
  const { toast } = useToast();
  const [typed, setTyped] = useState("");
  const [path, setPath] = useState("");
  const [agreed, setAgreed] = useState(false);
  const [tried, setTried] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);
  const onDraw = useCallback((p: string) => setPath(p), []);
  const [signedNow, setSignedNow] = useState<{ title: string; athlete: string } | null>(null);

  return (
    <QueryState query={q}>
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
            toast.show({
              variant: "success",
              label: t("mobile.documents.signForm.signed"),
              description: t("mobile.documents.signForm.signedDesc", {
                title: doc.templateTitle,
                athlete: doc.athleteName,
              }),
            });
            setSignedNow({ title: doc.templateTitle, athlete: doc.athleteName });
          } catch (e) {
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
              contentContainerClassName="gap-5 px-5 pb-10 pt-6"
              testID="documentSign.root"
              keyboardShouldPersistTaps="handled"
            >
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
                  <TextField isRequired>
                    <Label>{t("mobile.documents.signForm.fullName")}</Label>
                    <Input
                      testID="documentSign.typedName"
                      value={typed}
                      onChangeText={setTyped}
                      autoCapitalize="words"
                      placeholder={
                        doc.signerName
                          ? `${doc.signerName.firstName} ${doc.signerName.lastName}`
                          : ""
                      }
                      accessibilityLabel={t("mobile.documents.signForm.fullNameA11y")}
                      className="font-body"
                    />
                  </TextField>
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
                      {t("mobile.documents.signForm.agree", { athlete: doc.athleteName })}
                    </Text>
                  </CheckField>
                  <Text selectable className="px-1 font-body text-xs text-muted">
                    {t("mobile.documents.signForm.documentFingerprint", {
                      hash: doc.documentHash.slice(0, 16),
                    })}
                  </Text>
                  {tried && (problem ?? serverError) ? (
                    <TextField isInvalid>
                      <FieldError>{problem ?? serverError}</FieldError>
                    </TextField>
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
                    <Button.Label>{t("mobile.documents.signForm.decline")}</Button.Label>
                  </Button>
                </>
              )}
            </ScrollView>
          </KeyboardAvoidingView>
        );
      }}
    </QueryState>
  );
}
