import {khuzoeLog} from "../diagnostics.mjs";
const label = id => id.split("-").map((part, i) =>
  i && ["of", "on", "the"].includes(part) ? part : part.charAt(0).toUpperCase() + part.slice(1)).join(" ");

export function registerRuleMenu(scope, getRules, save) {
  const Base = globalThis.foundry?.applications?.api?.ApplicationV2;
  if (!Base || !game.settings.registerMenu) return;
  class EngineRules extends Base {
    static DEFAULT_OPTIONS = {
      id: "khuzoe-engine-rules", position: {width: 710, height: 640},
      window: {title: "Khuzoe · Motore delle automazioni", resizable: true}
    };

    async _renderHTML() {
      const {active, rules} = getRules();
      const root = document.createElement("section");
      root.style.cssText = "display:flex;flex-direction:column;min-height:0;gap:12px";
      const message = document.createElement("p");
      message.textContent = active
        ? "Le voci selezionate usano il motore. Togli la spunta per tornare alla gestione precedente dal prossimo lancio."
        : "Il motore è disattivato nel mondo. Le scelte salvate varranno quando lo riattivi.";
      const list = document.createElement("div");
      list.style.cssText = "overflow:auto;display:grid;grid-template-columns:repeat(auto-fit,minmax(210px,1fr));gap:4px 12px";
      const selection = [];
      const modes = {steps:"Azioni", events:"Eventi di gioco", passive:"Passivi", native:"Controlli nativi", summon:"Evocazioni"};
      const types = {feat:"Capacità", spell:"Incantesimo", weapon:"Arma"};
      const filters = document.createElement("div");
      filters.className = "flexrow";
      filters.style.gap = "8px";
      const search = document.createElement("input"), mode = document.createElement("select");
      search.type = "search";
      search.placeholder = "Cerca per nome, tipo o anno";
      search.setAttribute("aria-label", search.placeholder);
      mode.setAttribute("aria-label","Gestione");
      mode.add(new Option("Tutte le regole", ""));
      for (const [value,name] of Object.entries(modes)) mode.add(new Option(name,value));
      filters.append(search,mode);
      function filter() {
        const words = search.value.toLocaleLowerCase().trim().replaceAll("-"," ").split(/\s+/);
        for (const {row,rule} of selection) {
          const match = (!mode.value || rule.mode === mode.value) && words.every(w => row.textContent.toLocaleLowerCase().includes(w));
          row.style.display = match ? "flex" : "none";
        }
      }
      mode.onchange = search.oninput = filter;
      message.textContent += " Per i controlli nativi la spunta attiva solo la diagnostica.";

      for (const rule of rules.sort((a, b) => a.identifier.localeCompare(b.identifier))) {
        const row = document.createElement("label");
        row.style.cssText = "display:flex;gap:8px;align-items:center;padding:5px 0;cursor:pointer";
        const box = document.createElement("input");
        box.type = "checkbox";
        box.name = rule.identifier;
        box.checked = rule.selected;
        selection.push({rule, box, row});
        const text = document.createElement("span");
        text.style.overflowWrap = "anywhere";
        const detail = document.createElement("small");
        detail.style.cssText = "display:block;opacity:.8";
        detail.textContent = [types[rule.type], rule.rules, modes[rule.mode]].filter(Boolean).join(" · ");
        text.append(label(rule.identifier), detail);
        row.title = rule.notes ?? rule.identifier;
        row.append(box, text);
        list.append(row);
      }
      const buttons = document.createElement("footer");
      buttons.className = "flexrow";
      buttons.style.gap = "8px";
      const all = document.createElement("button"), apply = document.createElement("button");
      all.type = apply.type = "button";
      all.textContent = "Seleziona tutte";
      all.addEventListener("click", () => { for (const {box} of selection) box.checked = true; });
      apply.textContent = "Salva scelte";
      apply.addEventListener("click", async () => {
        if (apply.disabled) return;
        apply.disabled = true;
        try {
          const changes = selection.filter(({rule, box}) => box.checked !== rule.selected)
            .map(({rule, box}) => ({identifier: rule.identifier, rules: rule.rules, type:rule.type, enabled: box.checked}));
          if (changes.length) await save(changes);
          await this.close();
        } catch (error) {
          khuzoeLog.error("Khuzoe · Impossibile salvare le scelte del motore.");
          console.error("Khuzoe | Motore", error);
          apply.disabled = false;
        }
      });
      buttons.append(all, apply);
      root.append(message, filters, list, buttons);
      return root;
    }

    _replaceHTML(result, content) { content.replaceChildren(result); }
  }
  game.settings.registerMenu(scope, "engineRules", {
    name: "Regole del motore", label: "Gestisci automazioni", icon: "fa-solid fa-list-check",
    hint: "Scegli per quali capacità usare il motore in questo mondo.",
    type: EngineRules, restricted: true
  });
}
