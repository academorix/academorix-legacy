import { templateBlocks, type TemplateInline } from "@academorix/domain";
import { Text, View } from "react-native";

/** A filled form body in the ADR 0031 format (headings, bullets, bold), as the signer reads it. */
export function TemplateText({ text }: { text: string }) {
  const inline = (runs: TemplateInline[]) =>
    runs.map((r, i) => (
      <Text key={i} className={r.bold ? "font-body-semibold" : undefined}>
        {r.text}
      </Text>
    ));
  return (
    <View className="gap-3">
      {templateBlocks(text).map((b, i) =>
        b.kind === "heading" ? (
          <Text
            key={i}
            accessibilityRole="header"
            className="font-heading-semibold text-lg text-foreground"
          >
            {inline(b.inline)}
          </Text>
        ) : b.kind === "list" ? (
          <View key={i} className="gap-1.5">
            {b.items.map((item, j) => (
              <View key={j} className="flex-row gap-2">
                <Text className="font-body text-base leading-6 text-foreground">{"•"}</Text>
                <Text selectable className="flex-1 font-body text-base leading-6 text-foreground">
                  {inline(item)}
                </Text>
              </View>
            ))}
          </View>
        ) : (
          <Text key={i} selectable className="font-body text-base leading-6 text-foreground">
            {inline(b.inline)}
          </Text>
        ),
      )}
    </View>
  );
}
