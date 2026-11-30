import { describe, expect, it } from "vitest";

import { verticalScrollProps } from "../scroll.function";

describe("verticalScrollProps", () => {
  it("does not bounce a screen whose content fits", () => {
    expect(verticalScrollProps()).toEqual({ alwaysBounceVertical: false });
    expect(verticalScrollProps({ refreshable: false })).toEqual({ alwaysBounceVertical: false });
  });

  it("keeps the bounce for pull-to-refresh, which needs the drag even when content fits", () => {
    expect(verticalScrollProps({ refreshable: true })).toEqual({ alwaysBounceVertical: true });
  });
});
