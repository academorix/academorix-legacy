import type { Building, Opening, Rect, Space, VenueModel } from "../model/model";

/*
 * The sample venues (T1, VENUE-3D-REQUIREMENTS section 9.2). Invented places, kept in the code: every change
 * rebuilds all of them. Downtown Sports Park and Marina Aquatics Centre come from the design lab
 * (labs/venue-3d, moved from plan pixels to metres; the basketball court grew to its FIBA clear zone);
 * Al Ain North carries the Planner's three options. A real academy's venue never goes in here.
 */

type SpaceIn = Omit<Space, "resourceId" | "rotation" | "buildingId" | "level"> &
  Partial<Pick<Space, "rotation" | "buildingId" | "level">>;
const space = (s: SpaceIn): Space => ({
  resourceId: null,
  rotation: 0,
  buildingId: null,
  level: null,
  ...s,
});
const inBuilding = (buildingId: string, level: number, s: SpaceIn): Space =>
  space({ ...s, buildingId, level });

const rectOutline = (x0: number, y0: number, x1: number, y1: number): [number, number][] => [
  [x0, y0],
  [x1, y0],
  [x1, y1],
  [x0, y1],
];

function building(
  id: string,
  name: string,
  rect: Rect,
  levels: Building["levels"],
  openings: Opening[],
  roof: Building["roof"] = { type: "flat", rise: 0 },
  cores: Building["cores"] = [],
): Building {
  return { id, name, rect, roof, levels, cores, openings };
}

// --- 1. Downtown Sports Park: outdoor, mixed sports ----------------------------------------------

