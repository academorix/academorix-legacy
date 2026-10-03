import { isApiError } from "@academorix/api";
import {
  useConfirmFootbarConnect,
  useConnectFootbar,
  useFootbarStatus,
} from "@academorix/api/react";
import type { Id } from "@academorix/domain";
import * as Haptics from "expo-haptics";
import * as Linking from "expo-linking";
import { router, useLocalSearchParams } from "expo-router";
import * as WebBrowser from "expo-web-browser";
import { Button, FieldError, ListGroup, Switch, TextField, useToast } from "heroui-native";
import { Activity, Clock, ShieldCheck, Trash2, Watch } from "lucide-react-native";
import { useState } from "react";
import { ScrollView, Text, View, type ViewProps } from "react-native";
import type { LucideIcon } from "lucide-react-native";

import { ButtonSpinner } from "@/components/ui/button-spinner";
import { Icon } from "@/components/ui/icon";
import { ListSkeleton } from "@/components/ui/screen";
import { Eyebrow, Title } from "@/components/ui/typography";
import { verticalScrollProps } from "@/lib/scroll";

/** Where our server's Footbar callback sends the browser back to (the app scheme in every build). */
const returnUrl = () => Linking.createURL("integrations/footbar/connected");

/**
 * Consent step before connecting Footbar: what is shared with the academy, a consent switch
 * that must be on, then "Continue to Footbar". In sandbox (fixtures) the connection is
 * confirmed directly; otherwise the Footbar sign-in opens in an auth session and the state it
 * returns is confirmed. A native formSheet route.
 */
export default function FootbarConnectSheet() {
  const { athleteId } = useLocalSearchParams<{ athleteId: Id<"athlete"> }>();
  const status = useFootbarStatus(athleteId);
  const connect = useConnectFootbar();
  const confirm = useConfirmFootbarConnect();
  const { toast } = useToast();
  const [agreed, setAgreed] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!status.data) return <ListSkeleton rows={3} />;
  const v = status.data;
  const first = v.athleteName.split(" ")[0] ?? v.athleteName;
  const busy = connect.isPending || confirm.isPending;

  const fail = (e: unknown) => {
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
    setError(isApiError(e) ? e.message : "Something went wrong. Try again.");
  };

  const submit = async () => {
    setError(null);
    if (!agreed) {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
      setError("Turn on the consent switch to continue.");
      return;
    }
    try {
      const start = await connect.mutateAsync({ athleteId, consent: true });
      let state = start.state;
      if (!start.sandbox) {
        // ASWebAuthenticationSession / Custom Tab: an ephemeral session, so no Footbar cookie
        // lingers on a shared family phone.
        const res = await WebBrowser.openAuthSessionAsync(start.authorizeUrl, returnUrl(), {
          preferEphemeralSession: true,
        });
        if (res.type !== "success") {
          setError("Footbar sign-in was cancelled. Nothing was connected.");
          return;
        }
        const returned = Linking.parse(res.url).queryParams?.state;
        if (typeof returned !== "string" || !returned) {
          setError("Footbar didn't finish signing in. Start again.");
          return;
        }
        state = returned;
      }
      const view = await confirm.mutateAsync({ athleteId, state });
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      toast.show({
        variant: "success",
        label: "Footbar connected",
        description: view.sessionCount
          ? `${view.sessionCount} sessions imported for ${first}.`
          : `New sessions will import for ${first}.`,
      });
      router.back();
    } catch (e) {
      fail(e);
    }
  };

  return (
    <ScrollView {...verticalScrollProps()} contentContainerClassName="gap-5 px-5 pb-10 pt-6">
      <View className="gap-1">
        <Title>Share Footbar data</Title>
        <Text className="font-body text-sm text-muted">
          With {v.academyName}, for {first}
        </Text>
      </View>

      <View className="gap-3">
        <Eyebrow className="px-1">What is shared</Eyebrow>
        <View className="gap-3 rounded-md border border-border bg-surface p-4">
          <Point icon={Activity}>
            Session stats: distance, sprints, top speed, shots, passes and 5-minute splits.
          </Point>
          <Point icon={Watch}>
            Sessions from {first}'s own tracker and from the academy's fleet trackers.
          </Point>
          <Point icon={Clock}>You can disconnect any time; new sessions stop importing.</Point>
          <Point icon={Trash2}>
            {v.academyName} keeps or deletes imported stats under its retention policy — you choose
            when you disconnect.
          </Point>
        </View>
      </View>

      {v.canConnect ? (
        <ListGroup className="rounded-md">
          <ListGroup.Item
            accessibilityRole="switch"
            accessibilityLabel={`I agree to share ${first}'s Footbar data with ${v.academyName}`}
            accessibilityState={{ checked: agreed }}
            onPress={() => {
              void Haptics.selectionAsync();
              setAgreed((a) => !a);
            }}
          >
            <ListGroup.ItemContent>
              <ListGroup.ItemTitle className="font-body-semibold">
                I agree to share {first}'s Footbar data
              </ListGroup.ItemTitle>
              <ListGroup.ItemDescription className="font-body">
                Recorded with your name and today's date.
              </ListGroup.ItemDescription>
            </ListGroup.ItemContent>
            <ListGroup.ItemSuffix>
              <Switch
                isSelected={agreed}
                onSelectedChange={setAgreed}
                accessibilityLabel="Consent to share Footbar data"
              />
            </ListGroup.ItemSuffix>
          </ListGroup.Item>
        </ListGroup>
      ) : (
        <Text className="font-body text-sm text-muted">{v.blockedReason}</Text>
      )}

      {error ? (
        <TextField isInvalid>
          <FieldError>{error}</FieldError>
        </TextField>
      ) : null}

      {v.canConnect ? (
        <Button
          size="lg"
          isDisabled={busy}
          onPress={() => void submit()}
          accessibilityLabel="Continue to Footbar"
          accessibilityHint={agreed ? undefined : "Turn on the consent switch first"}
        >
          {busy ? <ButtonSpinner /> : null}
          <Button.Label className="font-body-semibold">
            {busy ? "Connecting…" : "Continue to Footbar"}
          </Button.Label>
        </Button>
      ) : null}

      <View className="flex-row items-center justify-center gap-1.5">
        <Icon as={ShieldCheck} size={14} color="muted" />
        <Text className="font-body text-xs text-muted">
          Your Footbar password never reaches the academy.
        </Text>
      </View>
    </ScrollView>
  );
}

function Point({ icon, children }: { icon: LucideIcon; children: ViewProps["children"] }) {
  return (
    <View className="flex-row gap-3">
      <View className="pt-0.5">
        <Icon as={icon} size={16} color="muted" />
      </View>
      <Text className="flex-1 font-body text-sm text-foreground">{children}</Text>
    </View>
  );
}
