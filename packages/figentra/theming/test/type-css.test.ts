import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");

const ROLES = [
  "display-xl",
  "display",
  "title",
  "h1",
  "h2",
  "h3",
  "body-lg",
  "body",
  "small",
  "data",
  "label",
  "caption",
];

describe("type.css, the brand type roles shared by the console and Oversight", () => {
  const css = read("../css/type.css");

  it("defines every role once, as a Tailwind utility reading its brand token", () => {
    for (const role of ROLES) {
      expect(css.match(new RegExp(`@utility type-${role} \\{`, "g"))?.length, role).toBe(1);
      expect(css).toContain(`font: var(--${role});`);
    }
  });

  it("keeps the Arabic rule for the display and title roles and tabular figures for data", () => {
    expect(css.match(/&:lang\(ar\)/g)?.length).toBe(2);
    expect(css).toMatch(/@utility type-data \{[^}]*tabular-nums/);
  });

  it("is a package export", () => {
    const pkg = JSON.parse(read("../package.json")) as { exports: Record<string, string> };
    expect(pkg.exports["./type.css"]).toBe("./css/type.css");
  });

  it("is imported by the console and Oversight, which no longer define the roles themselves", () => {
    for (const app of ["console", "oversight"]) {
      const styles = read(`../../../../apps/${app}/src/styles.css`);
      expect(styles, app).toContain('@import "@academorix/theming/type.css";');
      for (const role of ROLES)
        expect(styles, `${app} ${role}`).not.toContain(`@utility type-${role} {`);
    }
  });
});
