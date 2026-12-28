/*
 * Screens as DOM over the Pixi stage (Sorting Socks pattern): top bar, Polly's stage with her speech
 * bubble, the slate (8 crackers + squawk lines + your word), the status line and the keyboard, plus
 * overlays (book, crew card, ship's log, settings, help, pass, practice). The App never decides a
 * rule: it asks the Store (which asks the engine) and only shows what happened.
 */
import {
  crewCard, eveningStart, featherWeekProgress, keyTints, LETTERS, MEDALS, nextMidnight, nextTrick, personalStats,
  practiceGuess, practiceWord, newPractice, TRICKS, PRACTICE_CRACKERS, PRACTICE_MEMORY,
  type CountedGuess, type Mark, type MedalId, type Practice,
} from "@polly/sim";
import { crackerSvg, crewColor, doodleSvg, esc, ICON, initialOf, markSvg, pollyHeadSvg, stickerDeco } from "../art/svg";
import { isMuted, isUnlocked, letterRate, onAudio, play, setMuted, unlock } from "../audio";
import { duration, getLang, onLang, setLang, t, type MessageKey, type UiLang } from "../i18n";
import { medalName } from "../net/marcade";
import { calmChosen, onMotion, reduced, setCalm, squawkStep } from "../motion";
import type { Scene } from "../render/scene";
import { localZone, type Store, type StoreEvent } from "../state";
import { Fullscreen } from "./fullscreen";
import { Keyboard } from "./keyboard";

type Overlay = "book" | "card" | "log" | "settings" | "help" | "pass" | "fsAsk" | null;

const qs = <T extends HTMLElement = HTMLElement>(root: ParentNode, sel: string) => root.querySelector(sel) as T;

export class App {
  readonly el = document.getElementById("ui")!;
  private kbd = new Keyboard((k) => this.key(k));
  private fs: Fullscreen;
  input = "";
  mode: "room" | "practice" = "room";
  practice: Practice | null = null;
  /** Words practised in this session, newest last (a new round skips them). */
  private practised: string[] = [];
  overlay: Overlay = null;
  private bookPage = -1;
  /** Counted guesses whose letters are being squawked (rendered hidden until revealed). */
  private revealing = new Set<string>();
  private seq: Promise<void> = Promise.resolve();
  private seqBusy = 0;
  private bubbleTimer = 0;
  private lines = new Map<string, HTMLElement>();
  private wasEvening: boolean | null = null;
  private lastCrackers = -1;
  private greeted = false;
  private connected = true;

  constructor(public store: Store, public scene: Scene) {
    this.fs = new Fullscreen(store.room);
    this.mount();
    store.on((e) => this.onStore(e));
    onLang(() => { this.kbd.relabel(); this.mount(); this.render(); });
    onAudio(() => this.renderTop());
    onMotion(() => this.render());
    this.fs.onChange(() => this.renderTop());
    scene.onTapPolly = () => this.tapPolly();
    window.addEventListener("keydown", (e: KeyboardEvent) => this.physicalKey(e));
    window.addEventListener("pointerdown", () => unlock(), { capture: true });
    setInterval(() => this.tick(), 1000);
    void store.room.ready.then((ok) => { this.connected = ok || store.room.mode === "local"; this.render(); });
  }

  // ---------------------------------------------------------------- layout

  private mount() {
    this.el.innerHTML = `
      <div class="app">
        <header class="top">
          <div class="pills">
            <span class="pill" data-pill="streak" title="${t("top.streak")}">${ICON.pennant}<b></b><small>${t("top.streak")}</small></span>
            <button class="pill" data-act="book" title="${t("btn.book")}">${ICON.book}<b></b><small>${t("top.book")}</small></button>
          </div>
          <div class="tools">
            <button class="icon-btn" data-act="card" aria-label="${t("btn.card")}" title="${t("btn.card")}">${ICON.card}</button>
            <button class="icon-btn" data-act="log" aria-label="${t("btn.log")}" title="${t("btn.log")}">${ICON.log}</button>
            <button class="icon-btn" data-act="mute"></button>
            <button class="icon-btn" data-act="settings" aria-label="${t("btn.settings")}" title="${t("btn.settings")}">${ICON.gear}</button>
            <button class="icon-btn" data-act="fs" aria-label="${t("btn.fullscreen")}" title="${t("btn.fullscreen")}">${ICON.full}</button>
          </div>
        </header>
        <main class="play">
          <section class="stage" aria-label="${t("app.title")}">
            <div class="stage-host"></div>
            <div class="bubble" role="status" aria-live="polite" hidden></div>
            <button class="wake btn sun" data-act="wake" hidden>${pollyHeadSvg("wake-head")}<span>${t("wake.btn")}<small>${t("wake.sub")}</small></span></button>
          </section>
          <section class="board">
            <div class="slate" role="region" aria-label="${t("slate.label")}">
              <div class="practice-bar" hidden></div>
              <div class="jar" role="list"></div>
              <button class="more-up" data-act="scrollUp" hidden></button>
              <ol class="lines"></ol>
              <div class="entry" aria-live="polite"></div>
            </div>
            <div class="status"><p class="s-main"></p><p class="s-sub"></p><div class="s-acts"></div></div>
          </section>
        </main>
        <div class="overlay" hidden></div>
        <div class="toasts" aria-live="polite"></div>
      </div>`;
    qs(this.el, ".board").appendChild(this.kbd.el);
    this.lines.clear();
    this.el.querySelector(".app")!.addEventListener("click", (e) => {
      const b = (e.target as HTMLElement).closest("[data-act]") as HTMLElement | null;
      if (b) this.act(b.dataset.act!, b);
    });
    this.scene.attach(qs(this.el, ".stage-host"));
    qs(this.el, ".lines").addEventListener("scroll", () => this.renderMore(), { passive: true });
    new ResizeObserver(() => { const ol = qs(this.el, ".lines"); if (ol.children.length > 3) ol.scrollTop = ol.scrollHeight; this.renderMore(); }).observe(qs(this.el, ".lines"));
  }

