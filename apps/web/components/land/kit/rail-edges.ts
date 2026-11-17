/** Which arrows of a rail are off: the previous one at the row's start, the next one at its end. */
export interface RailEdges {
  start: boolean;
  end: boolean;
}

/** The first state: at the start, with more to show. */
export const RAIL_START: RailEdges = { start: true, end: false };

/** The edges after the row moved; the same object when nothing changed (no re-render). */
export function nextEdges(current: RailEdges, atStart: boolean, atEnd: boolean): RailEdges {
  return current.start === atStart && current.end === atEnd
    ? current
    : { start: atStart, end: atEnd };
}
