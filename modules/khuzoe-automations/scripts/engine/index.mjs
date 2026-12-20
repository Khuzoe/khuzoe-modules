import {registerSheetRules,sheetInfo} from "./sheet.mjs";
import {registerBook} from "./book-menu.mjs";
import {extensionApi,registerExtensions} from "./extension.mjs";
import {registerHints} from "./targets.mjs";
import {registerRuleMenu} from "./menu.mjs";
import {compileCatalog} from "./core.mjs";
import {pilotRules} from "./catalog.mjs";
import {services} from "./services.mjs";
import {createCatAdapter} from "./cat.mjs";
import {auxiliaryStatus, compileEventPlan, keyOf, programRules, programStatus, recordDefinition, setSelector, inspectNative, previewPassive} from "./programs.mjs";

const scope = "khuzoe-automations";
const catalog = compileCatalog(pilotRules, services);
let active = true;
let legacy = new Set();
const selected = rule => !legacy.has(rule.rules + ":" + rule.identifier) && !legacy.has(keyOf(rule));
const enabled = rule => active && selected(rule);
setSelector(enabled);
const adapter = createCatAdapter(catalog, enabled);
const isPilot = d => catalog.find(d.rules, d.identifier);
export function routeEngineMacro(definition) {
  return isPilot(definition) ? adapter.route(definition) : compileEventPlan(definition);
}
routeEngineMacro.automation = definition => recordDefinition(definition, isPilot(definition));

function status() {
  const pilot = adapter.status().map(row => ({...row, mode:"steps"}));
  return [...pilot, ...programStatus()].map(row => ({...row, key:keyOf(row), selected:selected(row)}));
}

export function registerEngineSettings() {
  const updateEnabled = value => { active = value !== false; };
  const updateLegacy = value => { legacy = new Set(Array.isArray(value) ? value : []); };
  game.settings.register(scope, "automationEngine", {
    name: "Motore Khuzoe",
    hint: "Usa il motore per i nuovi lanci. Disattiva per ripristinare la gestione precedente. Gli effetti nativi restano gestiti da Foundry.",
    scope: "world", restricted: true, config: true, type: Boolean, default: true, onChange: updateEnabled
  });
  game.settings.register(scope, "engineLegacy", {
    scope: "world", restricted: true, config: false, type: Array, default: [], onChange: updateLegacy
  });
  updateEnabled(game.settings.get(scope, "automationEngine"));
  updateLegacy(game.settings.get(scope, "engineLegacy"));
  registerBook(scope);
  registerHints(scope);
  registerExtensions(()=>active);
  registerSheetRules(()=>active);
  registerRuleMenu(scope, () => ({active, rules:status()}), saveSelections);
}

async function saveSelections(changes) {
  if (!game.user?.isGM) throw Error("Solo il GM può modificare il motore.");
  const next = new Set(legacy);
  const known = status();
  for (const {identifier, rules, type, enabled} of changes) {
    const group = known.filter(row => row.identifier === identifier && row.rules === rules);
    const matches = group.filter(row => !type || row.type === type);
    if (!matches.length || typeof enabled !== "boolean") throw Error("Regola o stato non valido.");
    const old = rules + ":" + identifier;
    if (group.length > 1 && next.delete(old)) for (const row of group) next.add(row.key);
    for (const row of matches) {
      if (enabled) {
        next.delete(row.key);
        next.delete(old);
      } else next.add(group.length > 1 ? row.key : old);
    }
  }
  await game.settings.set(scope, "engineLegacy", [...next]);
}

export const engineApi = Object.freeze({
  version:"0.55.0", sheet:sheetInfo, extensions:extensionApi, status, auxiliaryStatus, inspectNative, previewPassive,
  blocks:()=>import("../blocks/index.mjs"),
  rules: () => structuredClone(programRules().map(row => ({...row, ...isPilot(row)?.rule}))),
  setEnabled(identifier, enabled, rules = "2014", type) {
    return saveSelections([{identifier, rules, type, enabled}]);
  }
});