  /** On a small screen the slate scrolls: a chip on top says how many earlier lines are hidden. */
  private renderMore() {
    const ol = qs(this.el, ".lines");
    const chip = qs<HTMLButtonElement>(this.el, ".more-up");
    if (!ol || !chip) return;
    let n = 0;
    for (const li of ol.children) {
      const el = li as HTMLElement;
      if (el.offsetTop - ol.offsetTop + 6 < ol.scrollTop) n++; // more than a sliver of the line is out of sight
    }
    chip.hidden = n === 0;
    ol.classList.toggle("cut", n > 0);
    if (n) {
      const txt = t("slate.more", { n });
      if (chip.textContent !== `▲ ${txt}`) chip.textContent = `▲ ${txt}`;
      chip.style.top = `${ol.offsetTop}px`;
    }
  }

  /** The element the Pixi canvas lives in. */
  get stageHost() { return qs(this.el, ".stage-host"); }

  // ---------------------------------------------------------------- store events

  private onStore(e: StoreEvent) {
    switch (e.k) {
      case "view": this.render(); break;
      case "squawk": this.squawkLines(e.guesses); break;
      case "rejected":
        this.say(e.reason === "late" ? t("polly.closed") : t("polly.dozed"));
        play("hm");
        break;
      case "sendFailed":
        if (e.what === "config") this.toast(t("set.failed"));
        else { this.say(t("polly.sendFailed")); play("hm"); }
        break;
      case "passIn":
        this.say(t("polly.passIn", { name: this.store.name(e.from) }));
        this.scene.polly.hop(0.8);
        play("pass");
        break;
      case "perch": this.renderStatus(); break;
      case "medal":
        for (const id of e.ids) this.medalToast(id);
        break;
      case "names": case "power": this.render(); break;
      case "load": break;
    }
  }

  /** First screen after loading: Polly greets (or sulks, or snores). */
  greet() {
    if (this.greeted) return;
    this.greeted = true;
    const v = this.store.view;
    const p = this.scene.polly;
    const today = v.todayBoard;
    if (today.state === "solved") this.say(t("polly.greetSolved", { word: today.secret }), 5000);
    else if (today.state === "missed") this.say(t("polly.greetMissed", { word: today.secret }), 5000);
    else if (v.crew.mood === "sulking") {
      const last = [...v.crew.timeline].reverse().find((s) => s.status === "missed");
      this.say(t("polly.sulk", { word: last?.word ?? "?" }), 6000);
    } else if (v.crew.mood === "sleepy") this.say(t("polly.sleepy"));
    else if (p.has("nickname")) this.say(t("polly.greetName", { name: this.store.name(this.store.me) }));
    else this.say(t((["polly.greet1", "polly.greet2", "polly.greet3"] as const)[Math.floor(Math.random() * 3)]!));
    this.render();
  }

  // ---------------------------------------------------------------- render

  render() {
    const s = this.store;
    const v = s.view;
    this.scene.setSky(v.crew.sky);
    this.scene.setPennants(v.crew.pennants);
    this.scene.setTricks(v.crew.tricks.map((x) => x.id));
    const today = v.todayBoard;
    this.scene.setMood(v.crew.mood, v.crew.mood === "sleepy");
    void today;
    if (this.input && this.dayOver()) this.input = "";
    this.renderTop();
    this.renderSlate();
    this.renderStatus();
    this.renderKeyboard();
    if (this.overlay === "book" || this.overlay === "log" || this.overlay === "card" || this.overlay === "pass") this.renderOverlay(undefined, true);
    // the settings sheet has form fields: rebuild it only when the room's setting really changed (e.g. the echo of a save)
    if (this.overlay === "settings" && this.settingsSig !== this.configSig()) this.renderOverlay();
  }

  private settingsSig = "";
  private configSig() {
    const s = this.store;
    return JSON.stringify([s.currentConfig(), s.upcomingConfig(), s.canConfigure(), s.canSetUpToday()]);
  }

  /** Today's day is over (solved or missed): no more letters, only the practice perch. */
  private dayOver() {
    return this.mode === "practice" ? !!this.practice && this.practice.state !== "open" : this.store.loaded && this.store.board.state !== "open";
  }

  private renderTop() {
    const v = this.store.view;
    const streak = qs(this.el, '[data-pill="streak"] b');
    if (!streak) return;
    streak.textContent = String(v.crew.streak);
    qs(this.el, '[data-act="book"] b').textContent = String(v.crew.book.length);
    const m = qs<HTMLButtonElement>(this.el, '[data-act="mute"]');
    const muted = isMuted();
    m.innerHTML = muted ? ICON.soundOff : ICON.soundOn;
    m.setAttribute("aria-label", t(muted ? "btn.unmute" : "btn.mute"));
    m.title = m.getAttribute("aria-label")!;
    m.setAttribute("aria-pressed", String(muted));
    qs(this.el, '[data-act="wake"]').hidden = muted || isUnlocked();
  }

