import { esc, formatDate, formatTime, recurrence, REPEATS, VISIBILITIES } from "./calendar-math.mjs";
import { readSimpleWorld, readBackup, convertSimpleCalendar, REBORN, LEGACY } from "./simple-calendar.mjs";
import { inspectDestination, planMigration, runMigration } from "./migration.mjs";

const Base = foundry.applications.api.HandlebarsApplicationMixin(foundry.applications.api.ApplicationV2);
const save = (name, value) => foundry.utils.saveDataToFile(JSON.stringify(value, null, 2), "application/json", name + ".json");
const action = (id, name, icon, primary = false) => `<button type="button" data-migration="${id}" class="${primary ? "kc-primary" : ""}"><i class="fa-solid fa-${icon}" aria-hidden="true"></i>${name}</button>`;
const message = text => `<p class="kc-notice" role="alert">${esc(text)}</p>`;
const stamp = (d, clock) => `${esc(formatDate(d, clock.date))} · ${esc(formatTime(clock.time, true))}`;
const notes = n => n === 1 ? "1 nota" : `${n} note`;
const entries = n => n === 1 ? "1 voce" : `${n} voci`;
const repairLabel = "Conserva solo l’inizio per gli intervalli invertiti";
const check = (key, name, state) => `<label class="kc-check"><input type="checkbox" name="${key}" ${state ? "checked" : ""}>${name}</label>`;
const fromWorld = () => [REBORN, LEGACY].some(id => game.modules.get(id)?.active);

function preview(converted) {
  const { definition: d, clock, events, daysPerYear, warnings } = converted;
  const shared = events.filter(e => e.visibility === "players").length;
  return `<section class="kc-import-preview">
    <strong>${stamp(d, clock)}</strong>
    <div class="kc-import-numbers">${[["Mesi",d.months.length],["Giorni all’anno",daysPerYear],["Solo DM",events.length-shared],["Giocatori",shared]]
      .map(([name,n]) => `<div><b>${n}</b><span>${name}</span></div>`).join("")}</div>
    <details class="kc-details"><summary>Struttura · ${d.weekdays.length} giorni alla settimana · ${d.timeSystem.hoursPerDay} ore al giorno</summary>
      <p>${d.weekdays.map(w => esc(w.name)).join(" · ")}</p>
      <p>${d.months.map(m => `${esc(m.name)} (${m.days})`).join(" · ")}</p>
    </details>
    ${events.length ? `<details class="kc-details"><summary>Controlla ${entries(events.length)} e destinatari</summary>
      <div class="kc-import-events">${events.map(e => `<details><summary>${esc(e.title)} · ${VISIBILITIES[e.visibility]}</summary>
      <p>${esc(formatDate(d,e.start.date))} ${e.allDay ? "" : formatTime(e.start.time,true)}${e.end ? ` → ${esc(formatDate(d,e.end.date))} ${e.allDay ? "" : formatTime(e.end.time,true)}` : ""}
      ${REPEATS[recurrence(e)] || ""}</p><p class="kc-description">${esc(e.description)}</p><p>${e.tags.map(esc).join(" · ")}</p></details>`).join("")}</div>
    </details>` : ""}
    ${warnings.length ? `<ul class="kc-import-warnings">${warnings.map(w => `<li>${esc(w)}</li>`).join("")}</ul>` : ""}
  </section>`;
}

let instance;
export function openMigration(controller, afterImport) {
  if (!controller.isGM) return;
  if (instance?.running) return;
  instance ??= new MigrationWindow(controller);
  instance.afterImport = afterImport;
  return instance.render({ force: true });
}

