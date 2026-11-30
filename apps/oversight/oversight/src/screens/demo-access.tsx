import { isApiError, type BetaAccess } from "@academorix/oversight-api";
import { useRedeemBetaCode } from "@academorix/oversight-api/react";
import { ArrowRightToSquare } from "@gravity-ui/icons";
import { Button } from "@heroui/react";
import { useState } from "react";
import { useNavigate } from "react-router";

import { AccessFrame, WithAccess } from "@/components/access-frame/access-frame";
import { CodeField, type CodeState } from "@/components/code-field/code-field";
import { ChoiceCards } from "@/components/fields/fields";
import { Notice } from "@/components/notice/notice";
import { ActionLink } from "@/components/pressable/pressable";
import { codeCells, withSeparators } from "@/functions/code.function";
import { useFmt } from "@/functions/format.function";
import { useI18n } from "@/components/i18n/i18n";
import { notify } from "@/components/notify/notify";

/*
 * The demo host's page (design canvas, board CcBetaAccess), demo builds only: the invitation code opens the
 * demo as one of four sample officials. The gate is a demo flag, off until the demo menu switches it on (the
 * Gate shows this page in place of the sign-in while it is locked). A production build has no route to it and
 * does not contain it (`app.tsx` loads it behind `isDemo`).
 */

/** The demo host: open the demo with the invitation's code, as one sample official. */
export function DemoAccessScreen() {
  return <WithAccess>{(access) => <DemoHost access={access} />}</WithAccess>;
}

function DemoHost({ access }: { access: BetaAccess }) {
  const { t, td, text } = useI18n();
  const { date } = useFmt();
  const redeem = useRedeemBetaCode();
  const navigate = useNavigate();
  const [officialId, setOfficialId] = useState<string>(access.officials[0]?.id ?? "");
  const [cells, setCells] = useState(codeCells(access.demo.codeMask));
  const [codeState, setCodeState] = useState<CodeState>("idle");
  const [attempt, setAttempt] = useState(0);
  const chosen = access.officials.find((o) => o.id === officialId) ?? access.officials[0];

  const open = () => {
    setCodeState("idle");
    redeem.mutate(
      { code: withSeparators(access.demo.codeMask, cells), officialId },
      {
        onSuccess: () => {
          // The cells lift one after the other, then the demo opens (at once under reduced motion).
          setCodeState("success");
          const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
          window.setTimeout(() => void navigate("/"), still ? 0 : 900);
        },
        onError: (error) => {
          if (isApiError(error, "permission_denied")) {
            setCodeState("wrong");
            setAttempt((n) => n + 1);
          } else notify.error(t("oversight.state.error.title"));
        },
      },
    );
  };

  return (
    <AccessFrame access={access} host="demo">
      <div className="space-y-2">
        <p className="text-sm font-semibold text-muted">
          {t("oversight.demo.access.kicker", { resets: access.demo.resetsAt })}
        </p>
        <h1 className="type-page-title">{t("oversight.demo.access.title")}</h1>
        <p className="text-muted">
          {t("oversight.demo.access.body", { count: access.demo.academies })}
        </p>
      </div>

      <ChoiceCards
        label={t("oversight.demo.access.seeAs")}
        options={access.officials.map((o) => ({
          id: o.id,
          label: t("oversight.demo.access.official", {
            name: text(o.name),
            role: td(`oversight.role.${o.role}`, o.role),
          }),
          description: td(`oversight.demo.access.reach.${o.role}`, ""),
        }))}
        value={officialId}
        onChange={setOfficialId}
      />

      <CodeField
        attempt={attempt}
        description={t("oversight.demo.access.codeHint", { date: date(access.demo.validTo) })}
        errorMessage={t("oversight.demo.access.codeRefused")}
        format={access.demo.codeMask}
        label={t("oversight.demo.access.code")}
        state={codeState}
        value={cells}
        onChange={(next) => {
          setCells(next);
          setCodeState("idle");
        }}
      />

      <Button fullWidth isPending={redeem.isPending} size="lg" variant="primary" onPress={open}>
        <ArrowRightToSquare aria-hidden className="size-4 rtl:-scale-x-100" />
        {t("oversight.demo.access.open", { name: chosen ? text(chosen.name) : "" })}
      </Button>

      <section
        aria-labelledby="beta-no-access"
        className="space-y-1 border-t border-separator pt-4"
      >
        <h2 className="text-sm font-semibold" id="beta-no-access">
          {t("oversight.demo.access.notYet")}
        </h2>
        <p className="text-sm text-muted">{t("oversight.demo.access.notYetBody")}</p>
        <ActionLink href="/request-access">{t("oversight.requestAccess.request.link")}</ActionLink>
      </section>
      <Notice title={t("oversight.demo.access.sample", { resets: access.demo.resetsAt })} />
    </AccessFrame>
  );
}
