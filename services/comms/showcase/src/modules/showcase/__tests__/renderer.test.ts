import sharp from "sharp";
import { describe, expect, it } from "vitest";

import { collageBoxes, rendererFor, StillRenderer, wordsSvg } from "../functions/renderer";

/*
 * The still renderer: layouts, the words band (escaped, right-to-left for Arabic), real PNGs with
 * no metadata (requirement 4.4), and no renderer for the video formats until one is wired (SC-1).
 */

const picture = () =>
  sharp({ create: { width: 640, height: 480, channels: 3, background: { r: 30, g: 120, b: 60 } } })
    .withMetadata({ exif: { IFD0: { Artist: "Sara Ahmed" } } })
    .jpeg()
    .toBuffer();

describe("showcase still renderer", () => {
  it("lays out each collage inside the picture area", () => {
    expect(collageBoxes("four_squares", 1080, 1080)).toHaveLength(4);
    expect(collageBoxes("one_big_three_small", 1080, 1080)).toHaveLength(4);
    expect(collageBoxes("strip_of_three", 1080, 1080)).toHaveLength(3);
    for (const b of collageBoxes("one_big_three_small", 1080, 1080)) {
      expect(b.left + b.width).toBeLessThanOrEqual(1080);
      expect(b.top + b.height).toBeLessThanOrEqual(1080 - 220);
    }
  });

  it("escapes the words and sets Arabic right to left", () => {
    const en = wordsSvg(["U12 <Girls> & co", "", ""], "en", 1080, 860, 220);
    expect(en).toContain("U12 &lt;Girls&gt; &amp; co");
    expect(en).toContain('text-anchor="start"');
    const ar = wordsSvg(["فوز", "", ""], "ar", 1080, 860, 220);
    expect(ar).toContain('direction="rtl"');
    expect(ar).toContain('text-anchor="end"');
  });

  it("renders a collage as one PNG with no metadata", async () => {
    const files = await new StillRenderer().render({
      format: "collage",
      language: "en",
      layout: "four_squares",
      words: ["U12 Girls win", "Round 5", "Player of the week"],
      pictures: await Promise.all([picture(), picture(), picture(), picture()]),
    });
    expect(files).toHaveLength(1);
    const meta = await sharp(files[0]?.bytes).metadata();
    expect(meta.format).toBe("png");
    expect([meta.width, meta.height]).toEqual([1080, 1080]);
    expect(meta.exif).toBeUndefined();
    expect(meta.xmp).toBeUndefined();
    expect(meta.iptc).toBeUndefined();
  });

  it("renders a photo set as one slide per picture", async () => {
    const files = await new StillRenderer().render({
      format: "photo_set",
      language: "ar",
      layout: null,
      words: ["بطولة", "", ""],
      pictures: await Promise.all([picture(), picture(), picture()]),
    });
    expect(files.map((f) => f.slide)).toEqual([0, 1, 2]);
  });

  it("has no renderer for the video formats until one is wired", () => {
    expect(rendererFor("vertical_video")).toBeNull();
    expect(rendererFor("collage")?.name).toBe("still");
  });
});
