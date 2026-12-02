import { describe, expect, it } from "vitest";

import { HIRING_LINE, type ConsoleNoticeOptions } from "#contracts";
import { buildConsoleNotice, escapeFormat } from "#core/build";
import { MARK_LINES, NOTICE_TEXT, TILE, VOLT } from "#core/notice.generated";
import { printConsoleNotice } from "#core/print";

/** A console that records each call, and a fresh scope for the once-per-page-load mark. */
function page() {
  const calls: unknown[][] = [];
  return {
    calls,
    environment: { console: { log: (...data: unknown[]) => calls.push(data) }, scope: {} },
  };
}

/** What a console that ignores `%c` shows: the format string without its directives. */
const plain = (call: readonly unknown[]): string =>
  String(call[0]).replace(/%c/g, "").replace(/%%/g, "%");

const hasBlocks = (call: readonly unknown[]): boolean => /[█▀▄]/.test(plain(call));

describe("printConsoleNotice", () => {
  it("prints the mark, STOP. and the warning in a product app, without the hiring line", () => {
    const { calls, environment } = page();
    expect(printConsoleNotice({ production: true, locale: "en" }, environment)).toBe(true);
    expect(calls).toHaveLength(3);
    const [mark, stop, warning] = calls;
    expect(mark && hasBlocks(mark)).toBe(true);
    expect(stop && plain(stop)).toBe(NOTICE_TEXT.en.stop);
    expect(stop?.[1]).toContain(`color:${VOLT}`);
    expect(stop?.[1]).toContain(`background:${TILE}`);
    expect(stop?.[1]).toContain("italic 800");
    expect(warning && plain(warning)).toBe(NOTICE_TEXT.en.warning);
    expect(calls.some((call) => plain(call).includes("careers"))).toBe(false);
  });

  it("closes the website and the help centre with the hiring line in English", () => {
    const { calls, environment } = page();
    printConsoleNotice({ production: true, locale: "ar", hiring: true }, environment);
    expect(calls).toHaveLength(4);
    expect(calls[3] && plain(calls[3])).toBe(HIRING_LINE);
  });

  it("prints the warning only on a white-label site: no mark, no brand colours, no hiring line", () => {
    const { calls, environment } = page();
    printConsoleNotice({ production: true, locale: "en", brand: false, hiring: true }, environment);
    expect(calls.map(plain)).toEqual([NOTICE_TEXT.en.stop, NOTICE_TEXT.en.warning]);
    expect(calls.some(hasBlocks)).toBe(false);
    const styles = calls.flatMap((call) => call.slice(1)).join(";");
    expect(styles).not.toContain(VOLT);
    expect(styles).not.toContain(TILE);
  });

  it("prints nothing in a development build, and still prints once the build is production", () => {
    const { calls, environment } = page();
    expect(printConsoleNotice({ production: false, locale: "en" }, environment)).toBe(false);
    expect(calls).toHaveLength(0);
    expect(printConsoleNotice({ production: true, locale: "en" }, environment)).toBe(true);
    expect(calls).toHaveLength(3);
  });

  it("prints once per page load", () => {
    const { calls, environment } = page();
    printConsoleNotice({ production: true }, environment);
    expect(printConsoleNotice({ production: true, hiring: true }, environment)).toBe(false);
    expect(calls).toHaveLength(3);
  });

  it("prints nothing outside a browser when no console is given (a server render)", () => {
    expect(typeof window).toBe("undefined");
    expect(printConsoleNotice({ production: true }, { scope: {} })).toBe(false);
  });

  it("never throws: a console that throws, options that throw, a console without log", () => {
    const throwing = {
      console: {
        log: () => {
          throw new Error("blocked");
        },
      },
      scope: {},
    };
    expect(() => printConsoleNotice({ production: true }, throwing)).not.toThrow();
    expect(printConsoleNotice({ production: true }, throwing)).toBe(false);

    const options: ConsoleNoticeOptions = {
      get production(): boolean {
        throw new Error("no options");
      },
    };
    expect(() => printConsoleNotice(options, page().environment)).not.toThrow();

    const frozen = page();
    expect(() =>
      printConsoleNotice({ production: true }, { ...frozen.environment, scope: Object.freeze({}) }),
    ).not.toThrow();
  });
});

describe("buildConsoleNotice", () => {
  it("still says every word in a console that ignores %c", () => {
    const calls = buildConsoleNotice({ production: true, locale: "ru", hiring: true });
    const words = calls.map(plain);
    expect(words.slice(1)).toEqual([NOTICE_TEXT.ru?.stop, NOTICE_TEXT.ru?.warning, HIRING_LINE]);
  });

  it("gives every %c directive exactly one style", () => {
    for (const call of buildConsoleNotice({ production: true, hiring: true })) {
      const directives = (call[0].match(/%c/g) ?? []).length;
      expect(call.length - 1).toBe(directives);
    }
  });

  it("draws the generated mark line for line, on the graphite tile", () => {
    const [mark] = buildConsoleNotice({ production: true });
    expect(mark && plain(mark).split("\n")).toEqual(
      MARK_LINES.map((runs) => runs.map(([text]) => text).join("")),
    );
    expect(mark?.slice(1).every((style) => style.includes(`background:${TILE}`))).toBe(true);
  });

  it("prints fixed words only, the same on every page and for every visitor", () => {
    const options: ConsoleNoticeOptions = { production: true, locale: "en", hiring: true };
    expect(buildConsoleNotice(options)).toEqual(buildConsoleNotice({ ...options }));
    const words = buildConsoleNotice(options).slice(1).map(plain);
    expect(words).toEqual([NOTICE_TEXT.en.stop, NOTICE_TEXT.en.warning, HIRING_LINE]);
  });

  it("escapes a percent sign so text never becomes a directive", () => {
    expect(escapeFormat("100% %c %s")).toBe("100%% %%c %%s");
  });
});
