"use client";

/**
 * The directory's filter panel and cards (client island): search by name or line, one category,
 * live or coming. The server renders the unfiltered list (every category, every card) and the
 * first paint never changes size: filtering only hides cards and categories after a visitor acts.
 * Categories are buttons that set the filter; the select mirrors them (the phone shows the select,
 * the panel list is for wide screens, as the board draws it).
 */
import { ChevronDown, Magnifier } from "@gravity-ui/icons";
import { cn } from "@heroui/styles";
import { useId, useMemo, useState } from "react";

import type {
  IntegrationsDirectorySection,
  IntegrationsWordsSection,
} from "@/lib/marketing/content";

import { More } from "../../kit/base";
import {
  INTEGRATION_CATEGORIES,
  INTEGRATION_DIRECTORY,
  countByStatus,
  type IntegrationCategory,
  type IntegrationStatus,
} from "./catalogue";
import { ProviderCell, categoryName, entryWords, fill } from "./parts";

type StatusFilter = "all" | IntegrationStatus;

export function DirectoryFilter({
  section,
  words,
}: {
  section: IntegrationsDirectorySection;
  words: IntegrationsWordsSection | null;
}) {
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<IntegrationCategory | "all">("all");
  const [status, setStatus] = useState<StatusFilter>("all");
  const uid = useId();

  const q = query.trim().toLowerCase();
  const shown = useMemo(
    () =>
      INTEGRATION_DIRECTORY.filter(
        (e) =>
          (category === "all" || e.category === category) &&
          (status === "all" || e.status === status) &&
          (!q ||
            [e.name, entryWords(words, e.slug).blurb, categoryName(words, e.category)].some((s) =>
              s.toLowerCase().includes(q),
            )),
      ),
    [category, status, q, words],
  );
  const filtered = category !== "all" || status !== "all" || q.length > 0;
  const reset = () => {
    setQuery("");
    setCategory("all");
    setStatus("all");
  };

  const statusOptions: { value: StatusFilter; label: string }[] = [
    { value: "all", label: fill(section.allStatus, { count: INTEGRATION_DIRECTORY.length }) },
    { value: "live", label: fill(section.liveStatus, { count: countByStatus("live") }) },
    { value: "coming", label: fill(section.comingStatus, { count: countByStatus("coming") }) },
  ];

  return (
    <div className="ig-body">
      <aside aria-labelledby={`${uid}-view`} className="ig-side">
        <h2 className="ig-side-t" id={`${uid}-view`}>
          {section.viewTitle}
        </h2>
        <label className="ig-search">
          <Magnifier aria-hidden="true" />
          <span className="sr-only">{section.searchLabel}</span>
          <input
            autoComplete="off"
            onChange={(ev) => setQuery(ev.target.value)}
            placeholder={section.searchLabel}
            type="search"
            value={query}
          />
        </label>
        <label className="ig-sel">
          <span className="sr-only">{section.categoryLabel}</span>
          <select
            onChange={(ev) => setCategory(ev.target.value as IntegrationCategory | "all")}
            value={category}
          >
            <option value="all">{section.allCategories}</option>
            {INTEGRATION_CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {categoryName(words, c)}
              </option>
            ))}
          </select>
          <ChevronDown aria-hidden="true" />
        </label>
        <div aria-label={section.statusLabel} className="ig-seg" role="group">
          {statusOptions.map((o) => (
            <button
              key={o.value}
              aria-pressed={status === o.value}
              className="ig-seg-b"
              onClick={() => setStatus(o.value)}
              type="button"
            >
              {o.label}
            </button>
          ))}
        </div>
        <nav aria-label={section.categoriesLabel} className="ig-cats">
          {(["all", ...INTEGRATION_CATEGORIES] as const).map((c) => (
            <button
              key={c}
              aria-pressed={category === c}
              className="ig-cat"
              onClick={() => setCategory(c)}
              type="button"
            >
              <span>{c === "all" ? section.allCategories : categoryName(words, c)}</span>
              <span className="n">
                {c === "all"
                  ? INTEGRATION_DIRECTORY.length
                  : INTEGRATION_DIRECTORY.filter((e) => e.category === c).length}
              </span>
            </button>
          ))}
        </nav>
        <div className="ig-help">
          <b>{section.help.title}</b>
          <span>{section.help.body}</span>
          <More href={section.help.link.href}>{section.help.link.label}</More>
        </div>
      </aside>
      <div className="ig-main">
        <p className="ig-note">{section.note}</p>
        <p aria-live="polite" className="sr-only">
          {filtered ? fill(section.resultCount, { count: shown.length }) : ""}
        </p>
        {shown.length === 0 ? (
          <div className="ig-empty">
            <b>{section.empty.title}</b>
            <span>{section.empty.body}</span>
            <button className="ig-reset" onClick={reset} type="button">
              {section.empty.reset}
            </button>
          </div>
        ) : null}
        {INTEGRATION_CATEGORIES.map((c) => {
          const items = shown.filter((e) => e.category === c);
          if (!items.length) return null;
          const cat = words?.categories.find((k) => k.key === c);
          return (
            <section key={c} aria-labelledby={`${uid}-${c}`} className="ig-catsec" id={c}>
              <div className="ig-cathead">
                <h2 id={`${uid}-${c}`}>{cat?.name}</h2>
                {cat?.lede ? <p>{cat.lede}</p> : null}
              </div>
              <div className={cn("ig-grid", `n${Math.min(items.length, 3)}`)}>
                {items.map((e) => (
                  <ProviderCell key={e.slug} entry={e} words={words} />
                ))}
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
}
