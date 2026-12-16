import {leftColumn, placeWidget, setIfChanged, setAttributeIfChanged} from "../../khuzoe-ui/scripts/ui.mjs";
import { MODULE_ID, formatDate, formatTime, esc } from "./calendar-math.mjs";

const STEPS = [
  { amount: -1, unit: "hour", label: "−1 h", title: "Indietro di un'ora" },
  { amount: -15, unit: "minute", label: "−15 m", title: "Indietro di 15 minuti" },
  { amount: 15, unit: "minute", label: "+15 m", title: "Avanti di 15 minuti" },
  { amount: 1, unit: "hour", label: "+1 h", title: "Avanti di un'ora" }
];

export class ClockWidget {
  constructor(controller, { open, collapsed = false, saveCollapsed, report, document = globalThis.document }) {
    this.controller = controller;
    this.open = open;
    this.collapsed = collapsed;
    this.saveCollapsed = saveCollapsed;
    this.report = report;
    this.document = document;
    this.saveQueue = Promise.resolve();
  }
  get blockedReason() {
    const c = this.controller;
    if (!c.isGM) return "Solo il GM può modificare il tempo.";
    if (!c.linked) return "Apri il calendario e collegalo a Foundry.";
    if (!(c.canControlClock ?? c.writable) || !c.context.localPullWrites) return "Servono un account wiki autorizzato e Wiki Sync in modalità Bidirezionale.";
    if (c.conflict || c.binding.pending || c.binding.incoming) return "Apri il calendario per completare l'allineamento.";
    if (c.busy || this.advancing) return "Aggiornamento in corso…";
    return "";
  }
  get steps() {
    const configured = this.controller.definition?.timeSystem?.quickSteps;
    return configured?.length ? configured.filter(step => ["minute", "hour", "day"].includes(step.unit) && Number.isFinite(step.amount)).map(step => ({
      ...step, label: `${step.amount > 0 ? "+" : ""}${step.amount} ${{ minute: "m", hour: "h", day: "g" }[step.unit]}`,
      title: `${step.amount > 0 ? "+" : ""}${step.amount} ${{ minute: "minuti", hour: "ore", day: "giorni" }[step.unit]}`
    })) : STEPS;
  }
  renderSteps(steps = this.steps, signature = JSON.stringify(steps)) {
    const controls = steps.map((step, index) => `<button type="button" data-step="${index}" data-direction="${step.amount > 0 ? "forward" : "back"}" aria-label="${esc(step.title)}">${esc(step.label)}</button>`);
    const middle = steps.findIndex((step, i) => step.unit === "minute" && step.amount > 0
      && steps[i - 1]?.unit === "minute" && steps[i - 1].amount < 0);
    controls.splice(middle < 0 ? Math.ceil(steps.length / 2) : middle, 0,
      '<input class="kc-hud-minutes" type="text" placeholder="± min" aria-label="Variazione in minuti" autocomplete="off" spellcheck="false" enterkeyhint="go">');
    this.controls.innerHTML = controls.join("");
    this.stepButtons = this.controls.querySelectorAll('[data-step]');
    this.stepButtons.forEach(button => button.addEventListener("click", () => this.advance(Number(button.dataset.step))));
    const input = this.minutes = this.controls.querySelector(".kc-hud-minutes");
    input.addEventListener("keydown", async event => {
      if (event.isComposing) return;
      if (event.key === "Escape") {
        event.preventDefault();
        input.value = "";
        input.blur();
      } else if (event.key === "Enter") {
        event.preventDefault();
        if (event.repeat || !input.value.trim()) return;
        if (await this.advanceMinutes(input.value)) input.value = "";
        else input.select();
      }
    });
    this.stepsSignature = signature;
  }
  create() {
    const root = this.document.createElement("section");
    root.id = `${MODULE_ID}-clock`;
    root.setAttribute("aria-label", "Orologio della campagna");
    root.innerHTML = `<div class="kc-hud-head">
      <button type="button" class="kc-hud-open" aria-label="Apri calendario">
        <i class="fa-solid fa-calendar-days" aria-hidden="true"></i>
        <span id="${root.id}-date" class="kc-hud-date"></span><span class="kc-hud-time"></span>
      </button>
      <button type="button" class="kc-hud-fold" aria-controls="${root.id}-date ${root.id}-content">
        <span class="kc-hud-indicator" aria-hidden="true"></span>
      </button>
    </div>
    <div id="${root.id}-content" class="kc-hud-content">
      <div class="kc-hud-status"></div>
      <button type="button" class="kc-hud-login" hidden><i class="fa-solid fa-right-to-bracket" aria-hidden="true"></i>Accedi alla wiki</button>
      <div class="kc-hud-controls" role="group" aria-label="Avanza o arretra il tempo"></div>
    </div>`;
    this.root = root;
    this.fold = root.querySelector(".kc-hud-fold");
    this.indicator = root.querySelector(".kc-hud-indicator");
    this.content = root.querySelector(".kc-hud-content");
    this.fold.addEventListener("click", () => this.toggleCollapsed());
    root.addEventListener("keydown", event => event.stopPropagation());
    this.controls = root.querySelector(".kc-hud-controls");
    this.loginButton = root.querySelector(".kc-hud-login");
    this.loginButton.addEventListener("click", () => {
      try { this.controller.client?.login(); }
      catch (error) { this.report(error); }
    });
    this.date = root.querySelector(".kc-hud-date"); this.time = root.querySelector(".kc-hud-time"); this.status = root.querySelector(".kc-hud-status");
    this.openButton = root.querySelector(".kc-hud-open");
    this.openButton.addEventListener("click", () => this.open());
    this.renderFold();
    this.renderSteps();
    this.dock();
  }
  dock() {
    if (!this.root) return;
    placeWidget(leftColumn(this.document).host, "clock", this.root);
  }
  renderFold() {
    this.date.hidden = this.collapsed;
    this.content.hidden = this.collapsed;
    this.indicator.textContent = this.collapsed ? "+" : "−";
    this.fold.setAttribute("aria-expanded", String(!this.collapsed));
    this.fold.setAttribute("aria-label", this.collapsed ? "Espandi calendario" : "Minimizza calendario");
  }
  toggleCollapsed() {
    const collapsed = !this.collapsed;
    this.collapsed = collapsed;
    this.renderFold();
    this.saveQueue = this.saveQueue.then(() => this.saveCollapsed(collapsed)).catch(this.report);
  }
  update(show = true) {
    if (!show) { this.destroy(); return; }
    if (!this.root) this.create();
    const c = this.controller, clock = c.clock, def = c.definition;
    const date = clock && def ? formatDate(def, clock.date) : "";
    const time = clock && def ? formatTime(clock.time) : c.busy ? "Caricamento…" : !c.context.campaignId ? "Seleziona campagna" : "Data non disponibile";
    setIfChanged(this.date, "textContent", date);
    setAttributeIfChanged(this.root, "data-has-clock", Boolean(clock && def));
    setIfChanged(this.time, "textContent", time);
    setAttributeIfChanged(this.openButton, "aria-label", ["Apri calendario", date, time].filter(Boolean).join(" · "));
    const status = !clock && c.error ? "Apri per vedere il problema" : c.error || c.conflict ? "Da allineare" : c.busy || this.advancing ? "Aggiornamento…" : "";
    setIfChanged(this.status, "textContent", status);
    setIfChanged(this.status, "hidden", !status);
    setIfChanged(this.status, "title", String(c.error || c.conflict || status));
    setIfChanged(this.loginButton, "hidden", !c.client?.login || (!!c.context.authenticated && !c.accessDenied));
    setIfChanged(this.controls, "hidden", !c.isGM || !c.linked);
    const steps = this.steps, signature = JSON.stringify(steps);
    if (signature !== this.stepsSignature) this.renderSteps(steps, signature);
    const reason = this.blockedReason;
    setIfChanged(this.minutes, "disabled", Boolean(reason));
    setIfChanged(this.minutes, "title", reason || "Minuti, ad esempio +3 o −12. Invio per applicare, Esc per annullare.");
    this.stepButtons.forEach(button => {
      setIfChanged(button, "disabled", Boolean(reason));
      setIfChanged(button, "title", reason || steps[Number(button.dataset.step)].title);
    });
  }
  advance(index) {
    return this.applyStep(this.steps[index]);
  }
  async advanceMinutes(value) {
    if (this.blockedReason) return false;
    const text = value.trim().replace("−", "-");
    const amount = Number(text);
    if (!/^[+-]?\d+$/.test(text) || !Number.isSafeInteger(amount * 60) || !amount) {
      this.report(new Error("Inserisci minuti interi diversi da zero, ad esempio +3 o −12."));
      return false;
    }
    return this.applyStep({amount, unit: "minute"});
  }
  async applyStep(step) {
    if (this.blockedReason || !step) return false;
    this.advancing = true; this.update();
    try { await this.controller.advance(step.amount, step.unit); return true; }
    catch (error) { this.report(error); return false; }
    finally { this.advancing = false; if (this.root) this.update(); }
  }
  destroy() {
    this.root?.remove();
    this.stepButtons = null;
    this.root = null;
  }
}