export const downtown: VenueModel = {
  schema: 1,
  name: "Downtown Sports Park",
  plot: {
    size: [120, 80],
    outline: rectOutline(1, 1, 119, 79),
    pin: { lat: 25.187, lng: 55.307 },
    bearingDeg: 0,
    wall: { height: 2.4, thickness: 0.3 },
    road: { edge: 2, width: 9 },
    planting: { palms: 26, shrubs: 70, seed: 7 },
  },
  buildings: [
    building(
      "dojo",
      "Dojo",
      [102, 4, 15, 12],
      [{ id: "G", name: "Ground", short: "G", height: 4.8 }],
      [
        { side: "W", level: 0, a: 0.4, b: 0.6, type: "door" },
        { side: "S", level: 0, a: 0.15, b: 0.85, type: "glass", sill: 1.1, head: 3.4 },
        { side: "N", level: 0, a: 0.2, b: 0.8, type: "glass", sill: 3.0, head: 4.2 },
      ],
    ),
    building(
      "pool-hall",
      "Pool hall",
      [72, 44, 30, 18],
      [{ id: "G", name: "Ground", short: "G", height: 7.2 }],
      [
        { side: "N", level: 0, a: 0.1, b: 0.16, type: "door" },
        { side: "N", level: 0, a: 0.22, b: 0.94, type: "glass", sill: 4.4, head: 6.6 },
        { side: "S", level: 0, a: 0.06, b: 0.94, type: "glass", sill: 4.4, head: 6.6 },
        { side: "W", level: 0, a: 0.15, b: 0.85, type: "glass", sill: 1.2, head: 5.8 },
      ],
      { type: "gable", rise: 2.6 },
    ),
    building(
      "reception",
      "Reception",
      [104, 44, 13, 18],
      [{ id: "G", name: "Ground", short: "G", height: 4.2 }],
      [
        { side: "S", level: 0, a: 0.1, b: 0.9, type: "glassfront", sill: 0, head: 3.5 },
        { side: "W", level: 0, a: 0.55, b: 0.9, type: "glass", sill: 1.0, head: 3.2 },
        { side: "E", level: 0, a: 0.55, b: 0.9, type: "glass", sill: 1.0, head: 3.2 },
        { side: "N", level: 0, a: 0.44, b: 0.56, type: "door" },
      ],
    ),
  ],
  spaces: [
    space({
      id: "pitch-1",
      name: "Pitch 1",
      kind: "football",
      use: "Football, 7-a-side",
      rect: [4, 4, 60, 40],
      group: true,
    }),
    space({
      id: "pitch-1a",
      name: "Pitch 1, half A",
      kind: "part",
      use: "Football, 7-a-side",
      rect: [4, 4, 30, 40],
      parentId: "pitch-1",
    }),
    space({
      id: "pitch-1b",
      name: "Pitch 1, half B",
      kind: "part",
      use: "Football, 7-a-side",
      rect: [34, 4, 30, 40],
      parentId: "pitch-1",
    }),
    space({
      id: "pitch-2",
      name: "Pitch 2",
      kind: "futsal",
      use: "Football, 5-a-side",
      rect: [4, 50, 40, 20],
      spec: { inset: 1.4 },
    }),
    space({ id: "padel-1", name: "Padel 1", kind: "padel", use: "Padel", rect: [45, 50, 20, 10] }),
    space({ id: "padel-2", name: "Padel 2", kind: "padel", use: "Padel", rect: [45, 62, 20, 10] }),
    space({
      id: "court-b",
      name: "Basketball court",
      kind: "basketball",
      use: "Basketball",
      rect: [68, 1.5, 32, 19],
    }),
    space({
      id: "court-t",
      name: "Tennis court",
      kind: "tennis",
      use: "Tennis",
      rect: [70, 22, 36, 18],
    }),
    inBuilding("dojo", 0, {
      id: "dojo",
      name: "Dojo",
      kind: "mat-hall",
      use: "Karate and gymnastics",
      rect: [102, 4, 15, 12],
    }),
    inBuilding("pool-hall", 0, {
      id: "pool",
      name: "Pool",
      kind: "pool-hall",
      use: "Swimming, 25 m, 6 lanes",
      rect: [72, 44, 30, 18],
    }),
    inBuilding("reception", 0, {
      id: "reception",
      name: "Reception",
      kind: "reception",
      use: "Front desk and changing rooms",
      rect: [104, 44, 13, 18],
      spec: { bands: [7.56, 12.96] },
    }),
    space({
      id: "pickup",
      name: "Pickup zone",
      kind: "pickup",
      use: "Drop-off and pickup lane",
      rect: [72, 66, 45, 9],
    }),
  ],
  paths: [
    {
      id: "p1",
      width: 1.4,
      points: [
        [66.5, 4],
        [66.5, 76],
      ],
    },
    {
      id: "p2",
      width: 1.4,
      points: [
        [4, 47],
        [66.5, 47],
      ],
    },
    {
      id: "p3",
      width: 1.4,
      points: [
        [66.5, 42],
        [117, 42],
      ],
    },
    {
      id: "p4",
      width: 1.4,
      points: [
        [101, 4],
        [101, 21],
      ],
    },
    {
      id: "p5",
      width: 1.4,
      points: [
        [110.5, 64],
        [110.5, 42],
      ],
    },
  ],
  gates: [
    {
      id: "gate-a",
      name: "Gate A",
      note: "Main gate, by the pickup zone",
      edge: 2,
      at: 8.5,
      width: 7,
    },
    {
      id: "gate-b",
      name: "Gate B",
      note: "Side gate, between the pitches",
      edge: 3,
      at: 32,
      width: 3.6,
    },
  ],
  fixtures: [{ id: "aid-1", kind: "first-aid", at: [113, 41], name: "First aid, by reception" }],
};

// --- 2. Marina Aquatics Centre: one building, three levels, a pool ------------------------------