  /** Lines on the slate: room guesses (or practice lines), own pending ones, keyed so animations survive re-renders. */
  private renderSlate() {
    const s = this.store;
    const practice = this.mode === "practice" && this.practice;
    const bar = qs(this.el, ".practice-bar");
    bar.hidden = !practice;
    if (practice) {
      const p = this.practice!;
      const left = PRACTICE_CRACKERS - p.lines.length;
      setHtml(bar, `<b>${t("practice.title")}</b><span>${p.state === "solved" ? t("practice.solved", { n: p.lines.length }) : p.state === "missed" ? t("practice.missed", { word: esc(p.secret) }) : t("practice.left", { n: left })}</span>
        ${p.state !== "open" ? `<button class="btn tiny sun" data-act="practiceAgain">${t("practice.again")}</button>` : ""}<button class="btn tiny" data-act="practiceBack">${t("btn.back")}</button>`);
    }
    // the jar of 8 crackers
    const jar = qs(this.el, ".jar");
    const b = s.board;
    let jarHtml = "";
    if (practice) {
      for (let i = 0; i < PRACTICE_CRACKERS; i++) jarHtml += `<span role="listitem" class="cr" aria-label="${t(i < this.practice!.lines.length ? "cracker.eaten" : "cracker.free", { i: i + 1, name: t("slate.you") })}">${crackerSvg(i < this.practice!.lines.length ? "eaten" : "free", crewColor(s.me))}</span>`;
    } else {
      const pend = s.pending.filter((p) => p.day === b.day);
      for (let i = 0; i < 8; i++) {
        const g = b.counted[i];
        if (g) {
          const name = this.who(g.sender);
          jarHtml += `<span role="listitem" class="cr eaten" style="--c:${crewColor(g.sender)}" aria-label="${esc(t("cracker.eaten", { i: i + 1, name }))}">${crackerSvg("eaten", crewColor(g.sender))}<em>${esc(initialOf(this.store.name(g.sender)))}</em></span>`;
        } else if (i < b.counted.length + pend.length) {
          jarHtml += `<span role="listitem" class="cr chewing" aria-label="${t("cracker.chewing", { i: i + 1 })}">${crackerSvg("chewing")}</span>`;
        } else {
          const gone = b.state !== "open";
          jarHtml += `<span role="listitem" class="cr free${gone ? " gone" : ""}" aria-label="${t("cracker.free", { i: i + 1 })}">${crackerSvg("free")}</span>`;
        }
      }
    }
    setHtml(jar, jarHtml);
    jar.classList.toggle("evening", !practice && s.evening() && b.state === "open");

    // squawk lines
    const ol = qs(this.el, ".lines");
    type Row = { key: string; sig: string; html: () => string; aria: string };
    const rows: Row[] = [];
    if (practice) {
      this.practice!.lines.forEach((l, i) => {
        const key = `pr-${this.practice!.secret}-${i}`;
        rows.push({ key, sig: key, aria: this.lineAria(l.word, t("slate.you"), l.marks), html: () => this.lineHtml(l.word, l.marks, s.me, false) });
      });
    } else {
      for (const g of b.counted) {
        const fresh = this.revealing.has(g.id);
        rows.push({ key: g.id, sig: `${g.id}|${fresh}`, aria: this.lineAria(g.word, this.who(g.sender), g.marks), html: () => this.lineHtml(g.word, g.marks, g.sender, g.evening) });
      }
      for (const p of s.pending.filter((x) => x.day === b.day)) {
        rows.push({ key: p.tmp, sig: p.tmp, aria: t("slate.chewing"), html: () => `<span class="who" style="--c:${crewColor(s.me)}">${esc(initialOf(s.name(s.me)))}</span><span class="word chewing">${[...p.word].map((ch) => `<span class="ch"><b>${esc(ch)}</b></span>`).join("")}</span><span class="chew">${t("slate.chewing")}</span>` });
      }
    }
    const keep = new Set(rows.map((r) => r.key));
    for (const [k, el] of this.lines) if (!keep.has(k)) { el.remove(); this.lines.delete(k); }
    let prev: Element | null = null;
    for (const r of rows) {
      let el = this.lines.get(r.key);
      if (!el || el.dataset.sig !== r.sig && !(el.dataset.sig?.endsWith("|true") && r.sig.endsWith("|false"))) {
        const fresh = r.sig.endsWith("|true");
        const n = document.createElement("li");
        n.className = `line${fresh ? " fresh" : ""}${r.key.startsWith("~") ? " pending" : ""}`;
        n.innerHTML = r.html() + `<span class="sr">${esc(r.aria)}</span>`;
        n.dataset.sig = r.sig;
        if (el) el.replaceWith(n);
        el = n;
        this.lines.set(r.key, n);
      }
      el.dataset.sig = r.sig;
      if (prev ? prev.nextElementSibling !== el : ol.firstElementChild !== el) {
        if (prev) prev.after(el); else ol.prepend(el);
      }
      prev = el;
    }
    let empty = ol.querySelector(".empty");
    if (!rows.length) {
      if (!empty) { empty = document.createElement("li"); empty.className = "empty"; ol.appendChild(empty); }
      empty.innerHTML = practice ? esc(t("practice.sub")) : `<span>${esc(t("slate.empty"))}</span><button class="btn tiny" data-act="help">${ICON.help}<span>${t("btn.help")}</span></button>`;
    } else empty?.remove();
    const last = ol.lastElementChild as HTMLElement | null;
    if (last && rows.length > 3) ol.scrollTop = ol.scrollHeight;
    this.renderMore();

    // your word
    const entry = qs(this.el, ".entry");
    const letters = [...this.input];
    setHtml(entry, `<span class="sr">${letters.length ? t("slate.input", { word: this.input }) : t("slate.inputEmpty")}</span>` +
      Array.from({ length: 5 }, (_, i) => `<span class="slot${i === letters.length ? " caret" : ""}${letters[i] ? " filled" : ""}" aria-hidden="true">${esc(letters[i] ?? "")}</span>`).join(""));
  }

  private lineHtml(word: string, marks: readonly Mark[], sender: string, evening: boolean) {
    const chars = [...word];
    return `<span class="who" style="--c:${crewColor(sender)}" title="${esc(this.store.name(sender))}">${esc(initialOf(this.store.name(sender)))}</span>` +
      `<span class="word">${chars.map((ch, j) => `<span class="ch m-${marks[j]}" style="--j:${j}"><b>${esc(ch)}</b>${markSvg(marks[j]!, "mk")}</span>`).join("")}</span>` +
      (evening ? `<span class="eve" title="${t("slate.evening")}">${ICON.bowl}<span class="sr">${t("slate.evening")}</span></span>` : "");
  }

  private lineAria(word: string, name: string, marks: readonly Mark[]) {
    return t("line.aria", { word, name, marks: [...word].map((ch, j) => `${ch} ${t(`mark.${marks[j]!}` as MessageKey)}`).join(", ") });
  }

  private who(uid: string) { return uid === this.store.me ? t("slate.you") : this.store.name(uid); }

