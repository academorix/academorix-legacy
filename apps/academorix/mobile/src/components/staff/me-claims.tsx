import type { ExpenseView } from "@academorix/api";
import { useExpenses } from "@academorix/api/react";
import { formatMoney, type ExpenseStatus } from "@academorix/domain";
import { useCan } from "@academorix/tenancy";
import { router } from "expo-router";
import { Button, LinkButton } from "heroui-native";
import { Plus, ReceiptText } from "lucide-react-native";
import { Text, View } from "react-native";

import { meClaimsScope, meClaimsView, ownClaims } from "@/src/components/staff/me-claims-model";
import { Empty } from "@/src/components/ui/empty";
import { ERROR_COPY, errorKind } from "@/src/components/ui/error-kind";
import { Notice } from "@/src/components/ui/notice";
import { Icon } from "@/src/components/ui/icon";
import { Pill, type Tone } from "@/src/components/ui/pill";
import { Rise } from "@/src/components/ui/rise";
import { Section } from "@/src/components/ui/section";
import { StatTile } from "@/src/components/ui/stat-tile";
import { StripeRow } from "@/src/components/ui/stripe-row";
import { useIsOnline } from "@/src/functions/connectivity.function";
import { shortDate } from "@/src/functions/format.function";
import { CLAIMS_READ_CAP, ME_CLAIMS_SHOWN } from "@/src/constants/interface-constants.constant";
import { useI18n } from "@/src/components/i18n/i18n";
import { memberText } from "@/src/functions/member-text.function";
import type { AcademorixMessageKey } from "@/src/types/message.type";
import { useModuleOn } from "@/src/functions/modules.function";
import { useSignedIn } from "@/src/components/session/session";

const STATUS_LABEL: Record<ExpenseStatus, AcademorixMessageKey> = {
  submitted: "console.staff.expenses.status.submitted",
  approved: "console.staff.expenses.status.approved",
  rejected: "console.staff.expenses.status.rejected",
  paid: "console.staff.expenses.status.paid",
};
const STATUS_TONE: Record<ExpenseStatus, Tone> = {
  submitted: "neutral",
  approved: "info",
  rejected: "danger",
  paid: "success",
};

/**
 * "Your expense claims" (board MobileStaffMe frame 16): three counted tiles (submitted, approved,
 * paid) over the latest claims, each a row with its reference and date, the amount (integer minor
 * units through `formatMoney`, never animated), its status as a word and, for a rejected claim,
 * the reason the approver gave. Props-driven: `claims` are the member's own, already picked.
 * A claim opens nowhere on the phone: the approval sheet is for the approver.
 */
export function MeClaims({
  claims,
  index = 0,
  onNew,
}: {
  claims: readonly ExpenseView[];
  /** Position in the screen's arrival order. */
  index?: number;
  /** Opens "New expense claim"; given only where the member may submit one. */
  onNew?: () => void;
}) {
  const { t } = useI18n();
  // With claims listed the button sits under them; the empty state carries its own action.
  const newClaim = onNew ? (
    <Button
      testID="staffMe.claims.new"
      variant="secondary"
      onPress={onNew}
      accessibilityLabel={t("mobile.staff.me.claims.newA11y")}
    >
      <Icon as={Plus} size={16} />
      <Button.Label className="font-body-semibold">{t("mobile.staff.me.claims.new")}</Button.Label>
    </Button>
  ) : null;
  const count = (s: ExpenseStatus) => claims.filter((c) => c.status === s).length;
  const latest = [...claims]
    .sort((a, b) => (a.submittedAt < b.submittedAt ? 1 : a.submittedAt > b.submittedAt ? -1 : 0))
    .slice(0, ME_CLAIMS_SHOWN);
  return (
    <Rise index={index}>
      <Section title={t("mobile.staff.me.claims.title")}>
        {claims.length === 0 ? (
          <Empty
            testID="staffMe.claims.empty"
            compact
            icon={ReceiptText}
            title={t("mobile.staff.me.claims.empty")}
            description={t("mobile.staff.me.claims.emptyBody")}
            {...(onNew
              ? {
                  actionLabel: t("mobile.staff.me.claims.new"),
                  onAction: onNew,
                  actionTestID: "staffMe.claims.new",
                }
              : {})}
          />
        ) : (
          <View className="gap-3" testID="staffMe.claims">
            <View className="flex-row gap-3">
              <StatTile
                testID="staffMe.claims.submitted"
                valueTestID="staffMe.claims.submitted.count"
                label={t(STATUS_LABEL.submitted)}
                value={count("submitted")}
                count
                className="min-h-11 gap-1 rounded-lg p-3"
                labelLines={2}
              />
              <StatTile
                testID="staffMe.claims.approved"
                valueTestID="staffMe.claims.approved.count"
                label={t(STATUS_LABEL.approved)}
                value={count("approved")}
                count
                className="min-h-11 gap-1 rounded-lg p-3"
                labelLines={2}
              />
              <StatTile
                testID="staffMe.claims.paid"
                valueTestID="staffMe.claims.paid.count"
                label={t(STATUS_LABEL.paid)}
                value={count("paid")}
                count
                className="min-h-11 gap-1 rounded-lg p-3"
                labelLines={2}
              />
            </View>
            {claims.length >= CLAIMS_READ_CAP ? (
              <Text testID="staffMe.claims.capped" className="px-1 font-body text-xs text-muted">
                {t("mobile.staff.me.claims.capped", { count: CLAIMS_READ_CAP })}
              </Text>
            ) : null}
            {latest.map((c) => (
              <StripeRow
                key={c.id}
                testID={`staffMe.claims.row.${c.id}`}
                title={memberText(c.description)}
                subtitle={`${c.number} · ${shortDate(c.incurredOn)}`}
                accessibilityLabel={t("mobile.staff.me.claims.rowLabel", {
                  description: c.description,
                  amount: formatMoney(c.total),
                  status: t(STATUS_LABEL[c.status]),
                })}
                trailing={
                  <View className="items-end gap-1">
                    <Text
                      className="font-body-semibold text-base text-foreground"
                      style={{ fontVariant: ["tabular-nums"] }}
                    >
                      {formatMoney(c.total)}
                    </Text>
                    <Pill label={t(STATUS_LABEL[c.status])} tone={STATUS_TONE[c.status]} />
                  </View>
                }
              >
                {c.status === "rejected" && c.decisionNote ? (
                  <Text className="font-body text-sm text-muted">
                    {t("mobile.staff.me.claims.note", { note: memberText(c.decisionNote) })}
                  </Text>
                ) : null}
              </StripeRow>
            ))}
            {newClaim}
          </View>
        )}
      </Section>
    </Rise>
  );
}