export const marina: VenueModel = {
  schema: 1,
  name: "Marina Aquatics Centre",
  plot: {
    size: [100, 70],
    outline: rectOutline(1, 1, 99, 69),
    pin: { lat: 25.08, lng: 55.14 },
    bearingDeg: 0,
    wall: { height: 2.2, thickness: 0.3 },
    road: { edge: 2, width: 9 },
    planting: { palms: 18, shrubs: 50, seed: 11 },
  },
  buildings: [
    building(
      "centre",
      "Aquatics Centre",
      [20, 13, 50, 30],
      [
        { id: "G", name: "Ground", short: "G", height: 5, enclose: [[20, 13, 50, 30]] },
        {
          id: "1",
          name: "Level 1",
          short: "1",
          height: 4.5,
          enclose: [[20, 13, 50, 30]],
          voids: [[20, 13, 32, 22]],
        },
        {
          id: "2",
          name: "Roof level",
          short: "2",
          height: 4,
          enclose: [[52, 13, 18, 30]],
          deck: [20, 13, 32, 30],
        },
      ],
      [
        { side: "S", level: 0, a: 0.04, b: 0.58, type: "glass", sill: 0.5, head: 4.2 },
        { side: "S", level: 0, a: 0.66, b: 0.94, type: "glassfront", sill: 0, head: 4.0 },
        { side: "N", level: 0, a: 0.04, b: 0.58, type: "glass", sill: 2.6, head: 4.4 },
        { side: "W", level: 0, a: 0.15, b: 0.85, type: "glass", sill: 1.4, head: 4.2 },
        { side: "S", level: 1, a: 0.03, b: 0.62, type: "glass", sill: 0.5, head: 3.9 },
        { side: "N", level: 1, a: 0.04, b: 0.62, type: "glass", sill: 1.0, head: 3.8 },
        { side: "W", level: 1, a: 0.1, b: 0.9, type: "glass", sill: 1.0, head: 3.8 },
        { side: "E", level: 1, a: 0.08, b: 0.92, type: "glass", sill: 1.0, head: 3.6 },
        { side: "N", level: 2, a: 0.66, b: 0.95, type: "glass", sill: 0.8, head: 3.4 },
        { side: "E", level: 2, a: 0.08, b: 0.92, type: "glass", sill: 0.8, head: 3.4 },
        { side: "S", level: 2, a: 0.66, b: 0.95, type: "glass", sill: 0.8, head: 3.4 },
      ],
      { type: "flat", rise: 0 },
      [
        { id: "stairs", kind: "stairs", rect: [52, 27, 3, 5] },
        { id: "lift", kind: "lift", rect: [55, 27, 2, 5] },
      ],
    ),
  ],
  spaces: [
    inBuilding("centre", 0, {
      id: "pool",
      name: "Pool hall",
      kind: "pool-hall",
      use: "Swimming, 25 m, 6 lanes",
      rect: [20, 13, 32, 30],
      levels: [0, 1],
      spec: { pool: [3.5, 4, 25, 12.5] },
    }),
    inBuilding("centre", 0, {
      id: "reception",
      name: "Reception",
      kind: "reception",
      use: "Front desk",
      rect: [52, 32, 18, 11],
    }),
    inBuilding("centre", 0, {
      id: "changing",
      name: "Changing rooms",
      kind: "changing",
      use: "Changing rooms and lockers",
      rect: [52, 13, 18, 14],
    }),
    inBuilding("centre", 1, {
      id: "studio-1",
      name: "Studio 1",
      kind: "studio",
      use: "Dance and movement",
      rect: [52, 13, 18, 14],
    }),
    inBuilding("centre", 1, {
      id: "studio-2",
      name: "Studio 2",
      kind: "studio",
      use: "Yoga and stretch",
      rect: [52, 32, 18, 11],
      spec: { mats: true },
    }),
    inBuilding("centre", 1, {
      id: "gallery",
      name: "Viewing gallery",
      kind: "gallery",
      use: "Open to the pool below",
      rect: [20, 35, 32, 8],
      spec: { openSide: 0 },
    }),
    inBuilding("centre", 2, {
      id: "fitness",
      name: "Fitness room",
      kind: "fitness",
      use: "Strength and cardio",
      rect: [52, 13, 18, 30],
    }),
    inBuilding("centre", 2, {
      id: "roof-padel",
      name: "Roof padel court",
      kind: "padel",
      use: "Padel, open air",
      rect: [26, 23, 20, 10],
    }),
  ],
  paths: [
    {
      id: "p1",
      width: 2.2,
      points: [
        [45, 69],
        [45, 53],
        [61, 53],
        [61, 43],
      ],
    },
    {
      id: "p2",
      width: 1.4,
      points: [
        [45, 53],
        [21.5, 53],
        [21.5, 43],
      ],
    },
  ],
  gates: [
    { id: "gate-main", name: "Main gate", note: "Forecourt entrance", edge: 2, at: 54, width: 8 },
  ],
  fixtures: [
    { id: "aid-1", kind: "defibrillator", at: [66, 46], name: "Defibrillator, by the entrance" },
  ],
};

