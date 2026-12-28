type Listener = () => void;

const listeners = new Set<Listener>();

/** Notifies open ink tool popovers that the user started drawing on the ink surface. */
export function notifyInkDrawStart() {
  for (const listener of listeners) {
    listener();
  }
}

/** Subscribes to ink surface draw starts so open tool popovers can dismiss immediately. */
export function onInkDrawStart(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
