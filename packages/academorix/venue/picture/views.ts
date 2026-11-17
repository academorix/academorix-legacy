/*
 * The fixed views of the picture test (T3, VENUE-3D-REQUIREMENTS 9.2): six per sample venue, by day and by night,
 * with the levels apart where a building has them. Changing a view changes every approved picture.
 */
export interface PictureView {
  key: string;
  hour: number;
  azimuth: number;
  polar: number;
  explode?: boolean;
}

export const PICTURE_VIEWS: PictureView[] = [
  { key: "noon", hour: 12, azimuth: -22, polar: 58 },
  { key: "evening", hour: 17, azimuth: -22, polar: 58 },
  { key: "dusk", hour: 17.75, azimuth: 150, polar: 62 },
  { key: "night", hour: 20.5, azimuth: -22, polar: 58 },
  { key: "above", hour: 12, azimuth: 0, polar: 2 },
  { key: "levels", hour: 15, azimuth: -30, polar: 60, explode: true },
];
