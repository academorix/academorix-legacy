import type { VisitChecklist, VisitReport } from "@academorix/oversight-api";
import { CircleCheck, Clock, Minus, TriangleExclamation } from "@gravity-ui/icons";

import { StatusChip } from "@/components/kit-console/status-chip";
import { factKey, handshakeFactsOf } from "@/functions/handshake.function";
import { useI18n } from "@/components/i18n/i18n";

/*
 * The handshake as facts of a visit, on its page and in its report: confirmed at the start, at the close, refused,
 * skipped or not done, each a shape and a word. Never a judgement of the academy: a refusal or a skip is said in
 * the same quiet tone as "not done" (the contract keeps the reason and the record; the visit went on). The times
 * of the two handshakes are the academy's own screen's (`getVisitReceipt`); the visit read the officials have
 * carries the state only, so no time is drawn here that the read does not hold.
 */

export function HandshakeFacts({
  handshake,
  report,
}: {
  handshake: VisitChecklist["handshake"] | undefined;
  /** The visit's report once closed: the receipt and how strong the proof behind it is. */
  report?: Pick<VisitReport, "receipt" | "assurance"> | undefined;
}) {
  const { t, td } = useI18n();
  const facts = handshakeFactsOf(handshake);
  if (facts.length === 0 && !report?.receipt) return null;
  return (
    <section aria-label={t("oversight.handshake.facts.title")} className="space-y-2">
      <h3 className="font-semibold">{t("oversight.handshake.facts.title")}</h3>
      <ul className="flex flex-wrap gap-2">
        {facts.map((fact) => (
          <li key={fact.phase}>
            <StatusChip
              icon={
                fact.state === "confirmed"
                  ? CircleCheck
                  : fact.state === "not_started"
                    ? Clock
                    : Minus
              }
              label={td(factKey(fact), "")}
              tone={fact.state === "confirmed" ? "success" : "default"}
            />
          </li>
        ))}
      </ul>
      {report?.receipt ? (
        <p className="text-sm">{t(`oversight.handshake.facts.receipt.${report.receipt}`)}</p>
      ) : null}
      {report?.assurance === "hand_phone" ? (
        <StatusChip
          icon={TriangleExclamation}
          label={t("oversight.handshake.facts.handPhone")}
          tone="warning"
        />
      ) : null}
    </section>
  );
}
