import { VenueLiveView } from "@/components/live/venue-live-view";
import { VenueAccess } from "@/components/shell/venue-access";

/** `/venue`: the live page (plan or 3D, the hour slider, the list of spaces). `facilities.view`. */
export function LiveScreen() {
  return (
    <VenueAccess can="facilities.view">
      <VenueLiveView />
    </VenueAccess>
  );
}
