import { useEffect, useState, type ReactElement } from "react";
import classes from "./NewGenAtmosphere.module.css";

/** One decorative scene per application, outside route and workspace lifecycles. */
export function NewGenAtmosphere({ enabled }: { enabled: boolean }): ReactElement | null {
  const [hidden, setHidden] = useState(() => document.hidden);
  useEffect(() => {
    const onVisibilityChange = () => setHidden(document.hidden);
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => document.removeEventListener("visibilitychange", onVisibilityChange);
  }, []);

  if (!enabled) return null;
  return (
    <div
      className={classes.atmosphere}
      aria-hidden="true"
      data-shell-scene
      data-newgen-atmosphere
      data-paused={hidden || undefined}
    >
      <div className={classes.fog} />
    </div>
  );
}
