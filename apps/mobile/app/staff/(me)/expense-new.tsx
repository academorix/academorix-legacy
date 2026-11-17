import {
  isApiError,
  newIdempotencyKey,
  type ExpenseView,
  type FileRef as UploadedFile,
} from "@academorix/api";
import { useFileUpload, useFinanceSetup, useSubmitExpense } from "@academorix/api/react";
import { formatMoney, money } from "@academorix/domain";
import * as Haptics from "@/lib/haptics";
import { router, Stack } from "expo-router";
import { Button, FieldError, Input, Label, TextField } from "heroui-native";
import { ReceiptText, ShieldAlert } from "lucide-react-native";
import { useRef, useState } from "react";
import { KeyboardAvoidingView, Platform, Text, View } from "react-native";

import { GoalDateField } from "@/components/goals/goal-date-field";
import { ChoiceChip, ChoiceGroup } from "@/components/commerce/choice-chip";
import { Callout } from "@/components/safety/callout";
import { PhotoField } from "@/components/shared/photo-field";
import {
  amountToMinor,
  bpsLabel,
  canSubmitExpense,
  expenseBody,
  expenseProblems,
  expenseRequest,
  lastExpenseAttempt,
  localDay,
  receiptRef,
  rememberExpenseAttempt,
  vatPreview,
  type ExpenseProblem,
} from "@/components/staff/expense-new-model";
import { afterOutcome, attemptFor, outcomeOfError } from "@/components/shop/checkout-attempt";
import { ButtonSpinner } from "@/components/ui/button-spinner";
import { Empty } from "@/components/ui/empty";
import { Rise } from "@/components/ui/rise";
import { QueryState, Screen } from "@/components/ui/screen";
import { SearchableSelect } from "@/components/ui/searchable-select";
import { SheetHeader } from "@/components/ui/sheet-header";
import { SuccessTick } from "@/components/ui/success-tick";
import { useIsOnline } from "@/lib/connectivity";
import { useI18n } from "@/lib/i18n";
import { discardLocal } from "@/lib/media";
import type { AcademorixMessageKey } from "@/lib/message";
import { useSignedIn } from "@/lib/session";
import { uploadSourceFromUri } from "@/lib/upload-source";
import { FormField } from "@/components/ui/form-field";

/*
 * New expense claim (staff, Me tab): a member's own reimbursement for money they paid out of pocket.
 * Everything the form offers comes from the server's finance setup (`useFinanceSetup`: currency,
 * branches, categories, VAT rates, the receipt limit), nothing is assumed here. Money is integer
 * minor units (the typed text goes through `amountToMinor`, no float), the total is VAT-inclusive,
 * and the figures shown after the send are the server's own. A receipt is a photo uploaded on its
 * own as an `expense_receipt` file and checked by the virus scan before the claim is sent.
 *
 * One idempotency key per attempt: it is kept while the same body goes out again after an answer that
 * never came (no connection, a timeout, a 5xx), and renewed when the body changes or after a final
 * answer (the shop's `checkout-attempt` rules). A native formSheet route.
 */

const PROBLEM_TEXT: Record<ExpenseProblem, AcademorixMessageKey> = {
  branch: "mobile.staff.expenseNew.problem.branch",
  category: "mobile.staff.expenseNew.problem.category",
  amount: "mobile.staff.expenseNew.problem.amount",
  vat: "mobile.staff.expenseNew.problem.vat",
  date: "mobile.staff.expenseNew.problem.date",
  dateFuture: "mobile.staff.expenseNew.problem.dateFuture",
  description: "mobile.staff.expenseNew.problem.description",
  receipt: "mobile.staff.expenseNew.problem.receipt",
};

export default function ExpenseNewSheet() {
  const { t } = useI18n();
  const setup = useFinanceSetup();
  return (
    <>
      <Stack.Screen
        options={{
          title: t("mobile.staff.expenseNew.title"),
          presentation: "formSheet",
          sheetAllowedDetents: [0.92],
          sheetGrabberVisible: true,
          headerShown: false,
        }}
      />
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : undefined}
        className="flex-1 bg-background"
      >
        <Screen
          testID="expenseNew.root"
          keyboardShouldPersistTaps="handled"
          onRefresh={() => setup.refetch()}
          contentClassName="pt-4"
        >
          <SheetHeader
            title={t("mobile.staff.expenseNew.title")}
            subtitle={t("mobile.staff.expenseNew.subtitle")}
          />
          <QueryState query={setup}>{(s) => <ClaimGate setup={s} />}</QueryState>
        </Screen>
      </KeyboardAvoidingView>
    </>
  );
}

