/** Pure signature-pad maths: a touch point in the laid-out box, scaled into the 300×100 path space. */
export function scalePoint(size: { w: number; h: number }, x: number, y: number): string {
  return `${((x / size.w) * 300).toFixed(1)} ${((y / size.h) * 100).toFixed(1)}`;
}

/**
 * The pad's drawing state outside React: the path in 300×100 space ("M… L…"), the laid-out size
 * and who to tell when a stroke ends. React reads it with `subscribe` / `getPath`.
 */
export interface SignaturePad {
  subscribe: (listener: () => void) => () => void;
  getPath: () => string;
  /** Finger down: start a new stroke ("M"). */
  grant: (x: number, y: number) => void;
  /** Finger moved: extend the stroke ("L"). */
  move: (x: number, y: number) => void;
  /** Finger up: hand the finished path to the listener set with `onRelease`. */
  release: () => void;
  /** Empty the pad (the caller reports the empty path itself). */
  clear: () => void;
  setSize: (w: number, h: number) => void;
  /** The latest receiver of the finished path (or "" when cleared). */
  onRelease: (receiver: (path: string) => void) => void;
}

export function createSignaturePad(): SignaturePad {
  let size = { w: 300, h: 100 };
  let path = "";
  let receiver: (path: string) => void = () => {};
  const listeners = new Set<() => void>();
  const emit = () => listeners.forEach((l) => l());
  return {
    subscribe: (listener) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    getPath: () => path,
    grant: (x, y) => {
      path = `${path} M${scalePoint(size, x, y)}`.trim();
      emit();
    },
    move: (x, y) => {
      path = `${path} L${scalePoint(size, x, y)}`;
      emit();
    },
    release: () => receiver(path),
    clear: () => {
      path = "";
      emit();
    },
    setSize: (w, h) => {
      size = { w, h };
    },
    onRelease: (next) => {
      receiver = next;
    },
  };
}
