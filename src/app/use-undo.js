import { useEffect, useState } from "react";
import { listUndo, subscribeUndo } from "./undo.js";

// The toast container renders whatever the store holds; keeping the subscription in a
// hook means the store stays framework-free and testable in Node.
export function useUndoToasts() {
  const [toasts, setToasts] = useState(() => listUndo());
  useEffect(() => subscribeUndo(setToasts), []);
  return toasts;
}