export class MigrationWindow extends Base {
  static DEFAULT_OPTIONS = { id: "khuzoe-calendar-import", classes: ["khuzoe-calendar","kc-editor","kc-import"],
    window: { title: "Importa da Simple Calendar Reborn", icon: "fa-solid fa-file-import", resizable: true },
    position: { width: 660, height: 730 } };
  static PARTS = { content: { template: "modules/khuzoe-calendar/templates/content.hbs" } };
  constructor(controller) {
    super();
    this.controller = controller;
    this.optionsImport = { share: false, almanac: true, startOnly: false, useSourceClock: false };
  }
  async _prepareContext(options) {
    const content = `<section>
      <span class="kc-eyebrow">1 · Origine</span>
      <h2>Simple Calendar Reborn</h2>
      <p class="kc-note">Leggi la copia salvata nel mondo oppure carica il JSON esportato con configurazione e note. L’originale resta intatto.</p>
      <div class="kc-import-buttons">${fromWorld() ? action("world", "Leggi dal mondo", "globe", true) : ""}
        ${action("browse", "Scegli file JSON", "folder-open", !fromWorld())}
        <input type="file" accept=".json,application/json" hidden></div></section>
      <div class="kc-import-body"></div><div class="kc-import-status" role="status" aria-live="polite"></div>`;
    return { ...await super._prepareContext(options), content };
  }
  async _onRender(context, options) {
    await super._onRender(context, options);
    const root = this.element.querySelector(".kc-content");
    root.addEventListener("click", event => {
      const button = event.target.closest("[data-migration]");
      if (button && !button.disabled) void this.handle(button.dataset.migration);
    });
    root.addEventListener("change", event => {
      const field = event.target;
      if (field.type === "file") {
        const file = field.files[0];
        field.value = "";
        if (file) void this.handle("file", file);
        return;
      }
      if (field.name === "source") {
        this.index = Number(field.value);
        this.optionsImport.share = this.optionsImport.startOnly = this.optionsImport.useSourceClock = false;
        this.destination = null;
      } else if (Object.hasOwn(this.optionsImport, field.name)) this.optionsImport[field.name] = field.checked;
      else return;
      this.status.textContent = "";
      this.update();
    });
    this.update();
  }
  get status() { return this.element.querySelector(".kc-import-status"); }
  get source() { return this.sources?.[this.index]; }
  update() {
    const body = this.element.querySelector(".kc-import-body");
    this.converted = this.plan = null;
    if (!this.source) { body.replaceChildren(); return; }
    const source = this.source, opts = this.optionsImport;
    let html = `<div class="kc-import-source"><label>Calendario di origine<select name="source">${this.sources.map((s,i) =>
      `<option value="${i}" ${i === this.index ? "selected" : ""}>${esc(s.name)} · ${notes(s.notes.length)}</option>`).join("")}</select></label>
      ${action("original","Salva originale","download")}</div>
      <div class="kc-import-choices">
      ${source.notes.length && !source.restricted ? check("share","Condividi con i giocatori le note che tutti potevano leggere",opts.share) : ""}
      ${opts.startOnly ? check("startOnly",repairLabel,true) : ""}
      <p class="kc-note">Le note riservate, personali o con permessi incerti restano visibili solo ai DM. Nessuna nota diventa pubblica.</p>
      ${source.calendar.moons?.length || source.calendar.seasons?.length || source.calendar.year?.yearNames?.length || source.calendar.leapYear?.rule && source.calendar.leapYear.rule !== "none"
        ? check("almanac","Crea una nota per il DM con stagioni, lune e regole dell’anno",opts.almanac) : ""}
      </div>`;
    try {
      this.converted = convertSimpleCalendar(source, opts);
      html += `<div class="kc-import-line"><span class="kc-eyebrow">2 · Anteprima Khuzoe</span>${action("converted","Scarica conversione","download")}</div>${preview(this.converted)}`;
    } catch (error) {
      body.innerHTML = html + message(error.message) + (error.code === "INVERTED_RANGE" ?
        check("startOnly",repairLabel,false) : "");
      return;
    }
    const campaign = this.controller.context.campaignId;
    html += `<section class="kc-import-target"><span class="kc-eyebrow">3 · Destinazione wiki</span>
      <div class="kc-import-line"><strong>${esc(campaign || "Campagna non selezionata")}</strong>${action("inspect",this.destination ? "Rileggi destinazione" : "Verifica destinazione","rotate",!this.destination)}</div>`;
    if (this.destination) {
      try {
        this.controller.assertContext(this.origin);
        const plan = this.plan = planMigration(this.converted, this.destination, opts);
        const { calendar } = this.destination;
        html += `<p>${esc(calendar.definition.name)} · ${stamp(calendar.definition,calendar.clock)}</p>
          <p>Da aggiungere · ${plan.pending.length} &nbsp; Già importate · ${plan.skipped.length} &nbsp; Presenti sulla wiki · ${plan.saved}</p>
          ${plan.writeStructure ? message("Il calendario di origine sostituirà la struttura, la data e l’ora della campagna wiki.") :
            check("useSourceClock","Sostituisci anche data e ora della wiki con quelle di origine",opts.useSourceClock)}
          <footer class="kc-form-actions">${action("backup","Backup destinazione","download")}
            ${plan.setTime || plan.pending.length ? action("commit","Importa nella wiki","file-import",true) : "<strong>Nessuna modifica necessaria</strong>"}</footer>`;
      } catch (error) {
        this.plan = null;
        html += message(error.message) + action("backup","Backup destinazione","download");
      }
    } else html += '<p class="kc-note">La verifica legge la campagna senza scrivere. Potrai salvare un backup prima di confermare.</p>';
    body.innerHTML = html + "</section>";
  }
  async handle(type, file) {
    const c = this.controller;
    if (this.running || !c.isGM) return;
    if (type === "browse") return this.element.querySelector('[type="file"]').click();
    this.running = true;
    const root = this.element.querySelector(".kc-content");
    root.inert = true;
    this.status.textContent = "";
    try {
      if (type === "world" || type === "file") {
        this.sources = this.destination = null;
        this.update();
        if (file?.size > 32*1024*1024) throw new Error("File oltre 32 MiB. Esporta un singolo calendario da Reborn.");
        const data = file ? JSON.parse((await file.text()).replace(/^\uFEFF/,"")) : readSimpleWorld();
        this.sources = readBackup(data, file?.name.replace(/\.json$/i,""));
        this.original = data;
        this.index = Math.max(0, this.sources.findIndex(s => s.active));
        this.optionsImport = { share: false, almanac: true, startOnly: false, useSourceClock: false };
        this.update();
      } else if (type === "original") save("simple-calendar-export", this.original);
      else if (type === "converted") {
        const { definition, clock, events, warnings } = this.converted;
        save("khuzoe-calendar-conversione", { schemaVersion: 2, definition, clock, events, warnings });
      } else if (type === "backup") {
        c.assertContext(this.origin);
        save("khuzoe-calendar-prima-dell-importazione", this.destination);
      } else if (type === "inspect") {
        this.origin = c.captureContext();
        this.destination = null;
        this.update();
        this.status.textContent = "Verifica della campagna…";
        this.destination = await inspectDestination(c, this.origin);
        this.status.textContent = "";
        this.update();
        this.element.querySelector(".kc-import-target")?.scrollIntoView({block:"nearest"});
      } else if (type === "commit" && this.plan) {
        const { pending, setTime, writeStructure, version } = this.plan;
        c.assertContext(this.origin);
        const question = `<p>Importare «${esc(this.source.name)}» nella campagna wiki <strong>${esc(c.context.campaignId)}</strong>?</p>
          <p>Voci da aggiungere · ${pending.length}. Visibili ai giocatori · ${pending.filter(e => e.visibility === "players").length}.
          ${writeStructure ? "La struttura e la data della wiki saranno sostituite." : setTime ? "La data della wiki sarà sostituita." : "La data della wiki resta invariata."}</p>
          <p>Il salvataggio avviene in più passaggi. Se si interrompe, ripeti l’importazione dallo stesso file. I dati originali e il tempo di Foundry restano intatti.</p>`;
        if (!await foundry.applications.api.DialogV2.confirm({window:{title:"Conferma migrazione"},content:question,yes:{label:"Importa"},no:{label:"Annulla",default:true}})) return;
        this.status.textContent = "Salvataggio in corso…";
        this.status.scrollIntoView({block:"nearest"});
        const result = await runMigration(c, this.converted, { origin:this.origin, version, useSourceClock:this.optionsImport.useSourceClock,
          progress:(n,total) => { this.status.textContent = `Voci salvate · ${n} di ${total}`; } });
        this.sources = this.original = this.destination = null;
        this.update();
        this.afterImport?.();
        this.status.textContent = `Migrazione completata. Voci trasferite · ${result.added}. Già presenti · ${result.skipped}. ${fromWorld() ? "Disattiva Simple Calendar e ricarica Foundry. " : ""}Per condividere l’orologio premi «Collega calendario a Foundry».`;
      }
    } catch (error) {
      if (type === "commit") { this.destination = null; this.update(); }
      this.status.innerHTML = message(error instanceof SyntaxError ? "File JSON non valido. Seleziona un’esportazione di Simple Calendar." : error.message);
      this.status.scrollIntoView({block:"nearest"});
    } finally { this.running = false; root.inert = false; }
  }
  async close(options) {
    if (this.running) return this;
    instance = null;
    return super.close(options);
  }
}
