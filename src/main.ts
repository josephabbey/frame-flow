import "@fontsource/roboto";
import "./ui/app-root";

if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    void navigator.serviceWorker.register("/service-worker.js").catch((error: unknown) => {
      console.warn("Could not register the app service worker", error);
    });
  });
}
