import { lazy, StrictMode, Suspense } from "react";
import { createRoot } from "react-dom/client";
import "./styles.css";
import { initialDemoLocale, localize, updateDemoPageLanguage } from "./demo/locale";
// The public bank demo and local Control Center use separate entry modules.
const publicDemo = import.meta.env.MODE === "demo";
const demoLocale = publicDemo ? initialDemoLocale() : "en";
if (publicDemo) {
  updateDemoPageLanguage(demoLocale);
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", "#0b0c0e");
}
const App = lazy(() => publicDemo
  ? import("./demo/ArchivedDemo")
  : import("./App"));
createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <Suspense fallback={<p role="status" className="app-loading">{publicDemo ? localize(demoLocale, "Загружаем ShadowBank…") : "Loading ShadowOps…"}</p>}><App /></Suspense>
  </StrictMode>,
);
