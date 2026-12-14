import { useCallback, useRef } from "react";
import { useFocusEffect } from "expo-router";

type Load = (refresh: () => void) => () => void;

// A retry supersedes the previous request. Blurred screens wait for focus to load again.
export function useRefreshOnFocus(load: Load) {
  const current = useRef<(() => void) | null>(null);
  const refresh = useCallback(() => current.current?.(), []);

  useFocusEffect(useCallback(() => {
    let cleanup: (() => void) | undefined;
    const run = () => {
      cleanup?.();
      cleanup = load(refresh);
    };
    current.current = run;
    run();
    return () => {
      current.current = null;
      cleanup?.();
    };
  }, [load, refresh]));

  return refresh;
}
