import { answerInline, answerTextBlocks } from "@academorix/api";
import { Text, View } from "react-native";

/*
 * The answer's text (apps/academorix/docs/src/internal/standards/ui.md "Assistant answers"): paragraphs, bullet and numbered
 * lists, heading lines and **bold**, built as native Text from the shared parser — never HTML,
 * and never a link or an image from the model (a URL stays plain, selectable text).
 */
export function AnswerText({ text }: { text: string }) {
  const parts = answerTextBlocks(text);
  if (!parts.length) return null;
  return (
    <View className="gap-2">
      {parts.map((p, i) => {
        if (p.kind === "h")
          return (
            <Text
              key={i}
              accessibilityRole="header"
              className="font-body-semibold text-base text-foreground"
            >
              <Inline text={p.text} />
            </Text>
          );
        if (p.kind === "p")
          return (
            <Text key={i} selectable className="font-body text-base text-foreground">
              <Inline text={p.lines.join("\n")} />
            </Text>
          );
        return (
          <View key={i} accessibilityRole="list" className="gap-1">
            {p.items.map((item, j) => (
              <View key={j} className="flex-row gap-2">
                <Text
                  className="min-w-4 font-body text-base text-muted"
                  importantForAccessibility="no"
                >
                  {p.kind === "ol" ? `${j + 1}.` : "•"}
                </Text>
                <Text selectable className="flex-1 font-body text-base text-foreground">
                  <Inline text={item} />
                </Text>
              </View>
            ))}
          </View>
        );
      })}
    </View>
  );
}

function Inline({ text }: { text: string }) {
  return (
    <>
      {answerInline(text).map((r, i) =>
        r.bold ? (
          <Text key={i} className="font-body-semibold">
            {r.text}
          </Text>
        ) : (
          r.text
        ),
      )}
    </>
  );
}