  private renderStatus() {
    const s = this.store;
    const main = qs(this.el, ".s-main"), sub = qs(this.el, ".s-sub"), acts = qs(this.el, ".s-acts");
    if (!main) return;
    if (this.mode === "practice") {
      main.textContent = t("practice.sub");
      sub.textContent = "";
      setHtml(acts, "");
      return;
    }
    const b = s.board;
    const now = s.now();
    const newWord = t("status.newWord", { t: duration(nextMidnight(now, b.tz) - now) });
    let m = "", sb = "";
    if (!s.loaded) { m = t("app.waitRoom"); }
    else if (!this.connected || !s.connected) { m = t("app.noRoom"); }
    else if (b.state === "solved") {
      const g = b.counted[b.counted.length - 1]!;
      m = !s.settled() ? t("status.checking") : g.sender === s.me ? t("status.solvedYou", { n: b.counted.length }) : t("status.solved", { name: s.name(g.sender), n: b.counted.length });
      sb = newWord;
    } else if (b.state === "missed") {
      m = s.settled() ? t("status.missed", { word: b.secret }) : t("status.checking");
      sb = newWord;
    } else {
      const n = s.myCrackers();
      const pool = s.poolLeft();
      m = s.evening() ? t("status.bowlOpen") : n === 0 ? t("status.crackers0") : n === 1 ? t("status.crackers1") : t("status.crackersN", { n });
      const bits = [t("status.pool", { n: pool })];
      if (!s.evening() && s.alone() && n === pool && pool > 0) bits.push(t("status.solo"));
      if (!s.evening() && n === 0 && pool > 0) bits.push(t("status.bowlAt", { t: duration(eveningStart(now, b.tz) - now) }));
      const perch = s.perchers().map((u) => s.name(u));
      if (perch.length === 1) bits.push(t("status.perch1", { name: perch[0]! }));
      else if (perch.length > 1) bits.push(t("status.perchN", { names: perch.join(", ") }));
      sb = bits.join(" · ");
    }
    main.textContent = m;
    sub.textContent = sb;
    const canPass = b.state === "open" && !s.evening() && s.passesLeft() > 0 && s.passTargets().length > 0;
    const prevMissed = [...s.view.crew.timeline].reverse().find((x) => x.day < b.day && x.status !== "napped" && x.status !== "open");
    setHtml(acts, (canPass ? `<button class="btn tiny" data-act="pass">${ICON.gift}<span>${t("btn.pass")}</span></button>` : "") +
      (b.state !== "open" ? `<button class="btn tiny" data-act="card">${ICON.card}<span>${t("btn.card")}</span></button>` : "") +
      `<button class="btn tiny" data-act="practice">${pollyHeadSvg("bt-head")}<span>${t("btn.practice")}</span></button>` +
      (prevMissed?.status === "missed" && prevMissed.day === dayBefore(b.day) ? `<span class="yesterday">${esc(t("status.yesterday", { word: prevMissed.word }))}</span>` : "") +
      this.wordsHint());
  }

  /**
   * The word language is the room's, not the game language: say so on the main screen when they
   * differ, and let a moderator switch a room that was never set up right away (GAME.md §3.1).
   */
  private wordsHint(): string {
    const s = this.store;
    if (!s.loaded) return "";
    const ui = getLang();
    const room = s.lang();
    if (ui === room) return "";
    const words = t(room === "de" ? "words.de" : "words.en");
    if (s.canSetUpToday() && s.canConfigure() !== false) {
      return `<button class="btn tiny sun" data-act="setupToday">${esc(t("setup.use", { words: t(ui === "de" ? "words.de" : "words.en") }))}</button><span class="words-chip" title="${esc(t("setup.ask", { words }))}">${esc(t("status.words", { words }))}</span>`;
    }
    const tip = s.unconfigured() && s.canConfigure() === false ? t("setup.ask", { words }) : t("status.words", { words });
    return `<span class="words-chip">${esc(tip)}</span>`;
  }

  private async setupToday() {
    const lang = getLang() as "en" | "de";
    const ok = await this.store.setConfig(lang, localZone(), true);
    this.toast(ok ? t("setup.done", { words: t(lang === "de" ? "words.de" : "words.en") }) : t("set.failed"));
  }

  private renderKeyboard() {
    const s = this.store;
    if (this.mode === "practice" && this.practice) {
      this.kbd.setLang(this.practice.lang);
      this.kbd.setTints(keyTints(this.practice.lines));
      this.kbd.setState({ canFeed: [...this.input].length === 5 && this.practice.state === "open", locked: this.practice.state !== "open", done: this.practice.state !== "open" });
      return;
    }
    const b = s.board;
    this.kbd.setLang(b.lang);
    this.kbd.setTints(keyTints(b.counted));
    const crackers = s.myCrackers();
    const done = this.dayOver();
    this.kbd.setState({ canFeed: [...this.input].length === 5 && !done, locked: crackers <= 0 || b.state !== "open", dim: crackers <= 0, done });
  }

  // ---------------------------------------------------------------- input

  private physicalKey(e: KeyboardEvent) {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (this.overlay) { if (e.key === "Escape") this.close(); return; }
    const tag = (e.target as HTMLElement)?.tagName;
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
    if (e.key === "Enter") {
      // Enter on a focused button runs that button, except on the screen keyboard: there it feeds,
      // so mixing mouse and keyboard never types the focused letter again.
      const btn = (e.target as HTMLElement)?.closest?.("button");
      if (btn && !btn.matches(".kbd button[data-k]")) return;
      e.preventDefault(); this.key("ENTER"); this.kbd.flash("ENTER"); return;
    }
    if (e.key === "Backspace") { e.preventDefault(); this.key("DEL"); this.kbd.flash("DEL"); return; }
    if (e.key.length !== 1) return;
    const k = e.key.toLocaleUpperCase("de-DE");
    const lang = this.mode === "practice" && this.practice ? this.practice.lang : this.store.lang();
    if (LETTERS[lang].includes(k)) { this.key(k); this.kbd.flash(k); }
  }

  private key(k: string) {
    unlock();
    if (k === "DEL") {
      if (this.input) { this.input = [...this.input].slice(0, -1).join(""); play("del"); }
    } else if (k === "ENTER") {
      void this.submit();
      return;
    } else if (this.dayOver()) {
      this.nope(this.mode === "practice" ? t("polly.practiceOver") : t("polly.dayOver"));
      return;
    } else if ([...this.input].length < 5) {
      if (!this.input && this.mode === "room") this.store.perch();
      this.input += k;
      play("tick", { rate: 0.9 + [...this.input].length * 0.05 });
      this.scene.polly.listen();
    }
    if (!this.input) this.scene.polly.relax();
    this.renderSlate();
    this.renderKeyboard();
  }

  private async submit() {
    if (this.mode === "practice") return this.submitPractice();
    const word = this.input;
    if ([...word].length < 5) { this.nope(t("polly.short")); return; }
    const r = await this.store.feed(word);
    if (!r.ok) {
      const b = this.store.board;
      const msg = r.reason === "unknown" ? t("polly.unknown")
        : r.reason === "repeat" ? t("polly.repeat")
        : r.reason === "closed" ? t("polly.closed")
        : r.reason === "no-crackers" ? (this.store.evening() || b.state !== "open" ? t("polly.closed") : t("polly.noCrackersBowl"))
        : r.reason === "busy" ? t("app.waitRoom")
        : t("polly.short");
      this.nope(msg);
      return;
    }
    this.input = "";
    play("crunch");
    this.scene.polly.relax();
    this.scene.polly.hop(0.7);
    this.say(t("polly.chewing"), 2500);
    this.render();
  }