// --- 3. Al Ain Football Centre ----------------------------------------------------------------------

export const alAinFootball: VenueModel = {
  schema: 1,
  name: "Al Ain Football Centre",
  plot: {
    size: [140, 100],
    outline: rectOutline(0, 0, 140, 100),
    pin: { lat: 24.207, lng: 55.744 },
    bearingDeg: 0,
    wall: { height: 2.4, thickness: 0.3 },
    road: { edge: 2, width: 10 },
    planting: { palms: 20, shrubs: 40, seed: 23 },
  },
  buildings: [
    building(
      "clubhouse",
      "Clubhouse",
      [72, 56, 30, 18],
      [{ id: "G", name: "Ground", short: "G", height: 4.2 }],
      [
        { side: "S", level: 0, a: 0.1, b: 0.45, type: "glassfront", sill: 0, head: 3.4 },
        { side: "N", level: 0, a: 0.2, b: 0.3, type: "door" },
        { side: "N", level: 0, a: 0.6, b: 0.9, type: "glass", sill: 1.2, head: 3.2 },
      ],
    ),
  ],
  spaces: [
    space({
      id: "pitch-1",
      name: "Pitch 1",
      kind: "football",
      use: "Football, 7-a-side",
      rect: [4, 4, 63, 43],
      group: true,
    }),
    space({
      id: "pitch-1a",
      name: "Pitch 1, half A",
      kind: "part",
      rect: [4, 4, 31.5, 43],
      parentId: "pitch-1",
    }),
    space({
      id: "pitch-1b",
      name: "Pitch 1, half B",
      kind: "part",
      rect: [35.5, 4, 31.5, 43],
      parentId: "pitch-1",
    }),
    space({
      id: "pitch-2",
      name: "Pitch 2",
      kind: "football",
      use: "Football, 7-a-side",
      rect: [4, 51, 63, 43],
    }),
    space({ id: "five-1", name: "Five-a-side 1", kind: "futsal", rect: [72, 4, 40, 20] }),
    space({ id: "five-2", name: "Five-a-side 2", kind: "futsal", rect: [72, 28, 40, 20] }),
    inBuilding("clubhouse", 0, {
      id: "reception",
      name: "Reception",
      kind: "reception",
      rect: [72, 56, 14, 18],
    }),
    inBuilding("clubhouse", 0, {
      id: "changing",
      name: "Changing rooms",
      kind: "changing",
      rect: [86, 56, 16, 18],
    }),
    space({ id: "pickup", name: "Pickup zone", kind: "pickup", rect: [72, 82, 45, 9] }),
  ],
  paths: [
    {
      id: "p1",
      width: 2,
      points: [
        [69.5, 2],
        [69.5, 98],
      ],
    },
    {
      id: "p2",
      width: 1.6,
      points: [
        [69.5, 51],
        [130, 51],
      ],
    },
  ],
  gates: [
    { id: "gate-main", name: "Main gate", note: "By the pickup zone", edge: 2, at: 20, width: 7 },
  ],
  fixtures: [{ id: "aid-1", kind: "first-aid", at: [104, 60], name: "First aid" }],
};

// --- 4. Al Ain North: the Planner's three options on one 100 x 60 m plot --------------------------

