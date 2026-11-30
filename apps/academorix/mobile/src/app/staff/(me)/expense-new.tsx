import {
  isApiError,
  newIdempotencyKey,
  type ExpenseView,
  type FileRef as UploadedFile,
} from "@academorix/api";
import { useFileUpload, useFinanceSetup, useSubmitExpense } from "@academorix/api/react";
import { formatMoney, money } from "@academorix/domain";
import { useScopeLabel } from "@academorix/tenancy";
import * as Haptics from "@/src/functions/haptics.function";
import { router, Stack } from "expo-router";
import { Button } from "heroui-native";
import { ReceiptText, ShieldAlert } from "lucide-react-native";
import { useEffect, useRef, useState } from "react";
import { Text, View } from "react-native";

import { GoalDateField } from "@/src/components/goals/goal-date-field";
import { ChoiceChip, ChoiceGroup } from "@/src/components/commerce/choice-chip";
import { Callout } from "@/src/components/safety/callout";
import { PhotoField } from "@/src/components/shared/photo-field";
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
  receiptToDiscard,
  rememberExpenseAttempt,
  vatPreview,
  type ExpenseProblem,
} from "@/src/components/staff/expense-new-model";
import { afterOutcome, attemptFor, outcomeOfError } from "@/src/components/shop/checkout-attempt";
import { ButtonSpinner } from "@/src/components/ui/button-spinner";
import { Empty } from "@/src/components/ui/empty";
import { FormScreen } from "@/src/components/ui/form-screen";
import { Rise } from "@/src/components/ui/rise";
import { QueryState } from "@/src/components/ui/screen";
import { SearchableSelect } from "@/src/components/ui/searchable-select";
import { SheetHeader } from "@/src/components/ui/sheet-header";
import { SuccessTick } from "@/src/components/ui/success-tick";
import { useIsOnline } from "@/src/functions/connectivity.function";
import { useI18n } from "@/src/components/i18n/i18n";
import { discardLocal } from "@/src/functions/media.function";
import type { AcademorixMessageKey } from "@/src/types/message.type";
import { useSignedIn } from "@/src/components/session/session";
import { uploadSourceFromUri } from "@/src/functions/upload-source.function";
import { FormField } from "@/src/components/ui/form-field";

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

const PROBLEM_TEXT: Record<Exclude<ExpenseProblem, "branch">, AcademorixMessageKey> = {
  category: "mobile.staff.expenseNew.problem.category",
  amount: "mobile.staff.expenseNew.problem.amount",
  vat: "mobile.staff.expenseNew.problem.vat",
  date: "mobile.staff.expenseNew.problem.date",
  dateFuture: "mobile.staff.expenseNew.problem.dateFuture",
  description: "mobile.staff.expenseNew.problem.description",
  receipt: "mobile.staff.expenseNew.problem.receipt",
};

/** The academy's own word for the scope level the claim is booked to (rule 10, never hard-coded). */
function useLevelWord() {
  const scopeLabel = useScopeLabel();
  return scopeLabel("branch");
}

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
      <FormScreen
        body="screen"
        background
        testID="expenseNew.root"
        onRefresh={() => setup.refetch()}
        contentClassName="pt-4"
      >
        <SheetHeader
          title={t("mobile.staff.expenseNew.title")}
          subtitle={t("mobile.staff.expenseNew.subtitle")}
        />
        <QueryState query={setup} title={t("mobile.queryState.title.claim")}>
          {(s) => <ClaimGate setup={s} />}
        </QueryState>
      </FormScreen>
    </>
  );
}

type Setup = NonNullable<ReturnType<typeof useFinanceSetup>["data"]>;

/** The states that stop the form before it starts: no permission, no profile, nothing to pick. */
function ClaimGate({ setup }: { setup: Setup }) {
  const { t } = useI18n();
  const levelWord = useLevelWord();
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
        description={t("mobile.staff.expenseNew.noSetupBodyLevel", {
          level: levelWord.toLocaleLowerCase(),
        })}
      />
    );
  return <ClaimForm setup={setup} staffId={me.staffId} />;
}

function ClaimForm({ setup, staffId }: { setup: Setup; staffId: string }) {
  const { t } = useI18n();
  const levelWord = useLevelWord();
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
  // The receipt photo's copy on the phone never outlives the sheet: removed when the claim is sent
  // (below) and when the sheet goes away without one (F43).
  const scanRef = useRef<string | null>(null);
  const sentRef = useRef(false);
  useEffect(() => {
    scanRef.current = scan;
  }, [scan]);
  useEffect(() => () => discardLocal(receiptToDiscard(scanRef.current, sentRef.current)), []);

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
    // True once the claim itself is on its way: only then may it exist without an answer.
    let claimSent = false;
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
      claimSent = true;
      try {
        const view = await submit.mutateAsync({ ...req, idempotencyKey: next.key });
        rememberExpenseAttempt(afterOutcome(next, "placed"));
        sentRef.current = true;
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
        // (A failed receipt upload is before any claim: nothing may exist, so no such note.)
        body:
          claimSent && outcomeOfError(e) === "unknown"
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
  const problemText = first
    ? first === "branch"
      ? t("mobile.staff.expenseNew.problem.level", { level: levelWord })
      : t(PROBLEM_TEXT[first])
    : undefined;
  return (
    // Inert while the receipt uploads and the claim goes out: what is sent is what the fields held at
    // the press, so nothing can be changed (or a photo swapped) underneath it.
    <View className="gap-5" testID="expenseNew.form" pointerEvents={pending ? "none" : "auto"}>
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
          <FormField
            required
            label={t("mobile.staff.expenseNew.amount", { currency })}
            testID="expenseNew.amount"
            value={amountText}
            onChangeText={setAmountText}
            placeholder="0.00"
            accessibilityLabel={t("mobile.staff.expenseNew.amountA11y", { currency })}
            invalid={amountShown}
            error={amountShown ? t("mobile.staff.expenseNew.problem.amountFormat") : null}
            description={t("mobile.staff.expenseNew.amountHint")}
            replaceDescription
            inputProps={{
              keyboardType: "decimal-pad",
              inputMode: "decimal",
              autoCorrect: false,
              style: { fontVariant: ["tabular-nums"] },
            }}
          />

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
              label={levelWord}
              placeholder={t("mobile.staff.expenseNew.levelPlaceholder", { level: levelWord })}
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
            placeholder={t("mobile.staff.expenseNew.descriptionExample")}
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
          accessibilityHint={first && online ? problemText : undefined}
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
            {problemText}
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
