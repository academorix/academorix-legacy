/*
 * WalletPassPanel: the body of the Wallet pass sheet, every state as props (MobileFamilyWalletPass:
 * 1, 6, 10, 14 add and already added; 7 and 8 the Android in-app pass and the Google link; 9, 11,
 * 12 and 16 remove, new phone, ended, stopped). No hooks, no data: `WalletPassFlow` reads the
 * server and passes the state in, so a board state can be shown without a server.
 *
 * Opens with a tone pool behind the pass face; the blocks arrive in order. One accent action per
 * state: add (the first time) or add a new pass (when it no longer works). Removing is a morphing
 * confirm, never an alert. The system sheets (Wallet, the add sheet, the lock screen) are the
 * OS's and are not drawn here.
 */
import { Button } from "heroui-native";
import { Wallet as WalletIcon } from "lucide-react-native";
import { Text, View } from "react-native";

import { ButtonSpinner } from "@/src/components/ui/button-spinner";
import { ExternalLink } from "@/src/components/ui/external-mark";
import { Icon } from "@/src/components/ui/icon";
import { MorphConfirmButton } from "@/src/components/ui/morph-confirm-button";
import { Rise } from "@/src/components/ui/rise";
import { Card, Section } from "@/src/components/ui/section";
import { SheetHeader } from "@/src/components/ui/sheet-header";
import { SuccessTick } from "@/src/components/ui/success-tick";
import { ToneGlow } from "@/src/components/ui/tone-glow";
import { Heading } from "@/src/components/ui/typography";
import { shortDate } from "@/src/functions/format.function";
import { useI18n } from "@/src/components/i18n/i18n";

import { WalletPassFace } from "./pass-face";
import {
  addLabelKey,
  INVALID_BODY_KEY,
  type PassFacts,
  type PassHandOff,
  type PassReason,
} from "./pass-model";

export type WalletPassPanelState =
  /** No pass yet (frames 1, 6, 10). */
  | { kind: "add" }
  /** Just issued: the OS sheet (Apple) or the Google link took it. */
  | { kind: "ready"; via: Exclude<PassHandOff, "in-app">; googleUrl?: string }
  /** Just issued, no wallet set up: the code lives in the app, shown once. */
  | { kind: "in-app"; code: string }
  /** A live pass from the server's list (frames 14, 11). `issuedOn` is an ISO date. */
  | { kind: "added"; issuedOn: string }
  /** A pass that no longer works (frames 9, 12, 16); `reason` null when the server does not say. */
  | { kind: "invalid"; reason: PassReason | null };

export interface WalletPassPanelProps {
  facts: PassFacts;
  state: WalletPassPanelState;
  /** The platform (`Platform.OS`), for the add button's words. */
  os: string;
  /** An add or a remove is running. */
  busy: boolean;
  onAdd: () => void;
  onRemove: () => void;
}

export function WalletPassPanel({ facts, state, os, busy, onAdd, onRemove }: WalletPassPanelProps) {
  const { t } = useI18n();
  const faceState = state.kind === "invalid" ? (state.reason ?? "invalid") : ("active" as const);
  return (
    <>
      <ToneGlow programme={facts.sportKey} height={240} testID="walletpass.glow" />
      <Rise index={0}>
        <SheetHeader
          title={t("mobile.walletPass.header")}
          subtitle={t("mobile.walletPass.sheetSubtitle", { name: facts.firstName })}
        />
      </Rise>
      <Rise index={1}>
        <WalletPassFace
          testID="walletpass.face"
          facts={facts}
          state={faceState}
          code={state.kind === "in-app" ? state.code : null}
        />
      </Rise>
      <Rise index={2} className="gap-4">
        <Body state={state} facts={facts} os={os} busy={busy} onAdd={onAdd} onRemove={onRemove} />
      </Rise>
      {state.kind === "add" || state.kind === "invalid" ? (
        <Rise index={3}>
          <Section title={t("mobile.walletPass.carries.title")} pictogram="guardian">
            <Card className="gap-2">
              <Text className="font-body text-sm text-foreground">
                {t("mobile.walletPass.carries.list")}
              </Text>
              <Text className="font-body text-sm text-muted">
                {t("mobile.walletPass.carries.never")}
              </Text>
              <Text className="font-body text-xs text-muted">
                {t("mobile.walletPass.carries.eachGuardian")}
              </Text>
            </Card>
          </Section>
        </Rise>
      ) : null}
    </>
  );
}

