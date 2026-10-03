import { useDeclineSignature, useSignatureRequest, useSignDocument } from "@academorix/api/react";
import { validateSignature, type Id } from "@academorix/domain";
import * as Haptics from "expo-haptics";
import { router, useLocalSearchParams } from "expo-router";
import {
  Button,
  Checkbox,
  FieldError,
  Input,
  Label,
  TextField,
  useThemeColor,
  useToast,
} from "heroui-native";
import { FileCheck2 } from "lucide-react-native";
import { useCallback, useState } from "react";
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, Text, View } from "react-native";
import Svg, { Path } from "react-native-svg";

import { SignaturePad } from "@/components/care/signature-pad";
import { errorText } from "@/components/safety/labels";
import { ButtonSpinner } from "@/components/ui/button-spinner";
import { Pill } from "@/components/ui/pill";
import { QueryState } from "@/components/ui/screen";
import { Card } from "@/components/ui/section";
import { Eyebrow, Title } from "@/components/ui/typography";
import { longDate } from "@/lib/format";
import { verticalScrollProps } from "@/lib/scroll";

/*
 * Sign a waiver / consent form. The guardian reads the exact text, types their name as it is
 * on their account, draws a signature (SVG path) and confirms. The server binds the signature
 * to a SHA-256 of that text (shown as the document fingerprint), the signer and the time; the
 * signing is audited and can't be changed afterwards.
 */
export default function SignForm() {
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
  const ink = useThemeColor("foreground");

  return (
    <QueryState query={q}>
      {(doc) => {
        if (doc.signature)
          return (
            <ScrollView
              {...verticalScrollProps()}
              contentContainerClassName="gap-4 px-5 pb-10 pt-6"
            >
              <Title>{doc.templateTitle}</Title>
              <Pill
                label={`Signed by ${doc.signature.signerName}`}
                tone="success"
                icon={FileCheck2}
              />
              <Card className="gap-2">
                <Svg width="100%" height={90} viewBox="0 0 300 100">
                  <Path d={doc.signature.drawnSvgPath} stroke={ink} strokeWidth={2.2} fill="none" />
                </Svg>
                <Text className="font-body text-sm text-muted">
                  {doc.signature.typedName} · {longDate(doc.signature.signedAt)}
                </Text>
                <Text selectable className="font-body text-xs text-muted">
                  Fingerprint {doc.signature.documentHash.slice(0, 16)}…
                </Text>
              </Card>
              <Text className="font-body text-base text-foreground">{doc.text}</Text>
            </ScrollView>
          );
        const problem = doc.signerName
          ? validateSignature({
              typedName: typed,
              drawnSvgPath: path,
              signerName: doc.signerName,
              agreed,
            })
          : "This form isn't addressed to you";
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
              label: "Signed",
              description: `${doc.templateTitle} for ${doc.athleteName}`,
            });
            router.back();
          } catch (e) {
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
              contentContainerClassName="gap-5 px-5 pb-10 pt-6"
              keyboardShouldPersistTaps="handled"
            >
              <View className="gap-1">
                <Title>{doc.templateTitle}</Title>
                <Text className="font-body text-sm text-muted">
                  For {doc.athleteName} · from {doc.requestedByName}
                </Text>
              </View>
              <Card>
                <Text className="font-body text-base leading-6 text-foreground">{doc.text}</Text>
              </Card>
              {doc.signBlocked ? (
                <Text className="px-1 font-body-semibold text-sm text-danger">
                  {doc.signBlocked}
                </Text>
              ) : (
                <>
                  <TextField isRequired>
                    <Label>Your full name</Label>
                    <Input
                      value={typed}
                      onChangeText={setTyped}
                      autoCapitalize="words"
                      placeholder={
                        doc.signerName
                          ? `${doc.signerName.firstName} ${doc.signerName.lastName}`
                          : ""
                      }
                      accessibilityLabel="Type your full name"
                      className="font-body"
                    />
                  </TextField>
                  <View className="gap-2">
                    <Eyebrow className="px-1">Signature</Eyebrow>
                    <SignaturePad onChange={onDraw} />
                  </View>
                  <Pressable
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked: agreed }}
                    onPress={() => setAgreed((x) => !x)}
                    className="flex-row items-start gap-3"
                  >
                    <Checkbox
                      isSelected={agreed}
                      onSelectedChange={setAgreed}
                      accessibilityLabel="I've read the form and agree"
                    />
                    <Text className="flex-1 font-body text-sm text-foreground">
                      I've read this form and agree to it on behalf of {doc.athleteName}.
                    </Text>
                  </Pressable>
                  <Text selectable className="px-1 font-body text-xs text-muted">
                    Document fingerprint {doc.documentHash.slice(0, 16)}… — your signature is tied
                    to exactly this text.
                  </Text>
                  {tried && (problem ?? serverError) ? (
                    <TextField isInvalid>
                      <FieldError>{problem ?? serverError}</FieldError>
                    </TextField>
                  ) : null}
                  <Button
                    size="lg"
                    isDisabled={sign.isPending}
                    onPress={() => void submit()}
                    accessibilityLabel="Sign the form"
                  >
                    {sign.isPending ? <ButtonSpinner /> : null}
                    <Button.Label className="font-body-semibold">Sign</Button.Label>
                  </Button>
                  <Button
                    variant="ghost"
                    isDisabled={decline.isPending}
                    onPress={() =>
                      void decline
                        .mutateAsync({
                          requestId: doc.id,
                          reason: "Declined in the app — I'll talk to the academy",
                        })
                        .then(() => router.back())
                        .catch((e: unknown) => setServerError(errorText(e)))
                    }
                  >
                    <Button.Label>I don't agree — decline</Button.Label>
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