/**
 * The claims on the Me tab: the expenses read (`useExpenses`) when the server scopes it to the
 * caller (`expenses.submit` without `expenses.view`, and the `expenses` module on). Never narrowed
 * by name. Hidden when the module is off, the member may not submit, or their read is academy-wide
 * (the contract has no "mine" marker yet).
 */
export function MeClaimsCard({ index }: { index?: number }) {
  const { t } = useI18n();
  const { me } = useSignedIn();
  const moduleOn = useModuleOn("expenses");
  // Whose claims these are is the server's call, never a name match: only a read the server limits
  // to the caller (`expenses.submit` without `expenses.view`) is shown (me-claims-model.ts).
  // Both read at ANY scope, as the server decides (MV7): never from the active scope alone.
  const canView = useCan("expenses.view", null);
  const canSubmit = useCan("expenses.submit", null);
  const scope = meClaimsScope({ canView, canSubmit, moduleOn });
  const allowed = scope === "own";
  const q = useExpenses(undefined, allowed);
  const online = useIsOnline();
  const view = meClaimsView(scope, q, online);
  // An optional block: nothing while it loads or when the module is off or the read was refused
  // (F41), never a full-screen state in the middle of Me. A real failure says so in a small notice
  // (an empty list would read as "no claims").
  if (view === "hidden" || view === "pending") return null;
  if (view === "error") {
    const copy = ERROR_COPY[errorKind(q.error, online)];
    return (
      <Rise index={index ?? 0}>
        <Section title={t("mobile.staff.me.claims.title")}>
          <Notice
            testID="staffMe.claims.error"
            tone="danger"
            compact
            title={t("mobile.notifications.state.claimsFailedTitle")}
            action={
              copy.action === "retry" ? (
                <LinkButton
                  size="sm"
                  testID="staffMe.claims.retry"
                  accessibilityLabel={t("mobile.queryState.retry")}
                  onPress={() => void q.refetch()}
                  className="h-auto min-h-11 px-0"
                >
                  <LinkButton.Label className="font-body-semibold text-sm text-link">
                    {t("mobile.queryState.retry")}
                  </LinkButton.Label>
                </LinkButton>
              ) : undefined
            }
          >
            {t(copy.descriptionKey)}
          </Notice>
        </Section>
      </Rise>
    );
  }
  if (!q.data) return null;
  return (
    <MeClaims
      claims={ownClaims(q.data, scope)}
      {...(index !== undefined ? { index } : {})}
      // The server's grant (`expenses.submit`) and the member's staff profile (the payee) decide.
      {...(canSubmit && me.staffId ? { onNew: () => router.push("/staff/expense-new") } : {})}
    />
  );
}
