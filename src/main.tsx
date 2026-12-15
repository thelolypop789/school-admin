import { lazy, StrictMode, Suspense } from "react";
import { createRoot } from "react-dom/client";
import "./index.css";
import "./lib/install"; // จับ beforeinstallprompt ให้ทันก่อน React render
import App from "./App.tsx";

// นักเรียน นศท. (/s) ใช้แอปแยก: เข้าด้วยรหัสนักเรียน + PIN ไม่ใช่ Google ของบุคลากร
// eslint-disable-next-line react-refresh/only-export-components -- ไฟล์เริ่มต้น ไม่ใช้ fast refresh
const StudentApp = lazy(() => import("./nst/StudentApp.tsx"));
const isStudent = /^\/s(\/|$)/.test(window.location.pathname);
// โรงเรียนที่มาแข่งขอที่พัก (/stay) — ไม่ต้องล็อกอิน คุยกับ edge function lodging-public เท่านั้น
// eslint-disable-next-line react-refresh/only-export-components -- ไฟล์เริ่มต้น
const StayApp = lazy(() => import("./stay/StayApp.tsx"));
const isStay = /^\/stay(\/|$)/.test(window.location.pathname);
// กรอกคะแนนสด (/score/<รหัสโต๊ะ>) และป้ายคะแนน (/board/<โต๊ะ>) — ไม่ต้องล็อกอิน คุยกับ edge function sport-score
// eslint-disable-next-line react-refresh/only-export-components -- ไฟล์เริ่มต้น
const ScoreApp = lazy(() => import("./score/ScoreApp.tsx"));
const isScore = /^\/(score|board)(\/|$)/.test(window.location.pathname);

// หลัง deploy ใหม่ หน้าที่เปิดค้างอยู่จะหา chunk เก่าไม่เจอ → reload ครั้งเดียว
window.addEventListener("vite:preloadError", (event) => {
  const KEY = "chunk-reload-at";
  let last = 0;
  try { last = Number(sessionStorage.getItem(KEY)) || 0; } catch { /* storage blocked */ }
  if (Date.now() - last < 30_000) return;
  event.preventDefault();
  try { sessionStorage.setItem(KEY, String(Date.now())); } catch { /* storage blocked */ }
  window.location.reload();
});

// PWA: ลง service worker เฉพาะตอน build จริง (dev ไม่ใช้ เพื่อไม่ให้ cache ค้าง)
if (import.meta.env.PROD && "serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("/sw.js").catch(() => { /* ไม่มี SW ก็ใช้งานได้ปกติ */ });
  });
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    {isStudent ? <Suspense fallback={null}><StudentApp /></Suspense>
      : isStay ? <Suspense fallback={null}><StayApp /></Suspense>
      : isScore ? <Suspense fallback={null}><ScoreApp /></Suspense> : <App />}
  </StrictMode>,
);
