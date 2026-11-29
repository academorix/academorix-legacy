import { Topic } from "encore.dev/pubsub";

export interface WidgetChangedV1 {
  version: 1;
  widgetId: string;
}

export interface WidgetArchivedV1 {
  version: 1;
  widgetId: string;
}

export const widgetChanged = new Topic<WidgetChangedV1>("widget-changed", {
  deliveryGuarantee: "at-least-once",
});
