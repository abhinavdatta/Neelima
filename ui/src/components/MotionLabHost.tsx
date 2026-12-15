// Mount guard for the developer animation laboratory.
//
// Nothing is rendered until Developer Mode dispatches the unlock event, so an
// ordinary session never parses the laboratory chunk, its audit table or its
// styles. The lab has no shortcut and no entry in the application chrome.
import { lazy, Suspense } from "preact/compat";
import { useEffect, useState } from "preact/hooks";
import { MOTION_LAB_UNLOCK_EVENT } from "../motion/labUnlock";

const MotionLab = lazy(() => import("./MotionLab").then((module) => ({ default: module.MotionLab })));

export function MotionLabHost() {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const unlock = () => setOpen(true);
    window.addEventListener(MOTION_LAB_UNLOCK_EVENT, unlock);
    return () => window.removeEventListener(MOTION_LAB_UNLOCK_EVENT, unlock);
  }, []);

  if (!open) return null;
  return (
    <Suspense fallback={null}>
      <MotionLab onClose={() => setOpen(false)} />
    </Suspense>
  );
}

export default MotionLabHost;