type Setup = NonNullable<ReturnType<typeof useFinanceSetup>["data"]>;

/** The states that stop the form before it starts: no permission, no profile, nothing to pick. */
function ClaimGate({ setup }: { setup: Setup }) {
  const { t } = useI18n();
  const { me } = useSignedIn();
  if (!setup.can.submit)
    return (
      <Empty
        testID="expenseNew.notAllowed"
        icon={ShieldAlert}
        title={t("mobile.staff.expenseNew.notAllowed")}
        description={t("mobile.staff.expenseNew.notAllowedBody")}
      />
    );
  if (!me.staffId)
    return (
      <Empty
        testID="expenseNew.noProfile"
        icon={ReceiptText}
        title={t("mobile.staff.expenseNew.noProfile")}
        description={t("mobile.staff.expenseNew.noProfileBody")}
      />
    );
  if (setup.categories.length === 0 || setup.branches.length === 0)
    return (
      <Empty
        testID="expenseNew.noSetup"
        icon={ReceiptText}
        title={t("mobile.staff.expenseNew.noSetup")}
        description={t("mobile.staff.expenseNew.noSetupBody")}
      />
    );
  return <ClaimForm setup={setup} staffId={me.staffId} />;
}

function ClaimForm({ setup, staffId }: { setup: Setup; staffId: string }) {
  const { t } = useI18n();
  const online = useIsOnline();
  const submit = useSubmitExpense();
  const upload = useFileUpload({ purpose: "expense_receipt" });
  const currency = setup.currency;
  const [today] = useState(() => localDay(new Date()));

  const [branchId, setBranchId] = useState<string | null>(
    setup.branches.length === 1 ? (setup.branches[0]?.id ?? null) : null,
  );
  const [categoryId, setCategoryId] = useState<string | null>(null);
  const [amountText, setAmountText] = useState("");
  const [vatId, setVatId] = useState<string | null>(null);
  const [incurredOn, setIncurredOn] = useState(today);
  const [description, setDescription] = useState("");
  const [scan, setScan] = useState<string | null>(null);
  const [sending, setSending] = useState<"upload" | "send" | null>(null);
  const [error, setError] = useState<{ title: string; body: string } | null>(null);
  const [done, setDone] = useState<ExpenseView | null>(null);
  // The receipt once uploaded (kept across a retry, so the same file is not sent twice).
  const uploaded = useRef<{ uri: string; file: UploadedFile } | null>(null);
  const inFlight = useRef(false);

  const vat = setup.vatRates.find((r) => r.id === vatId) ?? null;
  const totalMinor = amountToMinor(amountText, currency);
  const problems = expenseProblems(
    {
      branchId,
      categoryId,
      amountText,
      currency,
      vatRateBps: vat?.bps ?? null,
      incurredOn,
      description,
      hasReceipt: scan !== null,
    },
    today,
    setup.policy,
  );
  const pending = sending !== null || submit.isPending;
  const ready = canSubmitExpense({ problems, online, pending });
  const preview = vatPreview(totalMinor, vat?.bps ?? null);
  const amountShown = amountText.trim() !== "" && totalMinor === null;

  /** Upload the picked photo and wait for the virus scan; null (with the error set) if it isn't clean. */
  const sendReceipt = async (uri: string): Promise<UploadedFile | null> => {
    setSending("upload");
    const have = uploaded.current?.uri === uri ? uploaded.current.file : null;
    const file = have ?? (await upload.upload(await uploadSourceFromUri(uri, "expense-receipt")));
    uploaded.current = { uri, file };
    const status = file.status === "clean" ? "clean" : await upload.pollStatus(file.id);
    if (status === "clean") return file;
    const infected = status === "infected" || status === "unscannable";
    if (infected) uploaded.current = null;
    setError({
      title: t("mobile.staff.expenseNew.receiptFailed"),
      body: t(
        infected
          ? "mobile.staff.expenseNew.receiptUnsafe"
          : "mobile.staff.expenseNew.receiptChecking",
      ),
    });
    return null;
  };

  const send = async () => {
    if (!ready || inFlight.current || !branchId || !categoryId || !vat || totalMinor === null)
      return;
    inFlight.current = true;
    setError(null);
    try {
      let receipt = null;
      if (scan) {
        const file = await sendReceipt(scan);
        if (!file) {
          void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
          return;
        }
        receipt = receiptRef(file);
      }
      setSending("send");
      const req = expenseRequest({
        branchId,
        categoryId,
        staffId,
        description,
        incurredOn,
        totalMinor,
        vatRateBps: vat.bps,
        receipt,
      });
      const next = attemptFor(lastExpenseAttempt(), expenseBody(req), newIdempotencyKey);
      rememberExpenseAttempt(next);
      try {
        const view = await submit.mutateAsync({ ...req, idempotencyKey: next.key });
        rememberExpenseAttempt(afterOutcome(next, "placed"));
        if (scan) discardLocal(scan);
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        setDone(view);
      } catch (e) {
        // A 4xx answer is final; no answer means the claim may exist, so the key stays for a retry.
        const outcome = outcomeOfError(e);
        rememberExpenseAttempt(afterOutcome(next, outcome));
        throw e;
      }
    } catch (e) {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      const message = isApiError(e)
        ? e.message
        : e instanceof Error
          ? e.message
          : t("mobile.auth.error.generic");
      setError({
        title: t("mobile.staff.expenseNew.failed"),
        // No answer from the server: the claim may exist, and a second press sends it with the same key.
        body:
          outcomeOfError(e) === "unknown"
            ? `${message} ${t("mobile.staff.expenseNew.retryNote")}`
            : message,
      });
    } finally {
      setSending(null);
      inFlight.current = false;
    }
  };

  if (done) return <ClaimDone claim={done} />;

  const first = problems[0];
  return (
    <View className="gap-5" testID="expenseNew.form">
      <Rise index={0}>
        <SearchableSelect
          label={t("mobile.staff.expenseNew.category")}
          placeholder={t("mobile.staff.expenseNew.categoryPlaceholder")}
          isRequired
          value={categoryId}
          onChange={setCategoryId}
          options={setup.categories.map((c) => ({ value: c.id, label: c.name }))}
        />
      </Rise>

      <Rise index={1}>
        <View className="gap-4">
          <TextField isRequired isInvalid={amountShown}>
            <Label>{t("mobile.staff.expenseNew.amount", { currency })}</Label>
            <Input
              testID="expenseNew.amount"
              value={amountText}
              onChangeText={setAmountText}
              keyboardType="decimal-pad"
              inputMode="decimal"
              autoCorrect={false}
              placeholder="0.00"
              accessibilityLabel={t("mobile.staff.expenseNew.amountA11y", { currency })}
              style={{ fontVariant: ["tabular-nums"] }}
            />
            {amountShown ? (
              <FieldError>{t("mobile.staff.expenseNew.problem.amountFormat")}</FieldError>
            ) : (
              <Text className="font-body text-sm text-muted">
                {t("mobile.staff.expenseNew.amountHint")}
              </Text>
            )}
          </TextField>

          <ChoiceGroup label={t("mobile.staff.expenseNew.vat")}>
            {setup.vatRates.map((r) => (
              <ChoiceChip
                key={r.id}
                testID={`expenseNew.vat.${r.id}`}
                label={
                  r.bps === 0
                    ? t("mobile.staff.expenseNew.vatNone")
                    : t("mobile.staff.expenseNew.vatRate", { rate: bpsLabel(r.bps) })
                }
                selected={vatId === r.id}
                onPress={() => setVatId(r.id)}
              />
            ))}
          </ChoiceGroup>

          {preview ? (
            <Text
              testID="expenseNew.vatPreview"
              className="font-body text-sm text-muted"
              style={{ fontVariant: ["tabular-nums"] }}
            >
              {t("mobile.staff.expenseNew.vatPreview", {
                vat: formatMoney(money(preview.vatMinor, currency)),
                net: formatMoney(money(preview.netMinor, currency)),
              })}
            </Text>
          ) : null}
        </View>
      </Rise>

      <Rise index={2}>
        <View className="gap-4">
          <GoalDateField
            label={t("mobile.staff.expenseNew.date")}
            value={incurredOn}
            onChange={setIncurredOn}
            maximumDate={today}
          />
          {setup.branches.length > 1 ? (
            <SearchableSelect
              label={t("mobile.staff.expenseNew.branch")}
              placeholder={t("mobile.staff.expenseNew.branchPlaceholder")}
              isRequired
              value={branchId}
              onChange={setBranchId}
              options={setup.branches.map((b) => ({ value: b.id, label: b.name }))}
            />
          ) : null}
          <View
            testID="expenseNew.payee"
            accessible
            accessibilityLabel={`${t("mobile.staff.expenseNew.payee")}: ${t("mobile.staff.expenseNew.payeeYou")}`}
            className="min-h-11 justify-center gap-0.5 rounded-md border border-border bg-surface px-3 py-2"
          >
            <Text className="font-body text-xs text-muted">
              {t("mobile.staff.expenseNew.payee")}
            </Text>
            <Text className="font-body-semibold text-base text-foreground">
              {t("mobile.staff.expenseNew.payeeYou")}
            </Text>
          </View>
        </View>
      </Rise>

      <Rise index={3}>
        <View className="gap-4">
          <FormField
            label={t("mobile.staff.expenseNew.description")}
            required
            testID="expenseNew.description"
            value={description}
            onChangeText={setDescription}
            placeholder={t("mobile.staff.expenseNew.descriptionPlaceholder")}
            accessibilityLabel={t("mobile.staff.expenseNew.description")}
            inputClassName="min-h-20"
            inputProps={{ multiline: true, textAlignVertical: "top" }}
          />

          <View testID="expenseNew.receipt">
            <PhotoField
              purpose="document"
              label={t("mobile.staff.expenseNew.receipt")}
              value={scan}
              onChange={setScan}
              hint={t("mobile.staff.expenseNew.receiptHint", {
                amount: formatMoney(money(setup.policy.receiptRequiredOverMinor, currency)),
              })}
            />
          </View>
        </View>
      </Rise>

      {!online ? (
        <Callout
          testID="expenseNew.offline"
          tone="warning"
          title={t("mobile.staff.expenseNew.offline")}
        >
          {t("mobile.staff.expenseNew.offlineBody")}
        </Callout>
      ) : null}

      {error ? (
        <Callout testID="expenseNew.error" tone="danger" role="alert" title={error.title}>
          {error.body}
        </Callout>
      ) : null}

      <View className="gap-2">
        <Button
          testID="expenseNew.submit"
          size="lg"
          isDisabled={!ready}
          onPress={() => void send()}
          accessibilityLabel={t("mobile.staff.expenseNew.submit")}
          accessibilityHint={first && online ? t(PROBLEM_TEXT[first]) : undefined}
        >
          {pending ? <ButtonSpinner /> : null}
          <Button.Label className="font-body-semibold">
            {sending === "upload"
              ? t("mobile.staff.expenseNew.uploading")
              : pending
                ? t("mobile.staff.expenseNew.sending")
                : t("mobile.staff.expenseNew.submit")}
          </Button.Label>
        </Button>
        {first && !pending ? (
          <Text testID="expenseNew.why" className="text-center font-body text-sm text-muted">
            {t(PROBLEM_TEXT[first])}
          </Text>
        ) : null}
      </View>
    </View>
  );
}

