/*
 * A form that has been signed, as a read-only copy: who signed, the drawn signature, the typed
 * name and time, the document fingerprint and the exact text that was signed. Nothing here can be
 * changed (the signing is audited). Calm: no motion.
 */
import type { SignableDocument } from "@academorix/api";
import { useThemeColor } from "heroui-native";
import { FileCheck2 } from "lucide-react-native";
import { ScrollView, Text } from "react-native";
import Svg, { Path } from "react-native-svg";

import { TemplateText } from "@/src/components/care/template-text";
import { Pill } from "@/src/components/ui/pill";
import { Card } from "@/src/components/ui/section";
import { Title } from "@/src/components/ui/typography";
import { longDate } from "@/src/functions/format.function";
import { useI18n } from "@/src/components/i18n/i18n";
import { verticalScrollProps } from "@/src/functions/scroll.function";

export function DocumentSignedCopy({
  doc,
  signature,
}: {
  doc: SignableDocument;
  signature: NonNullable<SignableDocument["signature"]>;
}) {
  const { t } = useI18n();
  const ink = useThemeColor("foreground");
  return (
    <ScrollView
      {...verticalScrollProps()}
      testID="documentSign.signedCopy"
      contentContainerClassName="gap-4 px-5 pb-10 pt-6"
    >
      <Title>{doc.templateTitle}</Title>
      <Pill
        label={t("mobile.documents.signForm.signedBy", { name: signature.signerName })}
        tone="success"
        icon={FileCheck2}
      />
      <Card className="gap-2 rounded-lg">
        <Svg
          width="100%"
          height={90}
          viewBox="0 0 300 100"
          accessibilityRole="image"
          accessibilityLabel={t("mobile.documents.signForm.signatureA11y", {
            name: signature.typedName,
          })}
        >
          <Path d={signature.drawnSvgPath} stroke={ink} strokeWidth={2.2} fill="none" />
        </Svg>
        <Text className="font-body text-sm text-muted">
          {signature.typedName} · {longDate(signature.signedAt)}
        </Text>
        <Text selectable className="font-body text-xs text-muted">
          {t("mobile.documents.signForm.fingerprint", {
            hash: signature.documentHash.slice(0, 16),
          })}
        </Text>
      </Card>
      <TemplateText text={doc.text} />
    </ScrollView>
  );
}
