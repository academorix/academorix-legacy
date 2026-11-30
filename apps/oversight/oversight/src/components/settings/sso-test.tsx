import type { DirectoryConnection } from "@academorix/oversight-api";
import { useRunSignInTest } from "@academorix/oversight-api/react";
import { Key } from "@gravity-ui/icons";
import { Button } from "@heroui/react";

import { Block, StateChip } from "@/components/settings/parts";
import { useWriteFail } from "@/components/settings/write-fail";
import { testReport, testVerdict, type TestLine } from "@/functions/directory-form.function";
import { useFmt } from "@/functions/format.function";
import { useI18n } from "@/components/i18n/i18n";
import { notify } from "@/components/notify/notify";

/*
 * Settings, sign-in: the test sign-in and its result in words. A test signs no one in and changes nothing
 * but its own record. The result is four steps (reachable, certificate, attributes, groups), each passed
 * or not with its reason, and after the first that fails the rest say they did not run. Shapes and counts
 * only: never a person's value.
 */

function useLineText() {
  const { t, td } = useI18n();
  const { n } = useFmt();
  return (line: TestLine): string =>
    td(`oversight.sso.test.${line.step}.${line.code}`, "", {
      ms: n(line.ms ?? 0),
      days: line.daysLeft ?? 0,
      count: line.missing?.length ?? 0,
      fields: (line.missing ?? []).map((f) => t(`oversight.settings.signIn.field.${f}`)).join(", "),
      mapped: line.mapped ?? 0,
      unmapped: line.unmapped ?? 0,
    });
}

export function TestBlock({ connection: c }: { connection: DirectoryConnection }) {
  const { t, text } = useI18n();
  const { day, time } = useFmt();
  const run = useRunSignInTest();
  const fail = useWriteFail("oversight.sso.refused.");
  const lineText = useLineText();
  const verdict = testVerdict(c.lastTest);

  const start = () =>
    run.mutate(
      {},
      {
        onSuccess: ({ startUrl }) => {
          // A provider's start address is on another origin: it opens there and the result comes back to
          // the settings. The demo has no provider: its address is this origin's and its result is already here.
          if (new URL(startUrl, window.location.href).origin !== window.location.origin)
            window.open(startUrl, "_blank", "noopener,noreferrer");
          notify.success(t("oversight.settings.signIn.test.done"));
          // The start address is single use: it is not kept.
          run.reset();
        },
        onError: (error) => fail(error),
      },
    );

  return (
    <Block
      aside={
        c.can.manage ? (
          <Button isPending={run.isPending} size="sm" variant="secondary" onPress={start}>
            <Key aria-hidden className="size-4" />
            {t("oversight.settings.signIn.test.run")}
          </Button>
        ) : null
      }
      title={t("oversight.settings.signIn.test.title")}
    >
      {c.lastTest ? (
        <div className="space-y-3">
          <p className="flex flex-wrap items-center gap-2 text-sm">
            <StateChip
              label={t(
                verdict === "passed"
                  ? "oversight.settings.signIn.test.passed"
                  : "oversight.settings.signIn.test.failed",
              )}
              tone={verdict === "passed" ? "done" : "problem"}
            />
            <span className="text-muted">
              {t("oversight.settings.signIn.test.when", {
                day: day(c.lastTest.at),
                time: time(c.lastTest.at),
                by: text(c.lastTest.by.name),
              })}
            </span>
          </p>
          <ol className="space-y-2">
            {testReport(c.lastTest).map((line) => (
              <li key={line.step} className="flex flex-wrap items-start gap-x-3 gap-y-1 text-sm">
                <span className="min-w-36 font-medium">
                  {t(`oversight.sso.test.step.${line.step}`)}
                </span>
                <span className="min-w-0 flex-1">
                  <StateChip
                    label={t(
                      line.notRun
                        ? "oversight.sso.test.notRun"
                        : line.passed
                          ? "oversight.settings.signIn.test.passed"
                          : "oversight.settings.signIn.test.failed",
                    )}
                    tone={line.notRun ? "off" : line.passed ? "done" : "problem"}
                  />{" "}
                  <span className="text-muted">{lineText(line)}</span>
                </span>
              </li>
            ))}
          </ol>
        </div>
      ) : (
        <p className="text-sm text-muted">{t("oversight.settings.signIn.test.none")}</p>
      )}
      <p className="text-xs text-muted">{t("oversight.settings.signIn.test.note")}</p>
    </Block>
  );
}
