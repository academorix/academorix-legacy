import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { TenantMark } from "../parts";

/*
 * The tenant mark is an academy, not a person, so it keeps letters; they come from the ONE shared
 * rule (`initialsOf`, `@academorix/ui/names`; CTO, 27 Nov): first and last word, letters only,
 * never the Arabic article, never a crash on an empty word (the old `w[0]!`).
 */
const letters = (name: string) =>
  renderToStaticMarkup(<TenantMark color="#123456" logoUrl={null} name={name} />).replace(
    /<[^>]+>/g,
    "",
  );

describe("TenantMark", () => {
  it("draws the shared initials: first and last word, letters only", () => {
    expect(letters("Elite Sports Academy")).toBe("EA");
    expect(letters("Hawks, Al Ain")).toBe("HA");
    expect(letters("(Falcons) Club")).toBe("FC");
    expect(letters("أكاديمية النجوم")).toBe("أن");
    expect(letters("  ")).toBe("?");
  });

  it("a logo is drawn instead of letters", () => {
    const html = renderToStaticMarkup(
      <TenantMark color="#123456" logoUrl="https://x/logo.png" name="Elite" />,
    );
    expect(html).toContain('src="https://x/logo.png"');
    expect(html).not.toContain(">E<");
  });
});
