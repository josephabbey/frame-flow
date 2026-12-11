import { changeFlowKey, FLOW_KEY } from "@/flow";

const _Route = {
  HOME: "home",
  PAIR: "pair",
  DEVICE: "device",
  NOT_FOUND: "not_found",
} as const;
export const Route = _Route as {
  [k in keyof typeof _Route]: (typeof _Route)[k] & { __brand: "Route" };
};
export type Route = (typeof _Route)[keyof typeof _Route] & {
  __brand: "Route";
};

const basename = new URL(window.location.href);
basename.pathname = "";
basename.search = "";
basename.hash = "";

const pairPattern = new URLPattern("/pair", basename.toString());
const devicePattern = new URLPattern("/?key=*", basename.toString());
const homePattern = new URLPattern("/", basename.toString());
export function getRoute(): Route {
  const url = new URL(window.location.href);
  if (pairPattern.test(url)) return Route.PAIR;
  if (devicePattern.test(url)) return Route.DEVICE;
  if (homePattern.test(url)) return Route.HOME;
  return Route.NOT_FOUND;
}

export function navigate(
  url:
    | URL
    | {
        pathname?: string;
        search?: Record<string, string>;
      },
  replace = false,
): void {
  if (url instanceof URL) {
    if (replace) window.history.replaceState({}, "", url);
    else window.history.pushState({}, "", url);
    window.dispatchEvent(new PopStateEvent("popstate", { state: url }));
    const key = url.searchParams.get("key");
    if (key && FLOW_KEY !== key) changeFlowKey(key);
  } else {
    const new_url = new URL(window.location.href);
    if (url.pathname) new_url.pathname = url.pathname;
    if (url.search) {
      for (const [name, value] of Object.entries(url.search)) {
        new_url.searchParams.set(name, value);
      }
    }
    navigate(new_url);
  }
}

export function navigateToExternalUrl(url: string | URL): void {
  window.location.href = url.toString();
}

export function onNavigationChange(callback: (url: URL) => void): () => void {
  const onPopState = () => callback(new URL(window.location.href));
  window.addEventListener("popstate", onPopState);
  return () => window.removeEventListener("popstate", onPopState);
}

export function back() {
  window.history.back();
}
