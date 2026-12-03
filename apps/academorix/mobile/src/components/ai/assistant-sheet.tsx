import {
  attachmentChipView,
  attachmentHintVars,
  attachmentRoom,
  attachmentWaitLine,
  turnAttachmentsOf,
  type AssistantAction,
  type AssistantGuide,
} from "@academorix/api";
import {
  useAiQualityModes,
  useAssistantAttachments,
  useAssistantAvailability,
  useAssistantChat,
  useFlag,
} from "@academorix/api/react";
import { composerQualityMode, formatMoney, type AssistantQualityMode } from "@academorix/domain";
import { BottomSheetScrollView } from "@gorhom/bottom-sheet";
import { router, type Href } from "expo-router";
import * as Haptics from "@/src/functions/haptics.function";
import { BottomSheet, Button, Spinner } from "heroui-native";
import { BusyButton } from "@/src/components/ui/busy-button";
import {
  Check,
  CircleAlert,
  CreditCard,
  ChevronRight,
  Eye,
  History,
  Image as ImageIcon,
  ImagePlus,
  Lock,
  MessageCircleQuestion,
  Send,
  Settings2,
  ShieldCheck,
  Square,
  X,
} from "lucide-react-native";
import { useEffect, useState, type ReactNode } from "react";
import { Text, View } from "react-native";

import { AiMark } from "@/src/components/ui/ai-mark";
import { Icon } from "@/src/components/ui/icon";
import { Pill } from "@/src/components/ui/pill";
import { PressableScale } from "@/src/components/ui/press";
import { Rise } from "@/src/components/ui/rise";
import { Eyebrow } from "@/src/components/ui/typography";
import { useSheetAnnouncement } from "@/src/functions/announce.function";
import {
  capabilities,
  suggestedPrompts,
  type AssistantContext,
} from "@/src/functions/assistant-context.function";
import { useIsOnline } from "@/src/functions/connectivity.function";
import { formatNumber } from "@/src/functions/format.function";
import { useI18n, useTn } from "@/src/components/i18n/i18n";
import { useToast } from "@/src/functions/toast.function";
import { memberText } from "@/src/functions/member-text.function";

import { AiPoster } from "./ai-poster";
import { AiResult } from "./ai-result";
import { topicCapability } from "./capabilities";
import type { BlockRoute } from "./chat/blocks-model";
import { ChatTurn } from "./chat/chat-turn";
import { DictationButton, useDictationAvailable } from "./dictation/dictation-button";
import { ThreadList, ThreadTitle } from "./chat/thread-list";
import { NeedsConnection } from "./read-failed";
import { attachmentLineText, mobileAttachmentFormat } from "./chat/attachments-model";
import { chatMode } from "./chat/mode";
import { pickAssistantPhotos } from "./chat/pick-photos";
import { QualityModePicker } from "./chat/quality-mode-picker";
import { useChatTurns } from "./chat/use-chat-turns";
import { WebToggle } from "./chat/web-toggle";
import { useAiRun } from "./use-ai-run";
import { assistantGuideSteps, playGuide } from "@/src/components/guides/guide-host";
import { FormField } from "@/src/components/ui/form-field";

/** The agent's sheet scrolls: a conversation outgrows a dynamically sized sheet. */
const AGENT_SHEET: { snapPoints: string[]; enableDynamicSizing: boolean } = {
  snapPoints: ["92%"],
  enableDynamicSizing: false,
};

/**
 * The assistant sheet. Opened from a card, it drafts that card's topic on the record at once;
 * otherwise a suggested prompt or the person's own question is answered about the screen they
 * are on. Answers are editable, AI-labelled drafts (AiResult). The context chip shows what the
 * assistant is looking at; private screens say so and offer nothing.
 *
 * With `ai.agent` on (and a realtime connection), the person's own questions and the suggested
 * prompts go to the chat agent instead (protocol v2, `chat/`): steps, the question picker, the
 * server-built approval card, answer blocks, Stop, Regenerate and thumbs, and — with
 * `ai.threads` — saved conversations. The cards keep their one-shot draft. Off, the sheet is
 * exactly as before.
 */
