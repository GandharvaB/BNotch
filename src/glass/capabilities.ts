import { fetchGlassCapabilities } from "../lib/tauriBridge";
import { useGlassStore } from "./glassStore";

function queryMediaMatch(query: string): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return false;
  }
  try {
    return window.matchMedia(query).matches;
  } catch {
    return false;
  }
}

export function syncBrowserMediaPreferences(): () => void {
  const queries = [
    "(prefers-reduced-transparency: reduce)",
    "(prefers-contrast: more)",
    "(prefers-reduced-motion: reduce)",
  ];

  const update = () => {
    useGlassStore.getState().setMediaFlags({
      reduceTransparency: queryMediaMatch(queries[0]),
      increaseContrast: queryMediaMatch(queries[1]),
      reduceMotion: queryMediaMatch(queries[2]),
    });
  };

  update();

  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return () => {};
  }

  const mqls = queries.map((q) => window.matchMedia(q));
  for (const mql of mqls) {
    mql.addEventListener("change", update);
  }

  return () => {
    for (const mql of mqls) {
      mql.removeEventListener("change", update);
    }
  };
}

export async function refreshGlassCapabilities(): Promise<void> {
  const caps = await fetchGlassCapabilities();
  useGlassStore.getState().setCapabilities(caps);
}
