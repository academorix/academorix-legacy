import { describe, expect, it } from "vitest";

import { chosenPairs, listState, optionsQueryState } from "../searchable-state";

describe("listState", () => {
  it("shows the spinner while loading, even after a failure (a retry in flight)", () => {
    expect(listState({ isLoading: true })).toBe("loading");
    expect(listState({ isLoading: true, isError: true })).toBe("loading");
  });

  it("shows the error row when the load failed, never the empty list", () => {
    expect(listState({ isError: true })).toBe("error");
  });

  it("shows the list (and its own No matches) otherwise", () => {
    expect(listState({})).toBe("list");
    expect(listState({ isLoading: false, isError: false })).toBe("list");
  });
});

describe("chosenPairs", () => {
  const options = [
    { value: "a", label: "Omar" },
    { value: "b", label: "Lina" },
  ];

  it("keeps the picked order, with each option's label", () => {
    expect(chosenPairs(options, ["b", "a"])).toEqual([
      { value: "b", label: "Lina" },
      { value: "a", label: "Omar" },
    ]);
  });

  it("keeps a chosen value that is not in the current options", () => {
    expect(chosenPairs(options, ["a", "gone"])).toEqual([
      { value: "a", label: "Omar" },
      { value: "gone", label: "gone" },
    ]);
    expect(chosenPairs([], ["gone"], () => "…")).toEqual([{ value: "gone", label: "…" }]);
  });

  it("drops a repeated value", () => {
    expect(chosenPairs(options, ["a", "a"])).toEqual([{ value: "a", label: "Omar" }]);
  });
});

describe("optionsQueryState", () => {
  const q = { data: undefined, isLoading: false, isError: false, fetchStatus: "idle" };

  it("is loading on the first fetch", () => {
    expect(optionsQueryState({ ...q, isLoading: true, fetchStatus: "fetching" })).toEqual({
      isLoading: true,
      isError: false,
    });
  });

  it("is failed after an error, or when paused offline with nothing yet", () => {
    expect(optionsQueryState({ ...q, isError: true })).toEqual({ isLoading: false, isError: true });
    expect(optionsQueryState({ ...q, fetchStatus: "paused" })).toEqual({
      isLoading: false,
      isError: true,
    });
  });

  it("shows the data it has, even when a background refetch failed", () => {
    expect(optionsQueryState({ ...q, data: [], isError: true })).toEqual({
      isLoading: false,
      isError: false,
    });
  });

  it("is neither for a query that isn't enabled", () => {
    expect(optionsQueryState(q)).toEqual({ isLoading: false, isError: false });
  });
});
