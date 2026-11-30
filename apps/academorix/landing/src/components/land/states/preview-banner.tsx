"use client";

import { Pencil, Xmark } from "@gravity-ui/icons";
import { useVisualEditingEnvironment } from "next-sanity/hooks";
import { usePathname } from "next/navigation";
import { Fragment } from "react";

import type { StatesCopy } from "@/src/constants/marketing/content/schema/site.constant";

/** Who is looking: filled when the editor is known; the bar says so plainly when it is not. */
export interface Previewer {
  name: string;
  role?: string;
}

/** "Previewing as {name}, {role}" with the name in bold and isolated (a Latin name in Arabic). */
function Who({ copy, editor }: { copy: StatesCopy["preview"]; editor?: Previewer }) {
  if (!editor) return <span className="st-pv-who">{copy.whoUnknown}</span>;
  const role = editor.role ?? copy.role;
  const parts = copy.who.split(/(\{name\}|\{role\})/);
  return (
    <span className="st-pv-who">
      {parts.map((p, i) =>
        p === "{name}" ? (
          <bdi key={i} dir="ltr">
            <b>{editor.name}</b>
          </bdi>
        ) : p === "{role}" ? (
          <Fragment key={i}>{role}</Fragment>
        ) : (
          <Fragment key={i}>{p}</Fragment>
        ),
      )}
    </span>
  );
}

/**
 * The preview bar (board LandPreviewBanner): above the header while a draft is previewed, a lime-free
 * ink bar with a "Draft, not published" chip, who is looking and a "Leave preview" action. It takes
 * the announcement bar's place, so two bars never show. Leaving is a plain link to the draft-mode
 * route (never a prefetching link: a prefetch would switch preview off) and returns to this page;
 * inside the Studio's Presentation tool, which has its own controls, the action keeps its space but
 * is not shown, so the bar does not change size when the environment is known.
 */
export function PreviewBanner({
  copy,
  editor,
}: {
  copy: StatesCopy["preview"];
  editor?: Previewer;
}) {
  const environment = useVisualEditingEnvironment();
  const path = usePathname() || "/";
  const standalone = environment === "standalone";
  return (
    <div aria-label={copy.region} className="st-pv dark" data-preview-bar="" role="region">
      <span className="st-pv-chip">
        <Pencil aria-hidden="true" />
        {copy.chip}
      </span>
      <Who copy={copy} editor={editor} />
      <a
        aria-hidden={standalone ? undefined : true}
        className="st-pv-leave"
        data-shown={standalone ? "" : undefined}
        href={`/api/draft-mode/disable?redirect=${encodeURIComponent(path)}`}
        tabIndex={standalone ? undefined : -1}
      >
        <Xmark aria-hidden="true" />
        {copy.leave}
      </a>
    </div>
  );
}
