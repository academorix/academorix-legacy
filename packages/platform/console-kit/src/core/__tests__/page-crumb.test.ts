import { expect, test } from "vitest";
import { createCrumbStore, crumbLabel } from "../page-crumb";

test("a crumb is the trimmed label, or null when there is nothing to show", () => {
  expect(crumbLabel("  Sam Khan ")).toBe("Sam Khan");
  expect(crumbLabel("")).toBe(null);
  expect(crumbLabel("   ")).toBe(null);
  expect(crumbLabel(null)).toBe(null);
  expect(crumbLabel(undefined)).toBe(null);
});

test("the store holds one crumb and tells listeners only on a real change", () => {
  const store = createCrumbStore();
  let calls = 0;
  const stop = store.subscribe(() => calls++);
  expect(store.get()).toBe(null);
  store.set("Main pitch");
  expect(store.get()).toBe("Main pitch");
  store.set("Main pitch");
  expect(calls).toBe(1);
  store.set(null);
  expect(store.get()).toBe(null);
  expect(calls).toBe(2);
  stop();
  store.set("Court 2");
  expect(calls).toBe(2);
});
