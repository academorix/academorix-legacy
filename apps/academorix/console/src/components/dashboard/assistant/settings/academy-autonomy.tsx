import type { AiAcademyFeature } from "@academorix/domain";
import { useAcademyAiFeatures, useSetAcademyAiFeatures } from "@academorix/api/react";
import type { AcademorixMessageKey } from "@academorix/i18n/definitions";
import { Label, Switch } from "@heroui/react";

import { errorSentence, notify } from "@/components/platform/notify";
import { useT } from "@/components/i18n/i18n";

import { autonomyLevel } from "./memory-model";

/*
 * Sidekick settings → Academy → "How far Academorix AI may go here" (board R1-105): the academy's
 * ceiling (`ai.academy.features`, owners / admins write, audited). It replaces the bare switch list
 * with a level in plain words (all areas / some / paused) and one sentence per area. Every state
 * is the server's answer; the server refuses anyone who may not write.
 */
const FEATURES: readonly AiAcademyFeature[] = [
  "chat",
  "familyBilling",
  "studio",
  "scheduledBriefs",
  "webSearch",
  "uiTools",
  "guides",
];

const k = (s: string) => `console.assistant.autonomy.${s}` as AcademorixMessageKey;

export function AcademyAutonomy() {
  const t = useT();
  const q = useAcademyAiFeatures(true);
  const set = useSetAcademyAiFeatures();
  if (!q.data) return null;
  const f = q.data.features;
  const { level, on, total } = autonomyLevel(f);
  return (
    <section
      aria-labelledby="sidekick-autonomy"
      className="space-y-3 rounded-surface border border-separator px-4 py-3"
      data-testid="sidekick-academy-features"
    >
      <h3 className="type-small m-0 font-semibold" id="sidekick-autonomy">
        {t(k("heading"))}
      </h3>
      <p className="type-small m-0" role="status">
        <span className="font-semibold">{t(k(`level.${level}`))}</span>
        {" · "}
        {t(k("count"), { on, total })}
      </p>
      <p className="type-small m-0 text-muted">{t(k(`level.${level}.hint`))}</p>
      {FEATURES.map((feat) => (
        <div key={feat} className="space-y-0.5">
          <Switch
            isSelected={f[feat]}
            onChange={(next) =>
              set.mutate(
                { features: { [feat]: next } },
                {
                  onSuccess: () => notify.success(t(k("saved"))),
                  onError: (e) => notify.danger(errorSentence(e)),
                },
              )
            }
          >
            <Switch.Content className="min-h-11 sm:min-h-8">
              <Switch.Control>
                <Switch.Thumb />
              </Switch.Control>
              <Label>
                {t(`console.assistant.permissions.academy.feature.${feat}` as AcademorixMessageKey)}
              </Label>
            </Switch.Content>
          </Switch>
          <p className="type-caption m-0 ps-12 text-muted">
            {t(k(`feature.${feat}`))} · {f[feat] ? t(k("state.on")) : t(k("state.off"))}
          </p>
        </div>
      ))}
      <p className="type-caption m-0 text-muted">{t(k("note"))}</p>
    </section>
  );
}
