import { useConsent } from "@academorix/analytics/native";
import * as Haptics from "expo-haptics";
import { router } from "expo-router";
import { Button, Switch } from "heroui-native";
import { ChartNoAxesColumn, ShieldCheck, Smartphone, type LucideIcon } from "lucide-react-native";
import { useState } from "react";
import { ScrollView, Text, View } from "react-native";

import { Icon } from "@/components/ui/icon";
import { Title } from "@/components/ui/typography";
import { analyticsProviderConfigured } from "@/lib/analytics";
import { verticalScrollProps } from "@/lib/scroll";

const POINTS: { icon: LucideIcon; title: string; body: string }[] = [
  {
    icon: ChartNoAxesColumn,
    title: "Which screens get used",
    body: "Taps and screen names, so we can fix what's confusing. Never names, messages or photos.",
  },
  {
    icon: ShieldCheck,
    title: "Children stay anonymous",
    body: "Athlete profiles are never identified. Ids are scrambled before anything leaves the phone.",
  },
  {
    icon: Smartphone,
    title: "Your choice, any time",
    body: "Change it later in Settings → Privacy choices. Saying no changes nothing in the app.",
  },
];

/**
 * Native consent sheet for product analytics (PostHog). Nothing optional is sent until the
 * person chooses; "No thanks" is as prominent as "Allow". Session replay stays off on mobile.
 */
export default function ConsentSheet() {
  const { state, rejectAll, save } = useConsent();
  const [analytics, setAnalytics] = useState(state.status === "set" && state.choices.analytics);

  const done = (fn: () => void) => {
    fn();
    void Haptics.selectionAsync();
    router.back();
  };

  return (
    <ScrollView {...verticalScrollProps()} contentContainerClassName="gap-6 px-5 pb-10 pt-8">
      <View className="gap-2">
        <Title>Help us improve Academorix</Title>
        <Text className="font-body text-sm text-muted">
          May we collect anonymous usage data? It's optional, and it never includes your family's
          details.
        </Text>
      </View>

      <View className="gap-4">
        {POINTS.map((p) => (
          <View
            key={p.title}
            className="flex-row gap-3"
            accessible
            accessibilityLabel={`${p.title}. ${p.body}`}
          >
            <Icon as={p.icon} size={22} color="muted" />
            <View className="flex-1">
              <Text className="font-body-semibold text-base text-foreground">{p.title}</Text>
              <Text className="font-body text-sm text-muted">{p.body}</Text>
            </View>
          </View>
        ))}
      </View>

      {state.status === "set" ? (
        <View className="flex-row items-center justify-between gap-3">
          <View className="flex-1">
            <Text className="font-body-medium text-sm text-foreground">Anonymous usage data</Text>
            <Text className="font-body text-xs text-muted">
              {analyticsProviderConfigured
                ? "Sent to PostHog (EU)."
                : "No analytics project in this build — nothing is sent."}
            </Text>
          </View>
          <Switch
            isSelected={analytics}
            onSelectedChange={setAnalytics}
            accessibilityLabel="Anonymous usage data"
          />
        </View>
      ) : null}

      <View className="gap-2">
        {state.status === "set" ? (
          <Button
            size="lg"
            onPress={() => done(() => save(analytics, false))}
            accessibilityLabel="Save choice"
          >
            <Button.Label className="font-body-semibold">Save</Button.Label>
          </Button>
        ) : (
          <>
            <Button
              size="lg"
              onPress={() => done(() => save(true, false))}
              accessibilityLabel="Allow anonymous usage data"
            >
              <Button.Label className="font-body-semibold">Allow</Button.Label>
            </Button>
            <Button
              size="lg"
              variant="secondary"
              onPress={() => done(rejectAll)}
              accessibilityLabel="No thanks"
            >
              <Button.Label className="font-body-semibold">No thanks</Button.Label>
            </Button>
          </>
        )}
      </View>
    </ScrollView>
  );
}
