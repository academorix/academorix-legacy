import type {
  AcademyPage,
  AcademyStaffMember,
  AcademyStaffView,
  CredentialKey,
  StaffCredential,
} from "@academorix/oversight-api";
import { useAcademyStaff } from "@academorix/oversight-api/react";
import { CircleCheck, CircleDashed, CircleMinus, Clock } from "@gravity-ui/icons";

import { CredentialChip } from "@/components/academy-kit/academy-kit";
import { Ltr } from "@/components/case-kit/case-kit";
import { SummaryTable, type SummaryColumn } from "@/components/kit-console/summary-table";
import { KpiTile, KpiTiles } from "@/components/kpi/kpi";
import { PersonAvatar, QueryState, usePrivacyText } from "@/components/kit/kit";
import { StatusChip } from "@/components/kit-console/status-chip";
import { Notice } from "@/components/notice/notice";
import { useFmt } from "@/functions/format.function";
import { useI18n } from "@/components/i18n/i18n";

/*
 * People (design canvas, board CcAcademyPeople): the adults an academy named for the coach
 * register, each credential as a status with its dates and the last characters of a reference.
 * The result of a check stays with the academy. No athlete appears here.
 */

const CREDENTIALS: readonly CredentialKey[] = [
  "background_check",
  "coaching_licence",
  "first_aid",
  "safeguarding_training",
];

function Credential({ credential: c }: { credential: StaffCredential }) {
  const { t } = useI18n();
  const { date } = useFmt();
  return (
    <span className="flex flex-col items-start gap-0.5">
      <CredentialChip status={c.status} />
      {c.date ? (
        <span className="text-xs whitespace-nowrap text-muted">
          {c.status === "expired"
            ? date(c.date)
            : t("oversight.licence.validTo", { date: date(c.date) })}
        </span>
      ) : null}
      {c.sentOn ? (
        <span className="text-xs whitespace-nowrap text-muted">
          {t("oversight.requirementDetail.sent_on", { date: date(c.sentOn) })}
        </span>
      ) : null}
      {c.maskedReference ? (
        <span className="text-xs whitespace-nowrap text-muted">
          {t("oversight.people.refEnding")} <Ltr>{c.maskedReference}</Ltr>
        </span>
      ) : null}
    </span>
  );
}

const REGISTER = {
  registered: { tone: "success", icon: CircleCheck },
  grace: { tone: "warning", icon: Clock },
  not_registered: { tone: "danger", icon: CircleMinus },
  not_required: { tone: "default", icon: CircleDashed },
} as const;

function useColumns(page: AcademyPage): SummaryColumn<AcademyStaffMember>[] {
  const { t, td, text } = useI18n();
  const { date } = useFmt();
  const branch = (id: string | undefined) => {
    const b = page.branches.find((x) => x.id === id);
    return b ? text(b.name) : "";
  };
  return [
    {
      id: "member",
      header: t("oversight.people.col.member"),
      cell: (m) => (
        <span className="flex min-w-44 items-center gap-2.5">
          <PersonAvatar person={m} />
          <span className="min-w-0">
            <span className="block font-semibold">{text(m.name)}</span>
            <span className="block text-xs font-normal text-muted">
              {[
                td(`oversight.staffRole.${m.roleKey}`, m.roleKey),
                m.joinedOn ? t("oversight.people.joined", { date: date(m.joinedOn) }) : "",
              ]
                .filter(Boolean)
                .join(" · ")}
            </span>
            {m.branchId ? (
              <span className="block text-xs font-normal text-muted">{branch(m.branchId)}</span>
            ) : null}
          </span>
        </span>
      ),
    },
    ...CREDENTIALS.map((key): SummaryColumn<AcademyStaffMember> => ({
      id: key,
      header: t(`oversight.credential.${key}`),
      cell: (m) => <Credential credential={m.credentials[key]} />,
    })),
    {
      id: "register",
      header: t("oversight.people.col.register"),
      cell: (m) => {
        const r = m.coachRegister;
        return (
          <span className="flex flex-col items-start gap-0.5">
            <StatusChip
              icon={REGISTER[r.status].icon}
              label={t(`oversight.coachRegister.${r.status}`)}
              tone={REGISTER[r.status].tone}
            />
            <span className="text-xs whitespace-nowrap text-muted">
              {[
                r.checkedOn ? t("oversight.people.checkedOn", { date: date(r.checkedOn) }) : "",
                r.graceTo ? t("oversight.people.graceTo", { date: date(r.graceTo) }) : "",
                r.appliedOn ? t("oversight.people.appliedOn", { date: date(r.appliedOn) }) : "",
              ]
                .filter(Boolean)
                .join(" · ")}
            </span>
          </span>
        );
      },
    },
  ];
}

function Staff({ view, page }: { view: AcademyStaffView; page: AcademyPage }) {
  const { t } = useI18n();
  const { n, date } = useFmt();
  const columns = useColumns(page);
  const words = usePrivacyText();
  const s = view.summary;
  return (
    <div className="space-y-4">
      <Notice kind="info" role="note" title={t("oversight.people.intro")} />
      <KpiTiles label={t("oversight.academy.tab.people")}>
        <KpiTile
          hint={t("oversight.people.staffHint")}
          label={t("oversight.drawer.staff")}
          value={n(s.total)}
        />
        <KpiTile
          hint={words.rate(s.verifiedShare)}
          label={t("oversight.people.verified")}
          value={n(s.fullyVerified)}
        />
        <KpiTile
          hint={t("oversight.register.figureHint.expiring", { detail: 0 })}
          label={t("oversight.register.figure.expiring")}
          value={n(s.expiring)}
        />
        <KpiTile
          hint={t("oversight.people.notVerifiedHint")}
          label={t("oversight.people.notVerified")}
          value={n(s.notVerified)}
        />
        <KpiTile
          hint={t("oversight.people.graceHint", { grace: s.inGrace })}
          label={t("oversight.people.onRegister")}
          value={t("oversight.people.onRegisterValue", {
            on: n(s.onCoachRegister),
            coaches: n(s.coaches),
          })}
        />
      </KpiTiles>
      <p className="text-sm text-muted">
        {t("oversight.people.checked", { date: date(view.registerCheckedOn) })}
      </p>
      {view.items.length ? (
        <>
          <SummaryTable
            caption={t("oversight.academy.tab.people")}
            columns={columns}
            getRowId={(m) => m.id}
            minWidth={1000}
            rows={view.items}
          />
          <p className="text-sm text-muted">
            {t("oversight.people.listed", { shown: n(view.items.length), total: n(view.total) })}
          </p>
        </>
      ) : (
        <p className="text-sm text-muted">{t("oversight.people.empty")}</p>
      )}
    </div>
  );
}

export function PeopleTab({ page }: { page: AcademyPage }) {
  const staff = useAcademyStaff(page.academy.id);
  return (
    <QueryState query={staff} rows={8}>
      {(view) => <Staff page={page} view={view} />}
    </QueryState>
  );
}