/** The settled state once the server accepted: its own figures, never ours. */
function ClaimDone({ claim }: { claim: ExpenseView }) {
  const { t } = useI18n();
  const rows: [string, string][] = [
    [t("mobile.staff.expense.net"), formatMoney(claim.net)],
    [t("mobile.staff.expense.vat", { rate: bpsLabel(claim.vatRateBps) }), formatMoney(claim.vat)],
    [t("mobile.staff.expenseNew.doneTotal"), formatMoney(claim.total)],
  ];
  return (
    <View testID="expenseNew.done" className="items-center gap-5 py-4">
      <SuccessTick size={72} label={t("mobile.staff.expenseNew.doneTitle")} />
      <View className="items-center gap-1">
        <Text accessibilityRole="header" className="font-heading-semibold text-xl text-foreground">
          {t("mobile.staff.expenseNew.doneTitle")}
        </Text>
        <Text className="text-center font-body text-sm text-muted">
          {t("mobile.staff.expenseNew.doneBody", { number: claim.number })}
        </Text>
      </View>
      <View className="w-full gap-2 rounded-md border border-border bg-surface p-4">
        {rows.map(([label, value]) => (
          <View
            key={label}
            accessible
            accessibilityLabel={`${label}: ${value}`}
            className="flex-row items-center justify-between gap-3"
          >
            <Text className="font-body text-sm text-muted">{label}</Text>
            <Text
              className="font-body-semibold text-base text-foreground"
              style={{ fontVariant: ["tabular-nums"] }}
            >
              {value}
            </Text>
          </View>
        ))}
      </View>
      <Button
        testID="expenseNew.doneButton"
        size="lg"
        className="self-stretch"
        onPress={() => router.back()}
        accessibilityLabel={t("mobile.staff.expenseNew.done")}
      >
        <Button.Label className="font-body-semibold">
          {t("mobile.staff.expenseNew.done")}
        </Button.Label>
      </Button>
    </View>
  );
}
