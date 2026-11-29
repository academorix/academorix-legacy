import type { ReactNode } from "react";

import type { Lang } from "@/lib/i18n";
import { permissionFact } from "@/lib/products";
import { SHELL } from "@/lib/shell-copy";

import { LineIcon } from "./line-icons";

/** The HTTP methods a developer page names. */
export const METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE"] as const;

export type Method = (typeof METHODS)[number];

/** Whether a method destroys, the one method that takes a tint (docs/standards/ui.md). */
export function destroys(method: Method): boolean {
  return method === "DELETE";
}

/**
 * A method tag (MDX `<MethodTag method>`; docs/standards/ui.md "API method tag and endpoint bar"): a
 * mono tag with 4 px corners, neutral for every method, the word carrying the method; only DELETE
 * takes the danger tint, because it destroys. Never a colour per method, never lime (lime means
 * chosen). The look is the help stylesheet's (`.help-method`).
 */
export function MethodTag({ method }: { method: Method }) {
  return (
    <span className="help-method" data-destroys={destroys(method) || undefined} dir="ltr">
      {method}
    </span>
  );
}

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
 * The Night code panel (MDX `<ApiSample>`; docs/standards/ui.md "Code panel"): request and response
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
