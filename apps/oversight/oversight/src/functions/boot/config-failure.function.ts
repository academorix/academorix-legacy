import { loadCatalogue } from "@/functions/catalogues.function";
import type { ConfigProblem } from "@/functions/config.function";
import { failureRows } from "@/functions/config-failure.function";
import { buildId } from "@/functions/mode.function";
import { isAppLocale, LOCALE_INFO } from "@/functions/locales.function";

/*
 * The page of a build whose configuration is wrong (`../config-failure.function.ts` says when). It is drawn with the DOM,
 * not React: nothing it needs (the session, the router, the providers) exists yet, and it must never fail itself.
 * Its words are catalogue messages (`oversight.configFailure.*`) in the language `boot.js` read from the browser's
 * saved choice, English when that language has no catalogue. Only text nodes are written, never markup.
 */

const fill = (message: string, values: Record<string, string>): string =>
  message.replace(/\{(\w+)\}/g, (whole, name: string) => values[name] ?? whole);

export async function showConfigFailure(problems: readonly ConfigProblem[]): Promise<void> {
  const lang = document.documentElement.lang;
  // Every part of the catalogue (the page is rare and small, and no screen waits behind it).
  const english: Readonly<Record<string, string>> = (await loadCatalogue("en")) ?? {};
  const words: Readonly<Record<string, string>> =
    (isAppLocale(lang) ? await loadCatalogue(lang) : null) ?? english;
  const say = (key: string, values: Record<string, string> = {}): string =>
    fill(words[key] ?? english[key] ?? key, values);

  document.documentElement.dir = isAppLocale(lang) ? LOCALE_INFO[lang].dir : "ltr";
  document.title = say("oversight.configFailure.title");

  const make = (tag: string, className: string, text?: string): HTMLElement => {
    const node = document.createElement(tag);
    node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  };
  const main = make(
    "main",
    "mx-auto grid min-h-dvh w-full max-w-xl place-items-center bg-background px-6 text-foreground",
  );
  main.setAttribute("role", "alert");
  const column = make("div", "flex w-full flex-col gap-4 text-start");
  column.append(
    make("h1", "type-section-title", say("oversight.configFailure.title")),
    make("p", "text-sm text-muted", say("oversight.configFailure.body")),
  );
  const list = make("ul", "flex flex-col gap-2 text-sm");
  for (const row of failureRows(problems)) {
    const item = make("li", "flex flex-wrap items-baseline gap-x-2");
    const name = make("code", "font-mono font-semibold", row.variable);
    name.setAttribute("dir", "ltr");
    item.append(name, make("span", "text-muted", say(row.reasonKey)));
    list.append(item);
  }
  column.append(list);
  // The id is Latin text inside a possibly right-to-left line: isolated, so it keeps its order.
  column.append(
    make("p", "text-xs text-muted", say("oversight.build.label", { id: `\u2066${buildId}\u2069` })),
  );
  main.append(column);
  document.getElementById("root")?.replaceChildren(main);
}
