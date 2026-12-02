import { VenueWallView } from "@/components/wall/venue-wall-view";
import { VenueAccess } from "@/components/shell/venue-access";

/** `/venue/wall`: the reception screen, no shell (the route's `bare` handle). `facilities.view`. */
export function WallScreen() {
  return (
    <VenueAccess can="facilities.view">
      <VenueWallView />
    </VenueAccess>
  );
}
