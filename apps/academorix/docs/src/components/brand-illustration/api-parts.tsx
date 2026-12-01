import type { ReactNode } from "react";

import type { Lang } from "@/src/functions/i18n.function";
import { permissionFact } from "@/src/functions/products";
import { SHELL } from "@/src/functions/shell-copy";

import { LineIcon } from "./line-icons";
import { MethodTag, type Method } from "./method-tag";

export { destroys, METHODS, MethodTag, type Method } from "./method-tag";

/**
 * The endpoint bar (MDX `<Endpoint method path needs>`): one line on the surface, the method tag,
 * the path in mono, then "Needs" and the permission key at the inline end, the key read from the iam
 * catalogue (lib/products.ts `permissionFact`), so an unknown key never shows.
 */
export function Endpoint({
  lang,
  method,
  path,
  needs,
}: {
  lang: Lang;
  method: Method;
  path: string;
  /** The permission key the call needs (`attendance.read`), from the iam catalogue. */
  needs?: string;
}) {
  const fact = needs ? permissionFact(needs) : null;
  return (
    <div className="help-endpoint not-prose">
      <MethodTag method={method} />
      <code className="help-endpoint-path" dir="ltr">
        {path}
      </code>
      {fact ? (
        <span className="help-endpoint-needs">
          {SHELL[lang].developers.needs}
          <code className="help-key">{fact.key}</code>
        </span>
      ) : null}
    </div>
  );
}

/**
 * A developer page's columns (MDX `<ApiColumns>`; Help Centre style v2 "API page"): the endpoint,
 * its parameters and fields beside the code panel, which stays in view at the inline end on wide
 * screens and follows the text on narrow ones. A page that uses it gives the TOC's place to the
 * panel (the help stylesheet, `.help-api`).
 */
export function ApiColumns({ children }: { children: ReactNode }) {
  return <div className="help-api">{children}</div>;
}

/**
 * The Night code panel (MDX `<ApiSample>`; apps/academorix/docs/src/internal/standards/ui.md "Code panel"): request and response
 * in one panel in both themes (the raised dark surface in dark). It holds Fumadocs' own code blocks
 * and code tabs (curl, JavaScript), coloured by the token theme (lib/code-theme.ts).
 */
export function ApiSample({ children }: { children: ReactNode }) {
  return <aside className="help-api-sample not-prose">{children}</aside>;
}

/**
 * The response part of the panel (MDX `<ApiResponse status>`): "RESPONSE" as a small tracked mono
 * label over a hairline, with the status chip (an icon and the words, "200 OK"), then its code block.
 */
export function ApiResponse({
  lang,
  status,
  children,
}: {
  lang: Lang;
  /** The status line as the API answers it: "200 OK". */
  status: string;
  children: ReactNode;
}) {
  const ok = /^2\d\d\b/.test(status);
  return (
    <div className="help-api-response">
      <div className="help-api-label">
        <span>{SHELL[lang].developers.response}</span>
        <span className="help-api-status" data-ok={ok || undefined} dir="ltr">
          <LineIcon name={ok ? "check" : "warn"} />
          {status}
        </span>
      </div>
      {children}
    </div>
  );
}