  private nope(msg: string) {
    this.say(msg);
    play("hm");
    this.scene.polly.puzzled();
    const e = qs(this.el, ".entry");
    e.classList.remove("shake");
    void e.offsetWidth;
    e.classList.add("shake");
  }

  // ---------------------------------------------------------------- squawks

  /** Polly squawks new lines letter by letter (a long catch-up only animates the last line). */
  private squawkLines(guesses: CountedGuess[]) {
    const play1 = guesses.length > 2 ? guesses.slice(-1) : guesses;
    for (const g of play1) this.revealing.add(g.id);
    this.renderSlate();
    for (const g of play1) this.seq = this.seq.then(() => this.squawkOne(g.id, g.word, g.marks));
  }

  private async squawkOne(id: string | null, word: string, marks: readonly Mark[]) {
    this.seqBusy++;
    const step = squawkStep();
    const el = id ? this.lines.get(id) : (qs(this.el, ".lines").lastElementChild as HTMLElement | null);
    const chars = el?.querySelectorAll<HTMLElement>(".ch") ?? [];
    for (let j = 0; j < 5; j++) {
      const m = marks[j]!;
      chars[j]?.classList.add("on");
      this.scene.squawk(m);
      play(m, { rate: letterRate(j) });
      await wait(step);
    }
    if (id) {
      this.revealing.delete(id);
      el?.classList.remove("fresh");
      if (el) el.dataset.sig = `${id}|false`;
    }
    void word;
    await wait(reduced() ? 40 : 200);
    this.seqBusy--;
    this.checkDayEnd();
  }

  /** Celebrate or sulk once per day and device, after the result has settled. */
  private checkDayEnd() {
    const s = this.store;
    const b = s.board;
    if (this.mode !== "room" || this.seqBusy || (b.state !== "solved" && b.state !== "missed")) return;
    if (!s.settled() || s.cheered() === b.day) return;
    s.setCheered(b.day);
    if (b.state === "solved") this.celebrate(b.secret);
    else {
      this.say(t("polly.missed", { word: b.secret }), 6000);
      play("sulk");
    }
    this.renderStatus();
  }

  private celebrate(word: string, small = false) {
    const p = this.scene.polly;
    this.say(t("polly.solved", { word }), 5000);
    p.dance(small ? 1.6 : 2.8);
    this.scene.confetti(!small && p.has("fan"));
    play("solve");
    // she shouts the word as a run of crisp squawks
    [...word].forEach((_, j) => setTimeout(() => { p.squawk("crisp"); }, 300 + j * 220));
    if (!small && p.has("bowtie")) setTimeout(() => p.bowDown(), 2900);
    if (!small) this.flyer();
  }

  /** The sticker flies into the book. */
  private flyer() {
    if (reduced()) return;
    const from = qs(this.el, ".stage").getBoundingClientRect();
    const to = qs(this.el, '[data-act="book"]').getBoundingClientRect();
    const f = document.createElement("div");
    f.className = "flyer";
    f.innerHTML = doodleSvg("star");
    f.style.left = `${from.left + from.width * 0.6}px`;
    f.style.top = `${from.top + from.height * 0.4}px`;
    f.style.setProperty("--dx", `${to.left + to.width / 2 - (from.left + from.width * 0.6)}px`);
    f.style.setProperty("--dy", `${to.top + to.height / 2 - (from.top + from.height * 0.4)}px`);
    this.el.appendChild(f);
    setTimeout(() => f.remove(), 1600);
  }

  private tapPolly() {
    unlock();
    const p = this.scene.polly;
    if (p.has("eyepatch")) { p.swapSide(); this.say(t("polly.eyepatch")); play("wobbly", { rate: 1.1 }); return; }
    p.hop(0.8);
    const v = this.store.view;
    if (v.crew.mood === "sulking") { play("sulk", { vol: 0.6 }); return; }
    play("crisp", { rate: 0.9 + Math.random() * 0.3 });
    if (v.crew.mood === "happy" && Math.random() < 0.4) this.say(t("polly.happy"));
  }

  // ---------------------------------------------------------------- practice

  private startPractice() {
    const s = this.store;
    const lang = s.lang();
    // a fresh word: not in the book, not today's secret, not one of the last rounds
    const avoid = [...s.view.crew.book.map((p) => p.word), s.board.secret, ...this.practised];
    const secret = practiceWord(lang, avoid, Date.now());
    this.practised = [...this.practised, secret].slice(-PRACTICE_MEMORY);
    this.practice = newPractice(lang, secret);
    this.mode = "practice";
    this.input = "";
    this.lines.clear();
    qs(this.el, ".lines").innerHTML = "";
    this.say(t("polly.practice"));
    this.render();
  }

  private stopPractice() {
    this.mode = "room";
    this.practice = null;
    this.input = "";
    this.lines.clear();
    qs(this.el, ".lines").innerHTML = "";
    this.render();
  }

  private async submitPractice() {
    const p = this.practice;
    if (!p || p.state !== "open") return;
    if ([...this.input].length < 5) { this.nope(t("polly.short")); return; }
    const r = practiceGuess(p, this.input);
    if (!r.ok) { this.nope(r.reason === "unknown" ? t("polly.unknown") : t("polly.closed")); return; }
    this.practice = r.practice;
    this.input = "";
    play("crunch");
    this.render();
    const line = r.practice.lines[r.practice.lines.length - 1]!;
    const el = qs(this.el, ".lines").lastElementChild as HTMLElement | null;
    el?.classList.add("fresh");
    this.seq = this.seq.then(async () => {
      await this.squawkOne(null, line.word, line.marks);
      el?.classList.remove("fresh");
      if (r.practice.state === "solved") this.celebrate(r.practice.secret, true);
      else if (r.practice.state === "missed") { this.say(t("practice.missed", { word: r.practice.secret })); play("sulk", { vol: 0.6 }); }
    });
  }

  // ---------------------------------------------------------------- actions