function alAinNorth(option: "A" | "B" | "C"): VenueModel {
  const club = (x: number, y: number) =>
    building(
      "clubhouse",
      "Clubhouse",
      [x, y, 12, 10],
      [{ id: "G", name: "Ground", short: "G", height: 4 }],
      [
        { side: "N", level: 0, a: 0.35, b: 0.6, type: "door" },
        { side: "S", level: 0, a: 0.15, b: 0.85, type: "glass", sill: 1, head: 3 },
      ],
    );
  const bigPitch = [
    // 60 x 40 m with the 3 m run-off of the sample rule set, in halves A and B
    space({
      id: "pitch-1",
      name: "Pitch 60 x 40",
      kind: "football",
      rect: [0, 0, 66, 46],
      group: true,
      spec: { inset: 3 },
    }),
    space({
      id: "pitch-1a",
      name: "Pitch 60 x 40, half A",
      kind: "part",
      rect: [0, 0, 33, 46],
      parentId: "pitch-1",
    }),
    space({
      id: "pitch-1b",
      name: "Pitch 60 x 40, half B",
      kind: "part",
      rect: [33, 0, 33, 46],
      parentId: "pitch-1",
    }),
  ];
  const small = (id: string, name: string, rect: Rect, rotation = 0) =>
    space({
      id,
      name,
      kind: "football",
      rect,
      rotation,
      spec: { inset: 3, circle: 3, box: [5, 10], goal: [0.8, 3], masts: 2, mastHeight: 11 },
    });
  let spaces: Space[];
  let clubAt: [number, number];
  if (option === "A") {
    // The 40 x 20 pitch stands across the plot, turned a quarter: 66 + 26 = 92 m, 8 m spare.
    spaces = [...bigPitch, small("pitch-2", "Pitch 40 x 20", [56, 10, 46, 26], 90)];
    clubAt = [3, 48];
  } else if (option === "B") {
    spaces = [
      ...bigPitch,
      space({ id: "padel-1", name: "Padel 1", kind: "padel", rect: [72, 6, 20, 10] }),
      space({ id: "padel-2", name: "Padel 2", kind: "padel", rect: [72, 22, 20, 10] }),
    ];
    clubAt = [3, 48];
  } else {
    spaces = [
      small("pitch-a", "Pitch 40 x 20 A", [0, 0, 46, 26]),
      small("pitch-b", "Pitch 40 x 20 B", [0, 28, 46, 26]),
      space({ id: "padel-1", name: "Padel 1", kind: "padel", rect: [52, 4, 20, 10] }),
      space({ id: "padel-2", name: "Padel 2", kind: "padel", rect: [52, 18, 20, 10] }),
      space({ id: "padel-3", name: "Padel 3", kind: "padel", rect: [52, 32, 20, 10] }),
    ];
    clubAt = [80, 46];
  }
  spaces.push(
    inBuilding("clubhouse", 0, {
      id: "clubhouse-room",
      name: "Clubhouse",
      kind: "reception",
      rect: [clubAt[0], clubAt[1], 12, 10],
    }),
  );
  return {
    schema: 1,
    name: `Al Ain North, option ${option}`,
    plot: {
      size: [100, 60],
      outline: rectOutline(0, 0, 100, 60),
      pin: { lat: 24.262, lng: 55.71 },
      bearingDeg: 0,
      wall: { height: 2.2, thickness: 0.25 },
      road: { edge: 2, width: 8 },
      planting: { palms: 6, shrubs: 14, seed: 31 },
    },
    buildings: [club(clubAt[0], clubAt[1])],
    spaces,
    paths: [
      {
        id: "p1",
        width: 2,
        points: [
          [30, 60],
          [30, 50],
        ],
      },
    ],
    gates: [{ id: "gate", name: "Gate", edge: 2, at: 70, width: 6 }],
    fixtures: [],
  };
}
export const alAinNorthA = alAinNorth("A");
export const alAinNorthB = alAinNorth("B");
export const alAinNorthC = alAinNorth("C");

// --- 5. A one-room dojo ------------------------------------------------------------------------------

export const dojo: VenueModel = {
  schema: 1,
  name: "Corner Dojo",
  plot: {
    size: [30, 24],
    outline: rectOutline(0, 0, 30, 24),
    pin: { lat: 25.27, lng: 55.33 },
    bearingDeg: 20,
    wall: { height: 1.8, thickness: 0.25 },
    road: { edge: 2, width: 8 },
    planting: { palms: 2, shrubs: 8, seed: 5 },
  },
  buildings: [
    building(
      "dojo",
      "Dojo",
      [5, 4, 20, 14],
      [{ id: "G", name: "Ground", short: "G", height: 4.5 }],
      [
        { side: "S", level: 0, a: 0.42, b: 0.58, type: "door" },
        { side: "S", level: 0, a: 0.06, b: 0.36, type: "glass", sill: 1, head: 3.2 },
        { side: "E", level: 0, a: 0.15, b: 0.85, type: "glass", sill: 2.4, head: 3.8 },
      ],
    ),
  ],
  spaces: [
    inBuilding("dojo", 0, {
      id: "mat",
      name: "Dojo",
      kind: "mat-hall",
      use: "Karate",
      rect: [5, 4, 20, 14],
      spec: { mat: [2, 2, 16, 10] },
    }),
  ],
  paths: [
    {
      id: "p1",
      width: 1.6,
      points: [
        [15, 24],
        [15, 18],
      ],
    },
  ],
  gates: [{ id: "gate", name: "Gate", edge: 2, at: 15, width: 3 }],
  fixtures: [{ id: "aid-1", kind: "first-aid", at: [6, 19], name: "First aid" }],
};

