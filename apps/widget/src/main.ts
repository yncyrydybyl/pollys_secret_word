/*
 * Polly's Secret Word - entry. The room connection (matrix-widget-api) is created synchronously at
 * module evaluation: Element sends its single capabilities request on iframe load, before any
 * await would have finished. Fonts are bundled (@fontsource), nothing is loaded from other hosts.
 */
import "@fontsource/baloo-2/latin-700.css";
import "@fontsource/baloo-2/latin-800.css";
import "@fontsource/nunito/latin-600.css";
import "@fontsource/nunito/latin-800.css";
import "./ui/styles.css";
import { connectRoom, isLocal } from "./net/room";
import { makeClock } from "./net/clock";
import { getLang, initLang, onClientLanguage, t } from "./i18n";
import { initMotion } from "./motion";
import { Store } from "./state";
import { Scene } from "./render/scene";
import { App } from "./ui/app";
import { dataUrl, POLLY_HEAD } from "./art/svg";

const q = new URLSearchParams(location.search);
initLang(q);
initMotion();
const local = isLocal(q);
const clock = makeClock(q, local);
const room = connectRoom(q, clock, local);
room.onLanguage?.((l) => onClientLanguage(l));

function splashText(s: string) {
  const p = document.querySelector("#splash p");
  if (p) p.textContent = s;
}

async function boot() {
  const icon = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
  if (icon) icon.href = dataUrl(`<svg class="" viewBox="0 0 100 100">${POLLY_HEAD}</svg>`);
  document.title = t("app.title");
  splashText(t("app.loading"));
  const waitRoom = setTimeout(() => splashText(t("app.waitRoom")), 4000);
  await Promise.race([document.fonts.load("800 32px 'Baloo 2'"), new Promise((r) => setTimeout(r, 1500))]).catch(() => undefined);
  const store = new Store(room, clock, { lang: getLang });
  // show the game after at most 8 s even if the chat app never finishes the handshake (playbook B2.6);
  // until then feeding is blocked and the status line says what is going on
  const loading = store.load();
  loading.catch((e) => console.error("[polly] load failed", e));
  await Promise.race([loading, new Promise((r) => setTimeout(r, 8000))]);
  clearTimeout(waitRoom);
  const scene = new Scene();
  const app = new App(store, scene);
  await scene.init(app.stageHost);
  app.render();
  document.getElementById("splash")?.remove();
  app.greet();
  (window as unknown as { polly: unknown }).polly = { store, app, scene, clock };
}

boot().catch((e) => {
  console.error("[polly] boot failed", e);
  const s = document.getElementById("splash");
  if (s) s.innerHTML = `<p style="font:600 16px Nunito,sans-serif;color:#1d1a24;max-width:300px;text-align:center">${t("app.error", { msg: String(e).replace(/[<>&]/g, "") })}</p>`;
});
