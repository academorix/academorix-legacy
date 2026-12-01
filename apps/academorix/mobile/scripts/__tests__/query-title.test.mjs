import { describe, expect, it } from "vitest";

import { countUntitled, titleRegressions, untitledQueryLines } from "../query-title.mjs";

describe("untitledQueryLines", () => {
  it("flags a QueryState or QueryPending with no title", () => {
    const src = `<View>\n  <QueryState query={q}>\n    {() => null}\n  </QueryState>\n  <QueryPending query={q} rows={3} />\n</View>`;
    expect(untitledQueryLines(src)).toEqual([2, 5]);
  });

  it("passes a title, a prop spread and a titled multi-line tag", () => {
    const src = [
      `<QueryState query={q} title={t("mobile.queryState.title.home")}>`,
      `<QueryState {...rest}>`,
      `<QueryState\n  query={q}\n  skeleton={<ListSkeleton rows={2} />}\n  title={t("x")}\n>`,
    ].join("\n");
    expect(untitledQueryLines(src)).toEqual([]);
  });

  it("is not fooled by a > inside a prop expression or string", () => {
    const src = `<QueryState query={q} skeleton={<Skeleton className="a>b" />} title={t("x")}>`;
    expect(untitledQueryLines(src)).toEqual([]);
    expect(untitledQueryLines(`<QueryState query={q} ready={a > b}>`)).toEqual([1]);
  });
});

describe("countUntitled and titleRegressions", () => {
  const files = {
    "app/a.tsx": `<QueryState query={q}>\n<QueryPending query={q} />`,
    "app/b.tsx": `<QueryState query={q} title="x">`,
    "app/c.test.tsx": `<QueryState query={q}>`,
    "src/components/ui/screen.tsx": `<QueryState query={pending}>`,
  };

  it("counts per tsx file and skips tests and the component itself", () => {
    expect(countUntitled(files)).toEqual({ "app/a.tsx": 2 });
  });

  it("fails only when a file grows past its baseline or is new", () => {
    expect(titleRegressions({ "app/a.tsx": 2 }, { "app/a.tsx": 2 })).toEqual([]);
    expect(titleRegressions({ "app/a.tsx": 1 }, { "app/a.tsx": 2 })).toEqual([]);
    expect(titleRegressions({ "app/a.tsx": 3 }, { "app/a.tsx": 2 })).toHaveLength(1);
    expect(titleRegressions({ "app/new.tsx": 1 }, {})).toHaveLength(1);
  });
});
