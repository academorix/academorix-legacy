import { Copy, CopyCheck } from "@gravity-ui/icons";
import { Button, Tabs } from "@heroui/react";
import { useMemo, useState } from "react";

import { useT } from "@/components/i18n/i18n";

import { notify } from "./notify";
import { diffLines } from "./value-diff-model";

/*
 * Before / after of one structured value (launch feedback #43). "Changes" lists the key paths
 * that were added, removed or changed with a +/- sign (never colour alone); "Raw" shows both
 * sides as pretty-printed JSON, side by side, with a copy button. No dependency: the diff is a
 * flatten-and-compare over key paths. Lazy-load it (`React.lazy`) where it is not on first paint.
 */

const pretty = (v: unknown) => (v === undefined ? "—" : JSON.stringify(v, null, 2));

function RawJson({ label, value }: { label: string; value: unknown }) {
  const t = useT();
  const [copied, setCopied] = useState(false);
  const text = pretty(value);
  return (
    <div className="min-w-0 space-y-1">
      <div className="flex items-center justify-between gap-2">
        <p className="type-small font-semibold">{label}</p>
        <Button
          isIconOnly
          aria-label={t("console.settings.copy.copy", { label })}
          size="sm"
          variant="ghost"
          onPress={async () => {
            try {
              await navigator.clipboard.writeText(text);
              setCopied(true);
            } catch {
              notify.danger(t("console.settings.copy.failed"));
            }
          }}
        >
          {copied ? (
            <CopyCheck aria-hidden className="size-4" />
          ) : (
            <Copy aria-hidden className="size-4" />
          )}
        </Button>
      </div>
      <pre
        className="max-h-80 overflow-auto rounded-surface border border-separator bg-surface p-2 type-caption"
        dir="ltr"
        tabIndex={0}
      >
        {text.split("\n").map((l, i) => {
          const m = /^(\s*)("[^"]*")(:)(.*)$/.exec(l);
          return m ? (
            <span key={i} className="block">
              {m[1]}
              <span className="text-mark">{m[2]}</span>
              {m[3]}
              {m[4]}
            </span>
          ) : (
            <span key={i} className="block">
              {l}
            </span>
          );
        })}
      </pre>
    </div>
  );
}

export default function ValueDiff({ before, after }: { before: unknown; after: unknown }) {
  const t = useT();
  const { lines, counts } = useMemo(() => diffLines(before, after), [before, after]);
  return (
    <div className="space-y-2">
      <p className="type-small text-muted">{t("console.audit.diff.summary", counts)}</p>
      <Tabs defaultSelectedKey="changes">
        <Tabs.ListContainer>
          <Tabs.List aria-label={t("console.audit.diff.view")}>
            <Tabs.Tab id="changes">
              {t("console.audit.diff.changes")}
              <Tabs.Indicator />
            </Tabs.Tab>
            <Tabs.Tab id="raw">
              {t("console.audit.diff.raw")}
              <Tabs.Indicator />
            </Tabs.Tab>
          </Tabs.List>
        </Tabs.ListContainer>
        <Tabs.Panel className="pt-2" id="changes">
          {lines.length ? (
            <ul className="max-h-80 space-y-0.5 overflow-auto font-mono type-caption" dir="ltr">
              {lines.map((l, i) => (
                <li
                  key={`${l.path}${l.sign}${i}`}
                  className={
                    l.sign === "+"
                      ? "rounded-control bg-success/10 px-2 py-0.5 text-success"
                      : "rounded-control bg-danger/10 px-2 py-0.5 text-danger"
                  }
                >
                  <span aria-hidden>{l.sign === "+" ? "+" : "−"} </span>
                  <span className="sr-only">
                    {l.sign === "+"
                      ? t("console.audit.diff.added")
                      : t("console.audit.diff.removed")}
                  </span>
                  <span className="[overflow-wrap:anywhere]">
                    {l.path} = {l.text}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="type-small text-muted">{t("console.audit.diff.none")}</p>
          )}
        </Tabs.Panel>
        <Tabs.Panel className="pt-2" id="raw">
          <div className="grid gap-3 sm:grid-cols-2">
            <RawJson label={t("console.finance.audit.event.before")} value={before} />
            <RawJson label={t("console.finance.audit.event.after")} value={after} />
          </div>
        </Tabs.Panel>
      </Tabs>
    </div>
  );
}