// --- 6. A campus of 30 spaces ------------------------------------------------------------------------

export const campus: VenueModel = (() => {
  const s: Space[] = [
    space({ id: "football-a", name: "Pitch A", kind: "football", rect: [4, 4, 63, 43] }),
    space({ id: "football-b", name: "Pitch B", kind: "football", rect: [71, 4, 63, 43] }),
    space({ id: "five-1", name: "Five-a-side 1", kind: "futsal", rect: [138, 4, 40, 20] }),
    space({ id: "five-2", name: "Five-a-side 2", kind: "futsal", rect: [138, 27, 40, 20] }),
  ];
  for (let i = 0; i < 3; i++)
    s.push(
      space({
        id: `tennis-${i + 1}`,
        name: `Tennis ${i + 1}`,
        kind: "tennis",
        rect: [4 + i * 40, 52, 36, 18],
      }),
    );
  for (let i = 0; i < 2; i++)
    s.push(
      space({
        id: `basketball-${i + 1}`,
        name: `Basketball ${i + 1}`,
        kind: "basketball",
        rect: [124 + i * 36, 52, 32, 19],
      }),
    );
  for (let i = 0; i < 6; i++)
    s.push(
      space({
        id: `padel-${i + 1}`,
        name: `Padel ${i + 1}`,
        kind: "padel",
        rect: [4 + i * 24, 76, 20, 10],
      }),
    );
  s.push(
    inBuilding("hall", 0, {
      id: "multi-use",
      name: "Multi-use hall",
      kind: "multi-use",
      rect: [150, 76, 34, 30],
    }),
    inBuilding("hall", 0, {
      id: "studio-g1",
      name: "Studio G1",
      kind: "studio",
      rect: [184, 76, 26, 15],
    }),
    inBuilding("hall", 0, {
      id: "fitness",
      name: "Fitness room",
      kind: "fitness",
      rect: [184, 91, 26, 15],
    }),
    inBuilding("hall", 1, {
      id: "studio-11",
      name: "Studio 1.1",
      kind: "studio",
      rect: [150, 76, 30, 15],
      spec: { mats: true },
    }),
    inBuilding("hall", 1, {
      id: "studio-12",
      name: "Studio 1.2",
      kind: "studio",
      rect: [150, 91, 30, 15],
    }),
    inBuilding("hall", 1, {
      id: "mats",
      name: "Mat hall",
      kind: "mat-hall",
      rect: [180, 76, 30, 30],
      spec: { mat: [3, 3, 24, 24] },
    }),
    inBuilding("pool", 0, {
      id: "pool",
      name: "Pool",
      kind: "pool-hall",
      rect: [4, 112, 40, 22],
      spec: { pool: [7.5, 4.75, 25, 12.5], lanes: 5 },
    }),
    inBuilding("club", 0, {
      id: "reception",
      name: "Reception",
      kind: "reception",
      rect: [50, 112, 20, 22],
    }),
    inBuilding("club", 0, {
      id: "changing",
      name: "Changing rooms",
      kind: "changing",
      rect: [70, 112, 20, 11],
    }),
    inBuilding("club", 0, { id: "store", name: "Store", kind: "store", rect: [70, 123, 20, 11] }),
    space({ id: "pickup", name: "Pickup zone", kind: "pickup", rect: [96, 112, 45, 9] }),
    space({ id: "car-park", name: "Car park", kind: "car-park", rect: [96, 124, 45, 20] }),
    space({
      id: "volleyball",
      name: "Beach volleyball",
      kind: "volleyball",
      rect: [146, 112, 24, 15],
    }),
    space({ id: "track", name: "Sprint straight", kind: "track", rect: [4, 146, 100, 10] }),
    space({ id: "canopy", name: "Shade canopy", kind: "canopy", rect: [176, 112, 10, 6] }),
  );
  const door = (side: Opening["side"], level = 0): Opening => ({
    side,
    level,
    a: 0.45,
    b: 0.55,
    type: "door",
  });
  const glass = (side: Opening["side"], level = 0): Opening => ({
    side,
    level,
    a: 0.1,
    b: 0.9,
    type: "glass",
    sill: 1,
    head: 3.2,
  });
  return {
    schema: 1,
    name: "Sports Campus (30 spaces)",
    plot: {
      size: [220, 160],
      outline: rectOutline(0, 0, 220, 160),
      pin: { lat: 25.03, lng: 55.2 },
      bearingDeg: 0,
      wall: { height: 2.4, thickness: 0.3 },
      road: { edge: 2, width: 10 },
      planting: { palms: 40, shrubs: 60, seed: 41 },
    },
    buildings: [
      building(
        "hall",
        "Sports hall",
        [150, 76, 60, 30],
        [
          { id: "G", name: "Ground", short: "G", height: 6 },
          { id: "1", name: "Level 1", short: "1", height: 4.5 },
        ],
        [door("S"), glass("N"), glass("W", 1), glass("E", 1)],
        { type: "flat", rise: 0 },
        [{ id: "stairs", kind: "stairs", rect: [181, 104, 3, 2] }],
      ),
      building(
        "pool",
        "Pool hall",
        [4, 112, 40, 22],
        [{ id: "G", name: "Ground", short: "G", height: 7 }],
        [door("N"), glass("S")],
        { type: "gable", rise: 2.4 },
      ),
      building(
        "club",
        "Clubhouse",
        [50, 112, 40, 22],
        [{ id: "G", name: "Ground", short: "G", height: 4.2 }],
        [door("N"), glass("S")],
      ),
    ],
    spaces: s,
    paths: [
      {
        id: "p1",
        width: 3,
        points: [
          [2, 49.5],
          [218, 49.5],
        ],
      },
      {
        id: "p2",
        width: 3,
        points: [
          [2, 108.5],
          [218, 108.5],
        ],
      },
      {
        id: "p3",
        width: 3,
        points: [
          [110, 158],
          [110, 108.5],
        ],
      },
    ],
    gates: [{ id: "gate-main", name: "Main gate", edge: 2, at: 110, width: 8 }],
    fixtures: [{ id: "aid-1", kind: "first-aid", at: [94, 110] }],
  };
})();

