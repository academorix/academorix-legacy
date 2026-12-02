import { VenueEditorView } from "@/components/editor/venue-editor-view";
import { VenueAccess } from "@/components/shell/venue-access";

/** `/venue/:venueId/edit`: the editor (draw, trace, describe, publish, restore). `facilities.manage`. */
export function EditorScreen() {
  return (
    <VenueAccess can="facilities.manage">
      <VenueEditorView />
    </VenueAccess>
  );
}