export function AssistantSheet({
  isOpen,
  onOpenChange,
  context,
  openedAt,
}: {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  context: AssistantContext;
  /** Changes on every opening (the provider's request stamp). */
  openedAt: number;
}) {
  const { t } = useI18n();
  const tn = useTn();
  useSheetAnnouncement(isOpen, t("mobile.ai.name"));
  const online = useIsOnline();
  const prompts = suggestedPrompts(t, context);
  const can = capabilities(t, context.persona);
  // Billing answers carry next steps from the records (spec 058 E.42); each opens the app's own
  // screen, where the person confirms — the assistant itself never writes.
  const [actions, setActions] = useState<readonly AssistantAction[]>([]);
  const ai = useAiRun((r) => setActions(r.actions ?? []));
  const [question, setQuestion] = useState("");
  const [asked, setAsked] = useState<string | null>(null);
  // The chat agent (flag + a realtime connection); nothing below runs while it is off.
  const chat = useAssistantChat();
  const agentFlag = useFlag("ai.agent");
  const threadsFlag = useFlag("ai.threads");
  const { agent, saved } = chatMode({ agent: agentFlag, threads: threadsFlag }, chat !== null);
  // ADR 0037: UI actions only while the server's availability says `features.uiTools`.
  const uiAvailability = useAssistantAvailability(isOpen && agent);
  // ACA-1515: the Assistant's mode (Fast · Balanced · Smart) only with the agent on and the server
  // saying `features.qualityModes`; the pick lives while the sheet does, a locked academy wins.
  const modesOn = agent && uiAvailability.data?.features?.qualityModes === true;
  const modes = useAiQualityModes(isOpen && modesOn);
  const [pickedMode, setPickedMode] = useState<AssistantQualityMode | null>(null);
  const qualityMode = modesOn && modes.data ? composerQualityMode(modes.data, pickedMode) : null;
  const turns = useChatTurns(
    context,
    isOpen && agent,
    uiAvailability.data?.features?.uiTools === true,
    qualityMode,
  );
  const [view, setView] = useState<"chat" | "threads">("chat");
  // Item 11: "Search the web" only with the agent on and the server saying the academy allows it.
  const availability = useAssistantAvailability(isOpen && agent);
  const webOn = agent && availability.data?.features?.webSearch === true;
  const [web, setWeb] = useState(false);
  // ACA-1513: photos on a question, only with the agent on and the server saying
  // `features.attachments`. The limits are the server's; it checks every file again.
  const attachOn = agent && availability.data?.features?.attachments === true;
  const attach = useAssistantAttachments({ web: webOn && web });
  const { toast } = useToast();
  const [picking, setPicking] = useState(false);
  const fileFormat = mobileAttachmentFormat(t, formatNumber);
  const chips = attach.drafts.map((d) => attachmentChipView(d, fileFormat));
  const room = attachOn ? attachmentRoom(attach.drafts) : 0;
  const waitLine = attachOn ? attachmentWaitLine(attach.send.blocked, fileFormat) : null;
  // The Sidekick settings (`ai.sidekick.settings`) and the composer's mic (`ai.dictation`), both
  // from the server's availability answer; nothing shows while they are off.
  const availabilityAll = useAssistantAvailability(isOpen);
  const settingsOn = availabilityAll.data?.features?.settings === true;
  const dictation = useDictationAvailable();
  // The server's answer says AI is off for this academy or platform (never a client guess): the
  // sheet shows that one state and offers nothing to ask.
  const off = availabilityAll.data?.available === false;
  const permissionsOn = availabilityAll.data?.features?.permissions === true;

  // A card opened us: draft its topic on the record, once per opening.
  useEffect(() => {
    if (!isOpen || context.private) return;
    setActions([]);
    setAsked(null);
    setQuestion("");
    const cap = topicCapability(context.topic);
    if (!cap || (cap.needsRecord && !context.record)) return ai.reset();
    ai.start({
      capability: cap.capability,
      subjectId: context.record?.id ?? null,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, openedAt]);

  const ask = (text: string) => {
    const q = text.trim();
    if (agent) {
      if (!q || turns.busy) return;
      // Send waits while a photo uploads or is checked, a refused chip is still there, or the
      // web question has photos (the line under Send says which).
      const files = attachOn ? attach.send : null;
      if (files?.blocked) return;
      void Haptics.selectionAsync();
      ai.reset();
      setActions([]);
      setQuestion("");
      const sent = files?.ids.length
        ? { ids: files.ids, attachments: turnAttachmentsOf(attach.drafts) }
        : null;
      if (attach.drafts.length) attach.clear();
      turns.ask(q, webOn && web, sent);
      return;
    }
    if (!q || ai.state.status === "running") return;
    void Haptics.selectionAsync();
    setActions([]);
    setAsked(q);
    setQuestion("");
    // Billing screens: the question goes to the billing assistant, which reads the payer's own
    // balances and invoices (spec 058 E.42); everywhere else it is about the record on screen.
    const billing = context.topic === "family.billing" || context.screen.key === "family.payments";
    ai.start({
      capability: billing ? "family.billing" : "assistant.ask",
      text: q,
      subjectKind: context.record?.kind ?? null,
      subjectId: context.record?.id ?? null,
    });
  };

  /** Photos from the library (never the camera), up to the room the question has left. */
  const pickPhotos = async () => {
    if (picking || room === 0) return;
    void Haptics.selectionAsync();
    setPicking(true);
    const r = await pickAssistantPhotos(room);
    setPicking(false);
    if (r.ok) return attach.add(r.files);
    if (r.reason === "cancelled") return;
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
    toast.show({
      variant: "warning",
      label: t(r.reason === "denied" ? "ai.attach.photoDenied" : "ai.attach.notice.upload"),
    });
  };

  /** An AI guide (plan §15): the sheet closes, then the one guide player plays it. */
  const startGuide = (guide: AssistantGuide) => {
    onOpenChange(false);
    playGuide(
      assistantGuideSteps(
        guide,
        context.persona,
        (k) => t.dynamic(k, ""),
        (place) => t("mobile.guides.goTo", { place }),
      ),
    );
  };

  /** What AI may do for me (the person's permissions): the sheet closes first. */
  const openPermissions = () => {
    void Haptics.selectionAsync();
    onOpenChange(false);
    router.push("/ai/permissions");
  };

  /** An answer block opens an app screen: the sheet closes first so the screen shows. */
  const openRoute = (route: BlockRoute) => {
    onOpenChange(false);
    router.push(route);
  };

  // Ready: nothing asked yet, nothing running, nothing opening (the first thing a person sees).
  const ready =
    !context.private &&
    ai.state.status === "idle" &&
    !asked &&
    !(agent && (turns.turns.length > 0 || turns.opening));

  return (
    <BottomSheet isOpen={isOpen} onOpenChange={onOpenChange}>
      <BottomSheet.Portal>
        <BottomSheet.Overlay />
        <BottomSheet.Content {...(agent ? AGENT_SHEET : {})}>
          <Scrollable on={agent}>
            <View className="gap-5 pb-6">
              <View className="flex-row items-center justify-between gap-3">
                <View className="flex-1 flex-row items-center gap-2">
                  <AiMark size={20} />
                  <BottomSheet.Title className="font-heading-semibold text-xl">
                    {t("mobile.ai.name")}
                  </BottomSheet.Title>
                  <Pill label={t("mobile.ai.pill")} icon={null} />
                </View>
                {settingsOn ? (
                  <Button
                    isIconOnly
                    size="sm"
                    className="size-11"
                    variant="ghost"
                    accessibilityLabel={t("mobile.ai.settings.open")}
                    testID="ai-settings-open"
                    onPress={() => {
                      void Haptics.selectionAsync();
                      onOpenChange(false);
                      router.push("/ai/settings");
                    }}
                  >
                    <Icon as={Settings2} size={18} />
                  </Button>
                ) : null}
                {saved && !context.private ? (
                  <Button
                    isIconOnly
                    size="sm"
                    className="size-11"
                    variant={view === "threads" ? "secondary" : "ghost"}
                    accessibilityLabel={t("mobile.ai.threads.menu")}
                    testID="ai-threads-open"
                    accessibilityState={{ selected: view === "threads" }}
                    onPress={() => {
                      void Haptics.selectionAsync();
                      setView((v) => (v === "threads" ? "chat" : "threads"));
                    }}
                  >
                    <Icon as={History} size={18} />
                  </Button>
                ) : null}
                <BottomSheet.Close />
              </View>

              {saved && view === "threads" && !context.private ? (
                <ThreadList
                  currentId={turns.threadId}
                  onBack={() => setView("chat")}
                  onNew={() => {
                    turns.newChat();
                    attach.clear();
                    setView("chat");
                  }}
                  onOpen={(id) => {
                    turns.pickThread(id);
                    setView("chat");
                  }}
                  onRename={(id, title) => turns.rename(title, id)}
                  onDelete={(id) => void turns.remove(id)}
                />
              ) : (
                <>
                  {/* Ready: the poster says what it is looking at and what it may do. */}
                  {ready && !off ? (
                    <AiPoster
                      index={0}
                      compact
                      testID="ai-poster"
                      eyebrow={t("mobile.ai.name")}
                      title={t("mobile.ai.poster.askAbout", { screen: context.screen.label })}
                      body={t("mobile.ai.poster.readyBody")}
                    />
                  ) : null}
                  {/* Context chip: what the assistant is looking at. */}
                  <View
                    accessible
                    accessibilityLabel={t("mobile.ai.sheet.lookingAt", {
                      screen: context.screen.label,
                    })}
                    className="flex-row items-center gap-2 self-start rounded-full border border-border px-3 py-1.5"
                  >
                    <Icon as={context.private ? Lock : Eye} size={14} color="muted" />
                    <Text className="font-body text-sm text-muted">
                      {t("mobile.ai.sheet.lookingAtPrefix")}{" "}
                      <Text className="font-body-semibold text-foreground">
                        {context.screen.label}
                      </Text>
                    </Text>
                  </View>

                  {context.private ? (
                    <Text className="font-body text-sm text-muted">
                      {tn("mobile.ai.sheet.privateScreen")}
                    </Text>
                  ) : off ? (
                    <View
                      accessibilityLiveRegion="polite"
                      testID="ai-off"
                      className="items-center gap-3 py-8"
                    >
                      <View className="size-14 items-center justify-center rounded-2xl bg-surface-secondary">
                        <AiMark size={28} alone />
                      </View>
                      <Text
                        accessibilityRole="header"
                        className="text-center font-heading-semibold text-lg text-foreground"
                      >
                        {t("mobile.ai.state.offTitle")}
                      </Text>
                      <Text className="text-center font-body text-sm text-muted">
                        {t("mobile.ai.error.off")}
                      </Text>
                    </View>
                  ) : (
                    <>
                      {asked ? (
                        <Text className="font-body-semibold text-base text-foreground">
                          {memberText(asked)}
                        </Text>
                      ) : null}
                      <AiResult state={ai.state} onRetry={ai.retry} />
                      {ai.state.status === "done" && actions.length ? (
                        <View className="gap-2">
                          {actions.map((a) => (
                            <PressableScale
                              key={a.invoiceId}
                              testID="ai-action-pay-invoice"
                              accessibilityRole="button"
                              accessibilityLabel={t("mobile.ai.sheet.payInvoice", {
                                number: a.number,
                                amount: formatMoney(a.amountDue),
                              })}
                              accessibilityHint={t("mobile.ai.sheet.payInvoiceHint")}
                              onPress={() => {
                                onOpenChange(false);
                                router.push({
                                  pathname: "/invoices/[id]",
                                  params: { id: a.invoiceId },
                                });
                              }}
                              className="flex-row items-center gap-3 rounded-md border border-border bg-surface px-4 py-3"
                            >
                              <Icon as={CreditCard} size={18} color="muted" />
                              <Text className="flex-1 font-body-medium text-base text-foreground">
                                {t("mobile.ai.sheet.payInvoice", {
                                  number: a.number,
                                  amount: formatMoney(a.amountDue),
                                })}
                              </Text>
                            </PressableScale>
                          ))}
                        </View>
                      ) : null}

                      {agent && turns.threadTitle ? (
                        <ThreadTitle
                          key={turns.threadId}
                          title={turns.threadTitle}
                          onRename={turns.rename}
                          onDelete={() => void turns.remove()}
                        />
                      ) : null}
                      {agent
                        ? turns.turns.map((turn, i) => (
                            <ChatTurn
                              key={turn.id}
                              turn={turn}
                              last={i === turns.turns.length - 1}
                              busy={turns.busy}
                              onAnswer={(a, label) => turns.answer(turn, a, label)}
                              onPress={(which) => turns.press(turn, which)}
                              onEdit={(to) => {
                                // Edit: the token is cancelled first, then the owning flow opens.
                                turns.press(turn, "deny");
                                onOpenChange(false);
                                router.push(to as Href);
                              }}
                              onRerun={() => turns.rerun(turn)}
                              onRate={(verdict) => turns.rate(turn, verdict)}
                              onUndo={(uiId) => turns.undo(turn, uiId)}
                              onGuide={startGuide}
                              onOpen={openRoute}
                            />
                          ))
                        : null}
                      {agent && turns.opening ? (
                        <View
                          accessibilityLiveRegion="polite"
                          className="flex-row items-center gap-2 py-1"
                        >
                          <Spinner size="sm" />
                          <Text className="font-body text-sm text-muted">
                            {t("mobile.ai.threads.loading")}
                          </Text>
                        </View>
                      ) : null}

                      {agent && (turns.turns.length || turns.opening) ? null : (
                        <Rise index={1} className="gap-2">
                          <Eyebrow>{t("mobile.ai.sheet.tryAsking")}</Eyebrow>
                          {prompts.map((p, i) => (
                            <PressableScale
                              key={p}
                              testID={`ai-prompt-${i}`}
                              accessibilityRole="button"
                              accessibilityLabel={t("mobile.ai.sheet.promptLabel", { prompt: p })}
                              accessibilityState={{ selected: asked === p }}
                              onPress={() => ask(p)}
                              className="flex-row items-center gap-3 rounded-md border border-border bg-surface px-4 py-3"
                            >
                              <Icon as={MessageCircleQuestion} size={18} color="muted" />
                              <Text className="flex-1 font-body text-base text-foreground">
                                {p}
                              </Text>
                            </PressableScale>
                          ))}
                          {permissionsOn ? (
                            <PressableScale
                              testID="ai-permissions-open"
                              accessibilityRole="button"
                              accessibilityLabel={t("mobile.ai.permissions.row")}
                              onPress={openPermissions}
                              className="min-h-11 flex-row items-center gap-3 px-1 py-2"
                            >
                              <Icon as={ShieldCheck} size={18} color="muted" />
                              <Text className="flex-1 font-body-semibold text-sm text-foreground">
                                {t("mobile.ai.permissions.row")}
                              </Text>
                              <Icon as={ChevronRight} mirror size={16} color="muted" />
                            </PressableScale>
                          ) : null}
                        </Rise>
                      )}

                      {webOn ? (
                        <WebToggle selected={web} isDisabled={turns.busy} onChange={setWeb} />
                      ) : null}
                      {modesOn && modes.data && qualityMode && !(webOn && web) ? (
                        <QualityModePicker
                          view={modes.data}
                          value={qualityMode}
                          isDisabled={turns.busy}
                          onChange={setPickedMode}
                        />
                      ) : null}
                      {attachOn && chips.length ? (
                        <View className="gap-2" testID="ai-attachments">
                          <View className="flex-row flex-wrap gap-2">
                            {chips.map((c) => {
                              const stateLine = t(c.stateLine.key, c.stateLine.vars);
                              const failed = c.state === "failed";
                              return (
                                <View
                                  key={c.key}
                                  testID="ai-attachment"
                                  className={`min-h-11 max-w-full flex-row items-center gap-2 rounded-full border bg-surface ps-3 ${failed ? "border-danger" : "border-border"}`}
                                >
                                  <View
                                    accessible
                                    accessibilityLabel={t("ai.attach.chip", {
                                      name: c.name,
                                      size: c.size,
                                      state: stateLine,
                                    })}
                                    className="shrink flex-row items-center gap-2 py-1"
                                  >
                                    {c.state === "uploading" || c.state === "scanning" ? (
                                      <Spinner size="sm" />
                                    ) : (
                                      <Icon
                                        as={failed ? CircleAlert : ImageIcon}
                                        size={16}
                                        color={failed ? "danger" : "muted"}
                                      />
                                    )}
                                    <View className="shrink">
                                      <Text
                                        numberOfLines={1}
                                        className="font-body-medium text-sm text-foreground"
                                      >
                                        {c.name}
                                      </Text>
                                      <View className="flex-row gap-1.5">
                                        <Text className="font-body text-xs text-muted">
                                          {c.size}
                                        </Text>
                                        <Text
                                          numberOfLines={1}
                                          className={`shrink font-body text-xs ${failed ? "text-danger" : "text-muted"}`}
                                        >
                                          {stateLine}
                                        </Text>
                                      </View>
                                    </View>
                                  </View>
                                  <Button
                                    isIconOnly
                                    size="sm"
                                    variant="ghost"
                                    className="size-11"
                                    accessibilityLabel={t("ai.attach.remove", { name: c.name })}
                                    testID="ai-attachment-remove"
                                    onPress={() => {
                                      void Haptics.selectionAsync();
                                      attach.remove(c.key);
                                    }}
                                  >
                                    <Icon as={X} size={16} color="muted" />
                                  </Button>
                                </View>
                              );
                            })}
                          </View>
                          {/* Why a chip can't go: field-message style, never a box. */}
                          {chips.map((c) =>
                            c.problem ? (
                              <View
                                key={c.key}
                                accessibilityLiveRegion="polite"
                                testID="ai-attachment-problem"
                                className="flex-row items-start gap-1.5"
                              >
                                <View className="pt-0.5">
                                  <Icon as={CircleAlert} size={14} color="danger" />
                                </View>
                                <View className="flex-1 flex-row flex-wrap gap-x-1">
                                  <Text className="font-body-semibold text-sm text-danger">
                                    {c.name}
                                  </Text>
                                  <Text className="font-body text-sm text-danger">
                                    {attachmentLineText(c.problem, t)}
                                  </Text>
                                </View>
                              </View>
                            ) : null,
                          )}
                        </View>
                      ) : null}
                      <View className="flex-row items-end gap-2">
                        <FormField
                          label={t("mobile.ai.sheet.askLabel")}
                          hideLabel
                          className="flex-1"
                          value={question}
                          onChangeText={setQuestion}
                          placeholder={t("mobile.ai.sheet.askPlaceholder")}
                          testID="ai-composer-input"
                          inputClassName="font-body"
                          inputProps={{
                            returnKeyType: "send",
                            // Offline the Send button is off; the keyboard's send does nothing either.
                            onSubmitEditing: () => {
                              if (online) ask(question);
                            },
                          }}
                        />
                        {attachOn ? (
                          <BusyButton
                            busy={picking}
                            isIconOnly
                            variant="ghost"
                            className="size-11"
                            accessibilityLabel={t("ai.attach.buttonPhoto")}
                            testID="ai-attach-photo"
                            isDisabled={!online || room === 0 || picking}
                            onPress={() => void pickPhotos()}
                          >
                            <Icon as={ImagePlus} size={18} />
                          </BusyButton>
                        ) : null}
                        {dictation ? (
                          <DictationButton
                            text={question}
                            onText={setQuestion}
                            isDisabled={agent ? turns.busy : ai.state.status === "running"}
                          />
                        ) : null}
                        {agent && turns.busy && !turns.opening ? (
                          <Button
                            isIconOnly
                            variant="secondary"
                            className="size-11"
                            accessibilityLabel={t("mobile.ai.stop")}
                            testID="ai-stop"
                            onPress={() => {
                              void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                              turns.stop();
                            }}
                          >
                            <Icon as={Square} size={16} fill="currentColor" />
                          </Button>
                        ) : (
                          <Button
                            isIconOnly
                            className="size-11"
                            accessibilityLabel={t("mobile.ai.sheet.send")}
                            testID="ai-send"
                            isDisabled={
                              !online ||
                              !question.trim() ||
                              (agent
                                ? turns.busy || waitLine !== null
                                : ai.state.status === "running")
                            }
                            onPress={() => ask(question)}
                          >
                            <Icon as={Send} mirror size={18} />
                          </Button>
                        )}
                      </View>
                      {waitLine && !turns.busy ? (
                        <Text
                          accessibilityLiveRegion="polite"
                          testID="ai-attach-wait"
                          className="self-end text-end font-body text-xs text-muted"
                        >
                          {attachmentLineText(waitLine, t)}
                        </Text>
                      ) : null}
                      {!online ? <NeedsConnection testID="ai-composer-offline" /> : null}
                      {attachOn ? (
                        <Text className="font-body text-xs text-muted">
                          {t("ai.attach.hintPhoto", attachmentHintVars(fileFormat))}
                        </Text>
                      ) : null}
                      {webOn && web ? (
                        <Text className="font-body text-xs text-muted">
                          {t("mobile.ai.web.hint")}
                        </Text>
                      ) : null}
                      {/* Free text goes to the model as typed: say what must stay out (DPIA). */}
                      <Text className="font-body text-xs text-muted">
                        {tn("mobile.ai.freeTextGuard")}
                      </Text>
                    </>
                  )}

                  {(agent && turns.turns.length) || off ? null : (
                    <View className="gap-2">
                      <Eyebrow>{t("mobile.ai.sheet.ableTo")}</Eyebrow>
                      {can.map((c) => (
                        <View key={c} className="flex-row items-start gap-2">
                          <View className="pt-0.5">
                            <Icon as={Check} size={14} color="muted" />
                          </View>
                          <Text className="flex-1 font-body text-sm text-foreground">{c}</Text>
                        </View>
                      ))}
                      <Text className="pt-1 font-body text-xs text-muted">
                        {t("mobile.ai.sheet.draftsNote")}
                      </Text>
                    </View>
                  )}
                </>
              )}
            </View>
          </Scrollable>
        </BottomSheet.Content>
      </BottomSheet.Portal>
    </BottomSheet>
  );
}

/** The agent's conversation scrolls inside the sheet; off, the content is laid out as before. */
function Scrollable({ on, children }: { on: boolean; children: ReactNode }): ReactNode {
  if (!on) return children;
  return (
    <BottomSheetScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
      {children}
    </BottomSheetScrollView>
  );
}