export interface SampleVenue {
  key: string;
  label: string;
  blurb: string;
  model: VenueModel;
}

/** The sample venues, in the order the bench lists them. */
export const SAMPLE_VENUES: SampleVenue[] = [
  {
    key: "downtown",
    label: "Downtown Sports Park",
    blurb: "Outdoor, mixed sports, three buildings, two gates",
    model: downtown,
  },
  {
    key: "marina",
    label: "Marina Aquatics Centre",
    blurb: "One building, three levels, a pool and a roof padel court",
    model: marina,
  },
  {
    key: "al-ain-football",
    label: "Al Ain Football Centre",
    blurb: "Two pitches, two five-a-side pitches, a clubhouse",
    model: alAinFootball,
  },
  {
    key: "al-ain-north-a",
    label: "Al Ain North, option A",
    blurb: "Planner: football first",
    model: alAinNorthA,
  },
  {
    key: "al-ain-north-b",
    label: "Al Ain North, option B",
    blurb: "Planner: mixed",
    model: alAinNorthB,
  },
  {
    key: "al-ain-north-c",
    label: "Al Ain North, option C",
    blurb: "Planner: courts",
    model: alAinNorthC,
  },
  { key: "dojo", label: "Corner Dojo", blurb: "A one-room dojo", model: dojo },
  { key: "campus", label: "Sports Campus", blurb: "Thirty spaces, three buildings", model: campus },
];

export const sampleVenue = (key: string) => SAMPLE_VENUES.find((v) => v.key === key) ?? null;