  private act(a: string, el: HTMLElement) {
    unlock();
    switch (a) {
      case "wake": unlock(); setTimeout(() => { play("crisp"); this.scene.polly.hop(); if (this.scene.polly.has("shanty")) { play("shanty", { vol: 0.5 }); this.scene.hum(8); } }, 350); this.renderTop(); break;
      case "mute": setMuted(!isMuted()); break;
      case "fs": void this.fullscreen(); break;
      case "book": case "card": case "log": case "settings": case "help": case "pass": this.open(a); break;
      case "close": this.close(); break;
      case "practice": this.startPractice(); break;
      case "practiceBack": this.stopPractice(); break;
      case "practiceAgain": this.startPractice(); break;
      case "bookPrev": this.bookPage--; this.renderOverlay("prev"); play("pop", { rate: 0.8 }); break;
      case "bookNext": this.bookPage++; this.renderOverlay("next"); play("pop"); break;
      case "copy": void this.copyCard(); break;
      case "passTo": void this.passTo(el.dataset.to!); break;
      case "uiLang": setLang(el.dataset.lang as UiLang); break;
      case "sound": setMuted(!isMuted()); this.renderOverlay(); break;
      case "calm": setCalm(!calmChosen()); this.renderOverlay(); break;
      case "saveRoom": void this.saveRoom(); break;
      case "setupToday": void this.setupToday(); break;
      case "scrollUp": qs(this.el, ".lines").scrollTo({ top: 0, behavior: reduced() ? "auto" : "smooth" }); break;
      case "fsYes": this.close(); void this.fs.toggleLayout().then((r) => { if (!r.ok) this.toast(r.reason === "forbidden" ? t("fs.forbidden") : t("fs.failed")); }); break;
      case "openTab": window.open(location.href, "_blank", "noopener"); break;
    }
  }

  private async fullscreen() {
    const mode = this.fs.mode();
    if (mode === "native") {
      const r = await this.fs.toggleNative();
      if (!r.ok) this.toast(t("fs.failed"));
    } else if (mode === "layout") {
      if (this.fs.isOn()) await this.fs.toggleLayout();
      else this.open("fsAsk");
    } else {
      const tip = this.fs.host === "element" ? t("fs.tipElement") : this.fs.host === "player" || this.fs.host === "android" ? t("fs.tipPlayer") : t("fs.tipOther");
      this.toast(tip, 6000);
    }
  }

  private async passTo(to: string) {
    const ok = await this.store.pass(to);
    this.close();
    if (ok) { this.say(t("polly.passed", { name: this.store.name(to) })); play("pass"); }
  }

  private async copyCard() {
    const ta = qs<HTMLTextAreaElement>(this.el, ".overlay textarea");
    const text = ta?.value ?? "";
    let ok = false;
    try { await navigator.clipboard.writeText(text); ok = true; } catch { /* fall back */ }
    if (!ok && ta) {
      ta.focus();
      ta.select();
      try { ok = document.execCommand("copy"); } catch { ok = false; }
    }
    this.toast(ok ? t("card.copied") : t("card.select"));
    if (ok) play("pop");
  }

  private async saveRoom() {
    const lang = (qs<HTMLSelectElement>(this.el, "#roomLang")?.value ?? "en") as "en" | "de";
    const tz = qs<HTMLSelectElement>(this.el, "#roomTz")?.value ?? "UTC";
    const today = this.store.canSetUpToday(tz);
    const ok = await this.store.setConfig(lang, tz, today);
    this.toast(ok ? t(today ? "set.savedToday" : "set.saved") : t("set.failed"));
    // the sheet keeps the chosen values; it rebuilds from the room's echo (render() -> configSig)
  }

  // ---------------------------------------------------------------- overlays

  private open(o: Exclude<Overlay, null>) {
    this.overlay = o;
    if (o === "book") this.bookPage = Math.max(0, this.store.view.crew.book.length - 1);
    this.renderOverlay();
    const box = qs(this.el, ".overlay");
    box.hidden = false;
    requestAnimationFrame(() => qs<HTMLElement>(box, "[data-act=close]")?.focus());
  }

  close() {
    this.overlay = null;
    const box = qs(this.el, ".overlay");
    box.hidden = true;
    box.innerHTML = "";
  }

  private renderOverlay(flip?: "prev" | "next", live = false) {
    const o = this.overlay;
    if (!o) return;
    const box = qs(this.el, ".overlay");
    if (live) {
      const body = box.querySelector(".sheet-body");
      if (body) setHtml(body as HTMLElement, this.overlayBody(o));
      return;
    }
    const title = { book: "book.title", card: "card.title", log: "log.title", settings: "set.title", help: "help.title", pass: "pass.title", fsAsk: "btn.fullscreen" }[o] as MessageKey;
    box.innerHTML = `<div class="sheet panel ${o}" role="dialog" aria-modal="true" aria-label="${t(title)}">
      <div class="sheet-head"><h2>${t(title)}</h2><button class="icon-btn close" data-act="close" aria-label="${t("btn.close")}">✕</button></div>
      <div class="sheet-body">${this.overlayBody(o, flip)}</div></div>`;
  }

