import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

/*
 * ACA-2872 r2 (CTO 30 Nov 2026, ui.md "Flags"): Settings' "Data hosted in" row is a location line,
 * so it shows the map pin from the platform set (Lucide), decorative and not mirrored, then the
 * place in words. Never a flag, the globe or the database icon.
 */
describe("Settings: 'Data hosted in' shows the map pin, then the place", () => {
  const src = readFileSync(fileURLToPath(new URL("../app/settings.tsx", import.meta.url)), "utf8");
  const start = src.indexOf('testID="settings.dataRegion"');
  const row = src.slice(start, src.indexOf("</ListGroup.Item>", start));

  it("draws the pin before the words that name the place", () => {
    expect(start).toBeGreaterThan(0);
    expect(src).toMatch(/import \{ MapPin \} from "lucide-react-native";/);
    expect(row).toMatch(/<Icon as=\{MapPin\} size=\{14\} color="muted" \/>/);
    expect(row).toMatch(/<ListGroup\.ItemDescription className="flex-1 font-body">\s*\{region\}/);
    expect(row.indexOf("<Icon as={MapPin}")).toBeLessThan(row.indexOf("{region}\n"));
  });

  it("is read out by its words, never by the icon", () => {
    expect(row).toMatch(
      /accessibilityLabel=\{`\$\{t\("dataRegion\.storedIn"\)\}: \$\{region\}\. \$\{t\("dataRegion\.helpLink"\)\}`\}/,
    );
  });

  it("is never a flag, the globe or the database icon, and the pin is not mirrored", () => {
    expect(row).not.toMatch(/\bGlobe\b|\bDatabase\b|country-flag-icons|\bmirror\b/);
    expect(src).not.toMatch(/import \{[^}]*\b(Globe|Database)\b[^}]*\} from "lucide-react-native"/);
  });
});
