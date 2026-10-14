/**
 * Recorded Footbar responses, shaped exactly like the v1 spec (including its
 * looseness: `run_count`, `stop_and_go`, `acceleration` arrive as strings).
 * Values are synthetic; tokens are obviously fake placeholders — never paste a
 * real token here.
 */

export const TOKEN_RESPONSE = {
  access_token: "fixture-access-1",
  expires_in: 28800,
  token_type: "Bearer",
  scope: "read_from_trackers",
  refresh_token: "fixture-refresh-1",
  user: { id: 4812 },
};

export const REFRESHED_TOKEN_RESPONSE = {
  ...TOKEN_RESPONSE,
  access_token: "fixture-access-2",
  refresh_token: "fixture-refresh-2",
};

export const INVALID_GRANT = { error: "invalid_grant", error_description: "Invalid refresh token" };

export const PROFILE = {
  user_id: 4812,
  nickname: "Zak10",
  fav_foot: "r",
  fav_position: "cam",
  first_name: "Zakariya",
  last_name: "Haddad",
  gender: "m",
  d_o_b: "2014-03-02",
  profile_pic: "https://example.invalid/pic.png",
  age_category: "U13",
  height: 1.52,
  weight: 41.5,
  strength: "pac",
  country_flag: "https://example.invalid/bh.png",
};

export const SESSION_LIST = {
  count: 3,
  next: "https://api.footbar.com/v1/session/list/?page=2",
  previous: null,
  results: [
    {
      id: 90311,
      start_date: "2026-09-20T15:58:10Z",
      stop_date: "2026-09-20T17:26:40Z",
      title: "Training",
      location: { type: "Point", coordinates: [50.5577, 26.0667] },
      match_type: "tr",
      position: "cam",
      score_stars: 0,
      tracker_data: { tracker_mac: 20015998343, tracker_name: "Meteor-ESA-07" },
    },
    {
      id: 90377,
      start_date: "2026-09-21T09:45:00Z",
      stop_date: "2026-09-21T11:35:12Z",
      title: "vs Riffa Juniors",
      location: { type: "Point", coordinates: [50.5577, 26.0667] },
      match_type: "11",
      position: "st",
      score_stars: 3.8,
      tracker_data: { tracker_mac: 20015998343, tracker_name: "Meteor-ESA-07" },
    },
  ],
};

export const SESSION_DETAIL = {
  id: 90377,
  start_date: "2026-09-21T09:45:00Z",
  stop_date: "2026-09-21T11:35:12Z",
  playing_time: 4980.5,
  title: "vs Riffa Juniors",
  location: { type: "Point", coordinates: [50.5577, 26.0667] },
  match_type: "11",
  position: "st",
  score_stars: 3.8,
  distance: 6420.4,
  pass_count: 31,
  shot_count: 5,
  shot_speed: 24.6,
  avg_shot_speed: 19.2,
  dribble_count: 0,
  time_with_ball: 61.2,
  activity: 54.3,
  time_running: 3590.1,
  run_count: "47",
  sprint_count: 14,
  avg_sprint_speed: 7.1,
  sprint_speed: 8.42,
  hsr_plus: 712.9,
  stop_and_go: "6.4",
  acceleration: "2.05",
  distance_5min: [
    { index: "2026-09-21T09:45:00Z", low: 210, normal: 160, high: 22 },
    { index: "2026-09-21T09:50:00Z", low: 180, normal: 240, high: 61 },
    { index: "2026-09-21T09:55:00Z", low: 150, normal: 290, high: 74 },
  ],
  tracker_data: { tracker_mac: 20015998343, tracker_name: "Meteor-ESA-07" },
};

/** A training session where the spec's loose fields are empty / missing. */
export const SESSION_DETAIL_SPARSE = {
  id: 90311,
  start_date: "2026-09-20T15:58:10Z",
  stop_date: "2026-09-20T17:26:40Z",
  title: "Training",
  location: null,
  match_type: "tr",
  score_stars: 0,
  distance: 5120,
  pass_count: 12,
  shot_count: 0,
  shot_speed: null,
  sprint_count: 6,
  sprint_speed: 7.6,
  run_count: "",
  stop_and_go: null,
  distance_5min: [],
};

export const WEBHOOK_SESSION_CREATE = {
  object_type: "session",
  object_id: 90377,
  aspect_type: "create",
  updates: {},
  user_id: 4812,
  event_time: "2026-09-21T11:40:03Z",
};

