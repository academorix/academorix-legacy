import type { MapAcademiesView, RouteStop } from "@academorix/oversight-api";
import { describe, expect, it } from "vitest";

import { daySummary, visitsOfMap, visitsOfRoute } from "../visits.function";

const stop = (order: number, id: string, status: string): RouteStop =>
  ({
    order,
    placeApproximate: order === 2,
    canOpenChecklist: true,
    checklist: { items: 10, fromRecords: 2 },
    inspection: {
      id,
      number: `INS-${order}`,
      academy: { id: `ac-${id}`, name: { en: `Academy ${id}` } },
      branch: { id: `br-${id}`, name: { en: "Main" }, areaId: "a", at: [55, 25] },
      officeId: "o",
      kind: "planned",
      date: "2026-11-26",
      time: `0${order + 7}:00`,
      inspector: { id: "of-1", name: { en: "Inspector" } },
      status,
      findings: {},
      findingsTotal: 0,
      noticeToAcademy: true,
    },
  }) as unknown as RouteStop;

describe("the day's visits", () => {
  it("keeps the inspector's route in the order of the day", () => {
    const items = visitsOfRoute([stop(2, "b", "planned"), stop(1, "a", "next")]);
    expect(items.map((v) => v.id)).toEqual(["a", "b"]);
    expect(items[0]!.order).toBe(1);
    expect(items[1]!.placeApproximate).toBe(true);
  });

  it("reads an official's visits from the map view, by time", () => {
    const view = {
      inspections: [
        {
          id: "x",
          at: [1, 1],
          academy: { id: "1", name: { en: "X" } },
          time: "14:00",
          kind: "renewal",
          status: "planned",
        },
        {
          id: "y",
          at: [1, 1],
          academy: { id: "2", name: { en: "Y" } },
          time: "08:15",
          kind: "planned",
          status: "done",
        },
      ],
    } as unknown as MapAcademiesView;
    expect(visitsOfMap(view).map((v) => v.id)).toEqual(["y", "x"]);
    expect(visitsOfMap(undefined)).toEqual([]);
  });

  it("sums the day and finds the visit under way", () => {
    const items = visitsOfRoute([
      stop(1, "a", "done"),
      stop(2, "b", "on_site"),
      stop(3, "c", "next"),
      stop(4, "d", "cancelled"),
    ]);
    const s = daySummary(items);
    expect(s.total).toBe(3);
    expect(s.done).toBe(1);
    expect(s.current?.id).toBe("b");
  });
});
