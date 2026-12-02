import React, { lazy, Suspense } from "react";
import ReactDOM from "react-dom/client";
import { Analytics } from "@vercel/analytics/react";
import { SpeedInsights } from "@vercel/speed-insights/react";
import App from "./App";
import { parseSharedMediaPath } from "./lib/share";
import { initializePwaInstall } from "./lib/pwaInstall";
import { markDiscoveryStartup } from "./lib/discoveryStartupTiming";
import "./styles.css";

const AdminPanelPage = lazy(() => import("./components/AdminPanelPage").then((module) => ({ default: module.AdminPanelPage })));
const SharedMediaPage = lazy(() => import("./components/SharedMediaPage").then((module) => ({ default: module.SharedMediaPage })));

markDiscoveryStartup("app_boot");
initializePwaInstall();

const sharedRoute = parseSharedMediaPath(window.location.pathname);
const isAdminPanelRoute = window.location.pathname === "/panel" || window.location.pathname.startsWith("/panel/");
const localHost = window.location.hostname;
const isLocalPreview = localHost === "localhost" || localHost === "127.0.0.1" || localHost === "::1" ||
  localHost.endsWith(".local") || /^(10|192\.168)\./.test(localHost) || /^172\.(1[6-9]|2\d|3[01])\./.test(localHost);

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    {sharedRoute ? (
      <Suspense fallback={null}><SharedMediaPage mediaType={sharedRoute.mediaType} id={sharedRoute.id} /></Suspense>
    ) : isAdminPanelRoute ? (
      <Suspense fallback={null}><AdminPanelPage /></Suspense>
    ) : (
      <App />
    )}
    {!isLocalPreview ? <Analytics /> : null}
    {!isLocalPreview ? <SpeedInsights /> : null}
  </React.StrictMode>
);
