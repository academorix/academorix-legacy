export interface TrinketWire {
  id: string;
  name: string;
  kind: string;
}

export interface TrinketListWire {
  items: TrinketWire[];
}
