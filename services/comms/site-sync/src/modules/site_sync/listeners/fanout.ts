import { Subscription } from "encore.dev/pubsub";
import { marketing } from "~encore/clients";

import { RoomRelay } from "../../../../../../lib/realtime/relay";
import { liveMarks, relayLog, relaySeq } from "../../../infra/cache";
import { siteFanout } from "../../../infra/topics";
import { SiteHub, type SiteEvent } from "../services/hub";

/*
 * This instance's site hub and relay. Loading, persisting and re-admission go through marketing's
 * internal endpoints from inside the stream handler, so they run as the connection's member
 * (tenant, `site.content.edit` re-read from iam, both flags and RLS all from that AuthData).
 */

let hubRef: SiteHub | null = null;

export const relay = new RoomRelay<SiteEvent>(
  { seq: relaySeq, log: relayLog },
  (m) => siteFanout.publish(m),
  (room, seq, ev) => hubRef?.deliver(room, seq, ev),
);

export const hub = new SiteHub(
  relay,
  {
    load: (compact) => marketing.siteLiveDocument({ compact }),
    save: (state) => marketing.saveSiteLiveDocument({ update: state }),
    access: () => marketing.siteLiveAccess(),
  },
  {
    held: async (tenant) => (await liveMarks.get({ tenant })) !== undefined,
    mark: async (tenant) => {
      await liveMarks.set({ tenant }, 1);
    },
  },
);
hubRef = hub;

export const materializeSiteFanout = async (m: {
  room: string;
  seq: number;
  origin: string;
  payload: string;
}) => relay.materialize(m);

export const fanoutLog = new Subscription(siteFanout, "site-sync-fanout-log", {
  handler: materializeSiteFanout,
});
