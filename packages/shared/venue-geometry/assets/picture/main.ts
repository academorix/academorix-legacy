import { sampleVenue } from "../../src/core/samples/index";
import { createVenueView } from "../../src/core/scene/index";
import { PICTURE_VIEWS } from "./views";

/*
 * One picture of the picture test (T3): `?venue=<sample key>&view=<view key>`. Renders at a fixed size, with the
 * clock frozen and motion off, then sets `window.__pictureReady = true` for the script to take the shot.
 */
const q = new URLSearchParams(location.search);
const sample = sampleVenue(q.get("venue") ?? "downtown");
const pv = PICTURE_VIEWS.find((v) => v.key === (q.get("view") ?? "noon")) ?? PICTURE_VIEWS[0]!;
const w = window as unknown as {
  __pictureReady?: boolean;
  __pictureError?: string;
  __pictureInfo?: unknown;
};
const stage = document.getElementById("stage")!;
const view = sample
  ? createVenueView(stage, { reducedMotion: true, frozen: true, quality: "medium" })
  : null;
if (!sample || !view) {
  w.__pictureError = sample ? "no WebGL" : "unknown venue";
} else {
  const { buildMs, counts } = view.setModel(sample.model);
  view.setTime(pv.hour);
  view.setLevels({ explode: Boolean(pv.explode), isolate: null });
  if (pv.inside) view.setEye(pv.inside, pv.azimuth);
  else view.setPose(pv.azimuth, pv.polar);
  w.__pictureInfo = { buildMs, counts };
  const wait = () => {
    if (view.framesSinceModel() >= 8) w.__pictureReady = true;
    else requestAnimationFrame(wait);
  };
  requestAnimationFrame(wait);
}