  private overlayBody(o: Exclude<Overlay, null>, flip?: "prev" | "next"): string {
    const s = this.store;
    const v = s.view;
    switch (o) {
      case "book": {
        const book = v.crew.book;
        const nt = nextTrick(book.length);
        const tricks = `<h3>${t("book.tricks")}</h3><ul class="tricks">${TRICKS.map((tr) => `<li class="${book.length >= tr.at ? "got" : ""}"><b>${tr.at}</b> ${t(`trick.${tr.id}` as MessageKey)}</li>`).join("")}</ul>
          <p class="muted">${nt ? t("book.nextTrick", { n: nt.at - book.length, trick: t(`trick.${nt.id}` as MessageKey) }) : t("book.allTricks")}</p>`;
        if (!book.length) return `<div class="book-empty">${pollyHeadSvg("big-head")}<p>${t("book.empty")}</p></div>${tricks}`;
        const i = Math.max(0, Math.min(book.length - 1, this.bookPage));
        this.bookPage = i;
        const pg = book[i]!;
        const d = stickerDeco(pg.deco);
        return `<div class="book-page ${flip ?? ""}" style="--frame:${d.frame}; --tilt:${d.tilt}deg">
            <div class="sticker"><div class="doodle">${doodleSvg(d.doodle)}</div><div class="sword">${esc(pg.word)}</div>
            <div class="smeta">${pg.solvedBy ? esc(t("book.cracked", { name: s.name(pg.solvedBy) })) + " · " : ""}${t("book.crackers", { n: pg.n })}</div>
            <div class="sdate">${esc(fmtDay(pg.day))}</div></div></div>
          <div class="book-nav"><button class="btn tiny" data-act="bookPrev" ${i === 0 ? "disabled" : ""} aria-label="${t("book.prev")}">‹</button>
            <span>${t("book.page", { i: i + 1, n: book.length })}</span>
            <button class="btn tiny" data-act="bookNext" ${i >= book.length - 1 ? "disabled" : ""} aria-label="${t("book.next")}">›</button></div>${tricks}`;
      }
      case "card": {
        const text = crewCard(s.board, v.crew.streak, v.crew.book.length, (u) => initialOf(s.name(u)), getLang());
        return `<p>${t("card.sub")}</p><textarea readonly rows="${Math.min(12, text.split("\n").length + 1)}" aria-label="${t("card.title")}">${esc(text)}</textarea>
          <p class="muted">${t("card.legend")}</p><button class="btn leaf" data-act="copy">${t("card.copy")}</button>`;
      }
      case "log": {
        const st = personalStats(s.me, v);
        const earned = s.earned();
        const days = v.crew.timeline.slice(-14);
        const fw = featherWeekProgress(v);
        const dayIcon = (x: (typeof days)[number]) => x.status === "solved" ? markSvg("crisp", "dmark") : x.status === "missed" ? markSvg("swallowed", "dmark") : x.status === "napped" ? `<span class="zz">z</span>` : `<span class="dot">•</span>`;
        return `<div class="stats">
            <div><b>${v.crew.streak}</b><small>${t("log.streak")}</small></div><div><b>${v.crew.bestStreak}</b><small>${t("log.best")}</small></div><div><b>${v.crew.book.length}</b><small>${t("log.book")}</small></div></div>
          <p>${t("log.mood", { mood: t(`mood.${v.crew.mood}` as MessageKey) })}</p>
          <div class="meter"><i style="width:${(fw / 7) * 100}%"></i><span>${t("log.featherWeek", { n: fw })}</span></div>
          <h3>${t("log.days")}</h3><ol class="days">${days.map((x) => `<li title="${esc(fmtDay(x.day))}: ${t(`log.${x.status}` as MessageKey)}">${dayIcon(x)}<small>${x.day.slice(8)}</small><span class="sr">${esc(fmtDay(x.day))}: ${t(`log.${x.status}` as MessageKey)}</span></li>`).join("")}</ol>
          <h3>${t("log.medals")}</h3><ul class="medals">${MEDALS.map((m) => `<li class="${earned.has(m.id) ? "got" : ""}"><span class="micon">${m.icon}</span><span><b>${esc(medalName(m.id, getLang()))}</b><small>${earned.has(m.id) ? t(`how.${m.id}` as MessageKey) : `${t("medal.locked")}: ${t(`how.${m.id}` as MessageKey)}`}</small></span></li>`).join("")}</ul>
          <h3>${t("log.stats")}</h3><div class="stats small"><div><b>${st.fed}</b><small>${t("stats.fed")}</small></div><div><b>${st.solves}</b><small>${t("stats.solves")}</small></div><div><b>${st.crisp}</b><small>${t("stats.crisp")}</small></div><div><b>${st.passesGiven}</b><small>${t("stats.passes")}</small></div></div>`;
      }
      case "settings": {
        const cur = s.currentConfig();
        const up = s.upcomingConfig();
        const can = s.canConfigure();
        const langName = (l: string) => t(l === "de" ? "lang.de" : "lang.en");
        this.settingsSig = this.configSig();
        const selTz = up?.tz ?? cur.tz;
        const tzs = timeZones(selTz);
        const tzOpt = (z: { id: string; label: string }) => `<option value="${esc(z.id)}" ${selTz === z.id ? "selected" : ""}>${esc(z.label)}</option>`;
        const room = can === false
          ? `<p class="muted">${t("set.noPower")}</p>`
          : `<label>${t("set.roomLang")}<select id="roomLang">${["en", "de"].map((l) => `<option value="${l}" ${(up?.lang ?? cur.lang) === l ? "selected" : ""}>${langName(l)}</option>`).join("")}</select></label>
             <label>${t("set.tz")}<select id="roomTz">${tzs.common.map(tzOpt).join("")}<optgroup label="${esc(t("set.tzOther"))}">${tzs.all.map(tzOpt).join("")}</optgroup></select></label>
             <p class="muted">${t(s.canSetUpToday() ? "set.fromToday" : "set.from")}</p><button class="btn leaf" data-act="saveRoom">${t("set.save")}</button>`;
        return `<div class="row"><span>${t("set.uiLang")}</span><div class="seg">${(["en", "de"] as const).map((l) => `<button class="btn tiny ${getLang() === l ? "sun" : ""}" data-act="uiLang" data-lang="${l}" aria-pressed="${getLang() === l}">${langName(l)}</button>`).join("")}</div></div>
          <div class="row"><span>${t("set.sound")}</span><button class="btn tiny ${isMuted() ? "" : "sun"}" data-act="sound" aria-pressed="${!isMuted()}">${t(isMuted() ? "set.off" : "set.on")}</button></div>
          <div class="row"><span>${t("set.motion")}</span><button class="btn tiny ${reduced() ? "sun" : ""}" data-act="calm" aria-pressed="${reduced()}">${t(reduced() ? "set.on" : "set.off")}</button></div>
          <h3>${t("set.room")}</h3><p>${esc(t("set.now", { lang: langName(cur.lang), tz: cur.tz }))}</p>
          ${up ? `<p><b>${esc(t("set.upcoming", { day: fmtDay(up.since), lang: langName(up.lang), tz: up.tz }))}</b></p>` : ""}${room}
          <div class="row"><button class="btn tiny" data-act="help">${ICON.help}<span>${t("btn.help")}</span></button>${this.fs.canOpenTab() ? `<button class="btn tiny" data-act="openTab">${t("fs.openTab")}</button>` : ""}</div>`;
      }
      case "help": {
        return `<p>${t("help.1")}</p><p>${t("help.2")}</p><p>${t("help.3")}</p>
          <ul class="legend">${(["crisp", "wobbly", "swallowed"] as const).map((m) => `<li>${markSvg(m, "lmark")}<span>${t(`mark.${m}Long` as MessageKey)}</span></li>`).join("")}</ul>
          <p>${t("help.4")}</p><p>${t("help.5")}</p><p>${t("help.6")}</p>`;
      }
      case "pass": {
        if (s.evening()) return `<p>${t("pass.evening")}</p>`;
        const n = s.passesLeft();
        if (n <= 0) return `<p>${t("pass.noSpare")}</p>`;
        const list = s.passTargets();
        if (!list.length) return `<p>${t("pass.none")}</p>`;
        return `<p>${t("pass.sub", { n })}</p><ul class="crew">${list.map((u) => `<li><button class="btn" data-act="passTo" data-to="${esc(u)}"><span class="ava" style="--c:${crewColor(u)}">${esc(initialOf(s.name(u)))}</span>${esc(s.name(u))}</button></li>`).join("")}</ul>`;
      }
      case "fsAsk":
        return `<p>${t("fs.layoutAsk")}</p><div class="row"><button class="btn" data-act="close">${t("btn.cancel")}</button><button class="btn leaf" data-act="fsYes">${t("btn.ok")}</button></div>`;
    }
  }

