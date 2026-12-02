import { expect, test } from "vitest";
import { arrivals, effectFor, normaliseCode, waveDelay } from "../code-field-model";

test("folds Arabic-Indic digits to Latin and drops the rest", () => {
  expect(normaliseCode("١٢٣-456٧", 6)).toBe("123456");
  expect(normaliseCode("12 34 ab 56", 6)).toBe("123456");
  expect(normaliseCode("1234567", 6)).toBe("123456");
  expect(normaliseCode("۱۲۳ ۴۵۶", 6)).toBe("123456");
  expect(normaliseCode("\u200f١٢٣\u200e456", 6)).toBe("123456");
});

test("a paste arrives 90 ms apart, a single digit does not", () => {
  expect(arrivals("", "123456").map((a) => a.delay)).toEqual([0, 90, 180, 270, 360, 450]);
  expect(arrivals("12", "123456").map((a) => a.index)).toEqual([2, 3, 4, 5]);
  expect(arrivals("12", "123")).toEqual([]);
  expect(arrivals("123", "12")).toEqual([]);
});

test("the wave and the shake play once per change", () => {
  expect(effectFor("verifying", "valid")).toBe("wave");
  expect(effectFor("verifying", "invalid")).toBe("shake");
  expect(effectFor("invalid", "invalid")).toBe(null);
  expect(effectFor("invalid", "idle")).toBe(null);
  expect(waveDelay(3)).toBe(270);
});