function Body({ state, facts, os, busy, onAdd, onRemove }: WalletPassPanelProps) {
  const { t } = useI18n();
  const addButton = (label: string, a11y: string) => (
    <Button
      testID="walletpass.add"
      isDisabled={busy}
      onPress={onAdd}
      accessibilityLabel={a11y}
      className="min-h-11"
    >
      {busy ? <ButtonSpinner /> : <Icon as={WalletIcon} size={18} color="accent-foreground" />}
      <Button.Label className="font-body-semibold">{label}</Button.Label>
    </Button>
  );

  if (state.kind === "add") {
    const label = t(addLabelKey(os));
    return addButton(label, `${label}. ${facts.firstName}`);
  }

  if (state.kind === "invalid") {
    const reason = state.reason ?? "unknown";
    return (
      <View className="gap-4" testID="walletpass.invalid">
        <View className="gap-1 px-1">
          <Heading className="text-lg">{t("mobile.walletPass.invalid.title")}</Heading>
          <Text className="font-body text-sm text-muted">{t(INVALID_BODY_KEY[reason])}</Text>
        </View>
        {addButton(
          t("mobile.walletPass.invalid.addNew"),
          `${t("mobile.walletPass.invalid.addNew")}. ${facts.firstName}`,
        )}
      </View>
    );
  }

  if (state.kind === "ready") {
    const apple = state.via === "apple";
    return (
      <View className="items-start gap-3 px-1" testID="walletpass.ready">
        {/* The heading says it: the tick is decoration, so it is not announced a second time. */}
        <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          <SuccessTick size={48} label={t("mobile.walletPass.ready.titleApple")} />
        </View>
        <Heading className="text-lg">{t("mobile.walletPass.ready.titleApple")}</Heading>
        <Text className="font-body text-sm text-muted">
          {apple ? t("mobile.walletPass.ready.bodyApple") : t("mobile.walletPass.ready.bodyGoogle")}
        </Text>
        {!apple && state.googleUrl ? (
          <ExternalLink
            testID="walletpass.google.save"
            label={t("mobile.walletPass.ready.googleLink")}
            url={state.googleUrl}
          />
        ) : null}
        <RemoveButton onRemove={onRemove} busy={busy} />
      </View>
    );
  }

  if (state.kind === "in-app") {
    return (
      <View className="gap-3 px-1" testID="walletpass.inApp">
        <Heading className="text-lg">{t("mobile.walletPass.inApp.title")}</Heading>
        <Text className="font-body text-sm text-muted">{t("mobile.walletPass.inApp.body")}</Text>
        <RemoveButton onRemove={onRemove} busy={busy} />
      </View>
    );
  }

  // added: a live pass the server lists (the new-phone note is the same state, frame 11).
  return (
    <View className="gap-4" testID="walletpass.added">
      <View className="gap-1 px-1">
        <Heading className="text-lg">{t("mobile.walletPass.added.title")}</Heading>
        <Text className="font-body text-sm text-muted">
          {t("mobile.walletPass.added.body", {
            name: facts.firstName,
            date: shortDate(state.issuedOn.slice(0, 10)),
          })}
        </Text>
        <Text className="pt-1 font-body text-xs text-muted">
          {t("mobile.walletPass.added.newPhone")}
        </Text>
      </View>
      {/* Adding again issues a new pass and the old one stops working: it asks first. */}
      <MorphConfirmButton
        testID="walletpass.again"
        tone="neutral"
        label={t("mobile.walletPass.added.again")}
        accessibilityLabel={`${t("mobile.walletPass.added.again")}. ${facts.firstName}`}
        prompt={t("mobile.walletPass.added.againPrompt")}
        confirmLabel={t("mobile.walletPass.added.again")}
        keepLabel={t("mobile.walletPass.remove.keep")}
        isDisabled={busy}
        onConfirm={onAdd}
      />
      <RemoveButton onRemove={onRemove} busy={busy} />
    </View>
  );
}

function RemoveButton({ onRemove, busy }: { onRemove: () => void; busy: boolean }) {
  const { t } = useI18n();
  return (
    <MorphConfirmButton
      testID="walletpass.remove"
      label={t("mobile.walletPass.remove.label")}
      prompt={t("mobile.walletPass.remove.prompt")}
      confirmLabel={t("mobile.walletPass.remove.confirm")}
      keepLabel={t("mobile.walletPass.remove.keep")}
      isDisabled={busy}
      onConfirm={onRemove}
    />
  );
}