  // ---------------------------------------------------------------- bubble, toasts, tick

  /** Polly says something (speech bubble near her head; read out politely). */
  say(text: string, ms = 4200) {
    const b = qs(this.el, ".bubble");
    if (!b) return;
    b.textContent = text;
    b.hidden = false;
    b.classList.remove("pop");
    void b.offsetWidth;
    b.classList.add("pop");
    clearTimeout(this.bubbleTimer);
    this.bubbleTimer = window.setTimeout(() => { b.hidden = true; }, ms);
  }

  toast(text: string, ms = 3200) {
    const box = qs(this.el, ".toasts");
    const n = document.createElement("div");
    n.className = "toast panel";
    n.textContent = text;
    box.appendChild(n);
    while (box.children.length > 3) box.firstElementChild!.remove();
    setTimeout(() => { n.classList.add("out"); setTimeout(() => n.remove(), 400); }, ms);
  }

  private medalToast(id: MedalId) {
    const m = MEDALS.find((x) => x.id === id)!;
    this.toast(`${m.icon} ${t("medal.new", { name: medalName(id, getLang()) })}`, 4500);
    play("medal", { delay: 0.2 });
  }

  private tick() {
    this.store.tick();
    const s = this.store;
    const ev = s.evening();
    if (this.wasEvening === false && ev && s.board.state === "open") { this.say(t("polly.evening")); play("evening"); }
    this.wasEvening = ev;
    const c = s.myCrackers();
    if (c !== this.lastCrackers) { this.lastCrackers = c; this.renderKeyboard(); }
    this.renderStatus();
    this.checkDayEnd();
  }
}

const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** Replaces markup only when it changed (re-rendering buttons under a finger swallows the tap). */
function setHtml(el: HTMLElement, html: string) {
  if ((el as HTMLElement & { _html?: string })._html === html) return;
  (el as HTMLElement & { _html?: string })._html = html;
  el.innerHTML = html;
}

function dayBefore(day: string): string {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}

function fmtDay(day: string): string {
  try {
    return new Intl.DateTimeFormat(getLang() === "de" ? "de-DE" : "en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).format(new Date(`${day}T12:00:00Z`));
  } catch { return day; }
}

/** Zones most families need, with a city label; everything else sits in a group further down. */
const COMMON_ZONES: [string, string, string][] = [
  ["Europe/Berlin", "Berlin", "Berlin"], ["Europe/Vienna", "Vienna", "Wien"], ["Europe/Zurich", "Zurich", "Zürich"],
  ["Europe/London", "London", "London"], ["Europe/Dublin", "Dublin", "Dublin"], ["Europe/Lisbon", "Lisbon", "Lissabon"],
  ["Europe/Paris", "Paris", "Paris"], ["Europe/Amsterdam", "Amsterdam", "Amsterdam"], ["Europe/Madrid", "Madrid", "Madrid"],
  ["Europe/Rome", "Rome", "Rom"], ["Europe/Warsaw", "Warsaw", "Warschau"], ["Europe/Stockholm", "Stockholm", "Stockholm"],
  ["Europe/Athens", "Athens", "Athen"], ["Europe/Istanbul", "Istanbul", "Istanbul"], ["Europe/Moscow", "Moscow", "Moskau"],
  ["America/New_York", "New York", "New York"], ["America/Chicago", "Chicago", "Chicago"], ["America/Denver", "Denver", "Denver"],
  ["America/Los_Angeles", "Los Angeles", "Los Angeles"], ["America/Toronto", "Toronto", "Toronto"], ["America/Sao_Paulo", "São Paulo", "São Paulo"],
  ["Asia/Dubai", "Dubai", "Dubai"], ["Asia/Kolkata", "India", "Indien"], ["Asia/Bangkok", "Bangkok", "Bangkok"],
  ["Asia/Shanghai", "China", "China"], ["Asia/Tokyo", "Tokyo", "Tokio"], ["Australia/Sydney", "Sydney", "Sydney"],
  ["Pacific/Auckland", "Auckland", "Auckland"], ["UTC", "UTC (world time)", "UTC (Weltzeit)"],
];

/** Time zones for the settings: the chosen one and this device's first, then common cities, then all IANA names. */
function timeZones(current: string): { common: { id: string; label: string }[]; all: { id: string; label: string }[] } {
  let list: string[] = [];
  try { list = (Intl as unknown as { supportedValuesOf?: (k: string) => string[] }).supportedValuesOf?.("timeZone") ?? []; } catch { list = []; }
  const de = getLang() === "de";
  const named = new Map(COMMON_ZONES.map(([id, en, dn]) => [id, de ? dn : en]));
  const label = (id: string) => {
    const city = named.get(id) ?? id.split("/").pop()!.replace(/_/g, " ");
    let time = "";
    try { time = new Intl.DateTimeFormat(de ? "de-DE" : "en-GB", { timeZone: id, hour: "2-digit", minute: "2-digit" }).format(new Date()); } catch { /* unknown zone */ }
    return time ? `${city} · ${time}` : city;
  };
  const mine = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const first = [...new Set([current, mine, ...COMMON_ZONES.map((z) => z[0])])].filter((z) => z && z.length <= 40);
  const seen = new Set(first);
  return {
    common: first.map((id) => ({ id, label: label(id) })),
    all: list.filter((z) => !seen.has(z) && z.length <= 40).map((id) => ({ id, label: id.replace(/_/g, " ") })),
  };
}
