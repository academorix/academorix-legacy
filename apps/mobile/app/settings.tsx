import Constants from "expo-constants";
import { router } from "expo-router";
import * as Haptics from "expo-haptics";
import { ListGroup, useToast } from "heroui-native";
import { Segment } from "heroui-native-pro";
import { Platform, Text, View } from "react-native";
import { useUniwind } from "uniwind";

import { Pill } from "@/components/ui/pill";
import { Screen } from "@/components/ui/screen";
import { Eyebrow } from "@/components/ui/typography";
import { setAppearance, type Appearance } from "@/lib/appearance";


export default function Settings() {
  const { theme, hasAdaptiveThemes } = useUniwind();
  const appearance: Appearance = hasAdaptiveThemes ? "system" : theme === "dark" ? "dark" : "light";
  const { toast } = useToast();
  const version = Constants.expoConfig?.version ?? "—";
  const build =
    Platform.OS === "ios"
      ? Constants.expoConfig?.ios?.buildNumber
      : Constants.expoConfig?.android?.versionCode?.toString();

  return (
    <Screen contentClassName="gap-8">
      <View className="gap-3">
        <Eyebrow className="px-1">Appearance</Eyebrow>
        <Segment
          value={appearance}
          onValueChange={(v: string) => {
            void Haptics.selectionAsync();
            setAppearance(v as Appearance);
          }}
        >
          <Segment.Group>
            <Segment.ScrollView>
              <Segment.Indicator />
              {(["system", "light", "dark"] as const).map((v) => (
                <Segment.Item key={v} value={v}>
                  <Segment.Label className="font-body-semibold capitalize">{v}</Segment.Label>
                </Segment.Item>
              ))}
            </Segment.ScrollView>
          </Segment.Group>
        </Segment>
      </View>

      <View className="gap-3">
        <Eyebrow className="px-1">Notifications</Eyebrow>
        <ListGroup className="rounded-md">
          <ListGroup.Item
            accessibilityRole="button"
            accessibilityLabel="Notification settings"
            accessibilityHint="Channels, quiet hours, digest and per-child settings"
            onPress={() => router.push("/notifications/preferences")}
          >
            <ListGroup.ItemContent>
              <ListGroup.ItemTitle className="font-body-semibold">Notification settings</ListGroup.ItemTitle>
              <ListGroup.ItemDescription className="font-body">
                Channels, quiet hours, daily digest and per-child settings
              </ListGroup.ItemDescription>
            </ListGroup.ItemContent>
            <ListGroup.ItemSuffix />
          </ListGroup.Item>
          <ListGroup.Item accessibilityRole="button" accessibilityLabel="Inbox" onPress={() => router.push("/notifications")}>
            <ListGroup.ItemContent>
              <ListGroup.ItemTitle className="font-body-semibold">Inbox</ListGroup.ItemTitle>
            </ListGroup.ItemContent>
            <ListGroup.ItemSuffix />
          </ListGroup.Item>
        </ListGroup>
      </View>

      <View className="gap-3">
        <Eyebrow className="px-1">Language</Eyebrow>
        <ListGroup className="rounded-md">
          <ListGroup.Item
            accessibilityRole="radio"
            accessibilityLabel="English"
            accessibilityState={{ selected: true }}
          >
            <ListGroup.ItemContent>
              <ListGroup.ItemTitle className="font-body-semibold">English</ListGroup.ItemTitle>
            </ListGroup.ItemContent>
            <ListGroup.ItemSuffix>
              <Pill label="Current" tone="success" />
            </ListGroup.ItemSuffix>
          </ListGroup.Item>
          <ListGroup.Item
            accessibilityRole="radio"
            accessibilityLabel="Arabic, coming soon"
            accessibilityState={{ selected: false, disabled: true }}
            onPress={() => toast.show({ label: "Arabic is coming soon" })}
          >
            <ListGroup.ItemContent>
              <ListGroup.ItemTitle className="font-body-semibold">العربية</ListGroup.ItemTitle>
              <ListGroup.ItemDescription className="font-body">Arabic</ListGroup.ItemDescription>
            </ListGroup.ItemContent>
            <ListGroup.ItemSuffix>
              <Pill label="Coming soon" />
            </ListGroup.ItemSuffix>
          </ListGroup.Item>
        </ListGroup>
      </View>

      <View className="gap-3">
        <Eyebrow className="px-1">About</Eyebrow>
        <ListGroup className="rounded-md">
          <ListGroup.Item accessible accessibilityLabel={`Version ${version}`}>
            <ListGroup.ItemContent>
              <ListGroup.ItemTitle className="font-body-semibold">Version</ListGroup.ItemTitle>
            </ListGroup.ItemContent>
            <ListGroup.ItemSuffix>
              <Text className="font-body text-sm text-muted">
                {version}
                {build ? ` (${build})` : ""}
              </Text>
            </ListGroup.ItemSuffix>
          </ListGroup.Item>
          <ListGroup.Item accessible accessibilityLabel="Academorix, sports academy management">
            <ListGroup.ItemContent>
              <ListGroup.ItemTitle className="font-body-semibold">Academorix</ListGroup.ItemTitle>
              <ListGroup.ItemDescription className="font-body">
                One app for coaches, families and athletes.
              </ListGroup.ItemDescription>
            </ListGroup.ItemContent>
          </ListGroup.Item>
        </ListGroup>
      </View>
    </Screen>
  );
}
