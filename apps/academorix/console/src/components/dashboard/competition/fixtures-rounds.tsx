import { notify } from "@/components/platform";
import type { CompetitionDetail, FixtureView } from "@academorix/api";
import { useAddCompetitionEntry, useWithdrawCompetitionEntry } from "@academorix/api/react";
import { Plus } from "@gravity-ui/icons";
import { Button, Chip, Description, Input, Label, TextField } from "@heroui/react";
import { useState } from "react";
import { Link } from "react-router";

import { ConfirmDialog } from "../crud/confirm-dialog";
import { useT } from "@/components/i18n/i18n";
import { OutcomeChip, Side, whenLabel } from "./fixtures-kit";

/** Entries; managers add one to a running league / tournament / gala, or withdraw one. */
export function Entries({ d }: { d: CompetitionDetail }) {
  const t = useT();
  const c = d.competition;
  const add = useAddCompetitionEntry();
  const withdraw = useWithdrawCompetitionEntry();
  const [name, setName] = useState("");
  const [leaving, setLeaving] = useState<CompetitionDetail["entries"][number] | null>(null);
  const editable = c.canManage && c.status === "active" && c.format !== "cup";
  const submit = async () => {
    try {
      await add.mutateAsync({ id: c.id, name: name.trim(), teamId: null });
      setName("");
      notify.success(t("console.rest.competition.entryAdded"));
    } catch (e) {
      notify.apiError(e);
    }
  };
  return (
    <div className="space-y-4">
      <ul className="divide-y divide-separator">
        {d.entries.map((e) => (
          <li key={e.id} className="flex items-center gap-2 py-2 type-small">
            <span className="w-6 text-muted tabular-nums">{e.seed}</span>
            <span className="min-w-0 flex-1">
              <Side name={e.name} ours={e.ours} withdrawn={e.withdrawn} />
            </span>
            {e.ours ? (
              <Chip color="accent" size="sm" variant="soft">
                <Chip.Label>{t("console.rest.competition.ourTeam")}</Chip.Label>
              </Chip>
            ) : null}
            {editable && !e.withdrawn ? (
              <Button size="sm" variant="ghost" onPress={() => setLeaving(e)}>
                {t("console.rest.competition.withdraw")}
              </Button>
            ) : null}
          </li>
        ))}
      </ul>
      {editable ? (
        <form
          className="flex flex-wrap items-end gap-2"
          onSubmit={(ev) => {
            ev.preventDefault();
            if (name.trim()) void submit();
          }}
        >
          <TextField className="min-w-0 flex-1" value={name} onChange={setName}>
            <Label>{t("console.rest.competition.entryName")}</Label>
            <Input />
            <Description>{t("console.rest.competition.addEntryHint")}</Description>
          </TextField>
          <Button
            isDisabled={!name.trim()}
            isPending={add.isPending}
            type="submit"
            variant="secondary"
          >
            <Plus aria-hidden />
            {t("console.rest.competition.addEntry")}
          </Button>
        </form>
      ) : null}
      <ConfirmDialog
        isOpen={leaving !== null}
        spec={
          leaving
            ? {
                title: t("console.rest.competition.withdrawTitle", { name: leaving.name }),
                body: t("console.rest.competition.withdrawBody"),
                confirmLabel: t("console.rest.competition.withdraw"),
              }
            : null
        }
        onConfirm={async () => {
          if (!leaving) return;
          try {
            await withdraw.mutateAsync({ id: c.id, entryId: leaving.id });
            notify.success(t("console.rest.competition.withdrawnToast"));
          } catch (e) {
            notify.apiError(e);
          }
        }}
        onOpenChange={(open) => !open && setLeaving(null)}
      />
    </div>
  );
}

function FixtureLine({ f }: { f: FixtureView }) {
  const t = useT();
  return (
    <Link
      className="flex flex-wrap items-center gap-2 rounded-control px-2 py-1.5 type-small hover:bg-surface-row-hover"
      to={`/competition/fixtures/${f.id}`}
    >
      <span className="type-small w-36 shrink-0 text-muted">{whenLabel(f.startsAt)}</span>
      {f.away ? (
        <span className="min-w-0 flex-1">
          <Side name={f.home.name} ours={f.home.ours} />{" "}
          <span className="text-muted">{t("console.rest.competition.v")}</span>{" "}
          <Side name={f.away.name} ours={f.away.ours} />
        </span>
      ) : (
        <span className="min-w-0 flex-1">
          {f.format === "gala"
            ? `${f.roundLabel} · ${f.venue}`
            : t("console.rest.competition.withBye", { team: f.home.name })}
        </span>
      )}
      <span className="font-semibold tabular-nums">
        {f.scoreLabel ??
          (f.status === "completed" && f.format === "gala"
            ? t("console.rest.competition.resultsIn")
            : "")}
      </span>
      <OutcomeChip f={f} />
    </Link>
  );
}

export function Rounds({ d }: { d: CompetitionDetail }) {
  return (
    <div className="space-y-4">
      {d.rounds.map((r) => (
        <section key={r.round} aria-label={r.label}>
          <h3 className="type-label mb-1 text-muted">{r.label}</h3>
          <div>
            {r.fixtures.map((f) => (
              <FixtureLine key={f.id} f={f} />
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}