export const WEBHOOK_DEAUTHORIZED = {
  object_type: "user",
  object_id: 4812,
  aspect_type: "update",
  updates: { authorized: "false" },
  user_id: 4812,
  event_time: "2026-09-22T08:00:00Z",
};

/** EPTS tracking as documented (`frame_id:timestamp:speed:high_acc:high_dec`), 1 Hz, 12 frames. */
export const EPTS_TRACKING =
  [
    "1:2026-09-21T09:45:00.000Z:0.5:0:0",
    "2:2026-09-21T09:45:01.000Z:1.5:0:0",
    "3:2026-09-21T09:45:02.000Z:3.0:1:0",
    "4:2026-09-21T09:45:03.000Z:5.0:1:0",
    "5:2026-09-21T09:45:04.000Z:6.0:0:0",
    "6:2026-09-21T09:45:05.000Z:7.5:0:0",
    "7:2026-09-21T09:45:06.000Z:8.2:0:0",
    "8:2026-09-21T09:45:07.000Z:6.0:0:1",
    "9:2026-09-21T09:45:08.000Z:3.0:0:1",
    "10:2026-09-21T09:45:09.000Z:1.0:0:0",
    // 5 s sensor gap — not integrated
    "11:2026-09-21T09:45:14.000Z:4.5:1:0",
    "12:2026-09-21T09:45:15.000Z:4.0:0:0",
  ].join("\n") + "\n";

/** EPTS events (`timestamp,type,value,extra…`) for a game session. */
export const EPTS_EVENTS = [
  "timestamp,type,value,gesture_other,gesture_pass,gesture_run,gesture_shot,gesture_stance,gesture_walk",
  "2026-09-21T09:45:00.000Z,game_phase,beg",
  "2026-09-21T09:45:00.000Z,gesture,walk,0.05,0.0,0.1,0.0,0.05,0.8",
  "2026-09-21T09:45:30.000Z,gesture,run,0.05,0.0,0.85,0.0,0.0,0.1",
  "2026-09-21T09:46:30.000Z,gesture,pass,0.0,0.9,0.05,0.05,0.0,0.0",
  "2026-09-21T09:46:31.000Z,gesture,run,0.1,0.0,0.8,0.0,0.0,0.1",
  "2026-09-21T09:47:10.000Z,shot,24.6",
  "2026-09-21T09:47:10.000Z,gesture,shot,0.0,0.05,0.0,0.95,0.0,0.0",
  "2026-09-21T09:47:11.000Z,gesture,rest,0.2,0.0,0.0,0.0,0.6,0.2",
  "2026-09-21T10:30:00.000Z,game_phase,ht",
  "2026-09-21T10:40:00.000Z,game_phase,pp",
  "2026-09-21T10:52:00.000Z,shot,19.1",
  "2026-09-21T11:30:00.000Z,game_phase,end",
  "garbage line",
].join("\n");

export const EPTS_METADATA = `<?xml version="1.0" encoding="UTF-8"?>
<Metadata xmlns="urn:fifa:epts">
  <GlobalConfig><FrameRate>10</FrameRate><Timezone>Asia/Bahrain</Timezone></GlobalConfig>
  <Sessions>
    <Session id="90377">
      <Title>vs Riffa Juniors</Title>
      <Start>2026-09-21T09:45:00Z</Start>
      <Stop>2026-09-21T11:35:12Z</Stop>
      <MatchType>11</MatchType>
      <PositionPlayed>st</PositionPlayed>
    </Session>
  </Sessions>
  <Players>
    <Player id="4812"><FirstName>Zakariya</FirstName><DateOfBirth>2014-03-02</DateOfBirth><Height>1.52</Height><Weight>41.5</Weight></Player>
  </Players>
  <DataFormatSpecifications>
    <DataFormatSpecification id="tracking">
      <Channel id="frame_id"/><Channel id="timestamp"/><Channel id="speed"/><Channel id="high_acc"/><Channel id="high_dec"/>
    </DataFormatSpecification>
    <DataFormatSpecification id="events">
      <Channel id="timestamp"/><Channel id="type"/><Channel id="value"/><Channel id="extra"/>
    </DataFormatSpecification>
  </DataFormatSpecifications>
</Metadata>`;
