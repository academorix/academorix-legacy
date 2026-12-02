import { VenueBenchView } from "@/components/bench/venue-bench-view";
import { VenueAccess } from "@/components/shell/venue-access";

/** `/venue/bench`: the developer bench (plan and 3D side by side with the checks). `facilities.manage`. */
export function BenchScreen() {
  return (
    <VenueAccess can="facilities.manage">
      <VenueBenchView />
    </VenueAccess>
  );
}
