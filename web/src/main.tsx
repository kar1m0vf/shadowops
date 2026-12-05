import { lazy, StrictMode, Suspense } from "react";
import { createRoot } from "react-dom/client";
import "./styles.css";
// The public bank demo and local Control Center use separate entry modules.
const publicDemo = import.meta.env.MODE === "demo";
if (publicDemo) {
  document.documentElement.lang = "ru";
  document.documentElement.dataset.shadowBank = "";
  document.title = "ShadowBank — рабочее пространство";
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", "#101821");
}
const App = lazy(() => publicDemo
  ? import("./demo/ArchivedDemo")
  : import("./App"));
createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <Suspense fallback={<p role="status">{publicDemo ? "Загружаем ShadowBank…" : "Loading ShadowOps…"}</p>}><App /></Suspense>
  </StrictMode>,
);
