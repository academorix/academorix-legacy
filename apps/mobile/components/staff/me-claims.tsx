import type { ExpenseView } from "@academorix/api";
import { useExpenses } from "@academorix/api/react";
import { formatMoney, type ExpenseStatus } from "@academorix/domain";
import { useCan } from "@academorix/tenancy";
import { router } from "expo-router";
import { Button } from "heroui-native";
import { Plus, ReceiptText } from "lucide-react-native";
import { Text, View } from "react-native";

import { CountUp } from "@/components/ui/count-up";
import { Empty } from "@/components/ui/empty";
import { Icon } from "@/components/ui/icon";
import { Pill, type Tone } from "@/components/ui/pill";
import { Rise } from "@/components/ui/rise";
import { Section } from "@/components/ui/section";
import { StripeRow } from "@/components/ui/stripe-row";
import { shortDate } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import type { AcademorixMessageKey } from "@/lib/message";
import { useModuleOn } from "@/lib/modules";
import { useSignedIn } from "@/lib/session";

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

/** How many claim rows the Me tab shows; the rest wait in the console. */
const SHOWN = 3;

/** The claims a name belongs to: the server names who submitted a claim, not their id (see serverGaps). */
export function claimsOf(rows: readonly ExpenseView[], fullName: string): readonly ExpenseView[] {
  const mine = fullName.trim().toLowerCase();
  if (!mine) return [];
  return rows.filter((r) => r.submittedByName.trim().toLowerCase() === mine);
}

function Tile({ testID, label, count }: { testID: string; label: string; count: number }) {
  return (
    <View
      testID={testID}
      accessible
      accessibilityLabel={`${count} ${label}`}
      className="min-h-11 flex-1 gap-1 rounded-lg border border-border bg-surface p-3"
    >
      <CountUp value={count} className="text-3xl leading-9" testID={`${testID}.count`} />
      <Text numberOfLines={2} className="font-body text-xs text-muted">
        {label}
      </Text>
    </View>
  );
}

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
    .slice(0, SHOWN);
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
              <Tile
                testID="staffMe.claims.submitted"
                label={t(STATUS_LABEL.submitted)}
                count={count("submitted")}
              />
              <Tile
                testID="staffMe.claims.approved"
                label={t(STATUS_LABEL.approved)}
                count={count("approved")}
              />
              <Tile
                testID="staffMe.claims.paid"
                label={t(STATUS_LABEL.paid)}
                count={count("paid")}
              />
            </View>
            {latest.map((c) => (
              <StripeRow
                key={c.id}
                testID={`staffMe.claims.row.${c.id}`}
                title={c.description}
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
                    {t("mobile.staff.me.claims.note", { note: c.decisionNote })}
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
 * The claims on the Me tab: the academy's expenses read (`useExpenses`, needs `expenses.view` and
 * the `expenses` module), narrowed to the ones the signed-in member submitted. Hidden when the
 * module is off or the server's grant says the member may not read expenses.
 */
export function MeClaimsCard({ index }: { index?: number }) {
  const { me } = useSignedIn();
  const moduleOn = useModuleOn("expenses");
  // The server returns only the caller's own claims to a holder of `expenses.submit` alone, and the
  // academy's (scoped) claims to `expenses.view`: either may see this block.
  const canView = useCan("expenses.view");
  const canSubmit = useCan("expenses.submit");
  const allowed = (canView || canSubmit) && moduleOn;
  const q = useExpenses(undefined, allowed);
  if (!allowed) return null;
  // An optional block: nothing while it loads, offline or failed, never a full-screen state in the middle of Me.
  if (!q.data) return null;
  const name = `${me.user.firstName} ${me.user.lastName}`;
  return (
    <MeClaims
      claims={claimsOf(q.data, name)}
      {...(index !== undefined ? { index } : {})}
      // The server's grant (`expenses.submit`) and the member's staff profile (the payee) decide.
      {...(canSubmit && me.staffId ? { onNew: () => router.push("/staff/expense-new") } : {})}
    />
  );
}
