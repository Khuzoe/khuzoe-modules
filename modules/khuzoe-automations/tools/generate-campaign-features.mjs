import {mkdir, writeFile} from "node:fs/promises";
import {CAMPAIGN_AUTOMATIONS} from "../scripts/campaign-features.mjs";
import {normalizeAutomationData} from "../scripts/pack-normalization.mjs";
import {VERDICT_ACTIVITIES} from "../scripts/radiant-verdict.mjs";

// Campaign rules transcribed from the audited Items; no world database is read or changed.
const content = {
  verdict: ["icons/magic/holy/projectiles-blades-salvo-yellow.webp", "<p><strong>Sfruttare i punti deboli.</strong> La soglia di critico dei tuoi attacchi si riduce di 1.</p><p><strong>Empowered Smite.</strong> Il massimo di Divine Smite sale a 7d8, oppure 8d8 contro i non morti.</p><p><strong>Taglio nella trama.</strong> Quando spendi uno slot di 4° livello o superiore per Divine Smite, il bersaglio effettua un tiro salvezza di Costituzione con CD 8 + il tuo bonus di competenza + il tuo modificatore di Carisma. Se fallisce, perde 1d4 slot ancora disponibili, partendo dal livello più basso.</p><p>Dopo un colpo in mischia con un’arma, scegli lo slot nella proposta di Divine Smite. Per tirare separatamente, seleziona il bersaglio e usa Divine Smite dal Boon. Scegli lo slot e indica se il colpo era critico. Puoi usare anche Magia del Patto.</p>"],
  defense: ["icons/skills/melee/shield-block-gray-yellow.webp", "<p><em>Rinunci alla precisione dei tuoi colpi per concentrare ogni movimento sulla difesa e sulla reazione agli attacchi avversari.</em></p><p>All'inizio del tuo turno, prima di effettuare il tuo primo attacco, puoi scegliere di attivare <strong>Difesa Impenetrabile</strong>. Fino all'inizio del tuo prossimo turno, tutti i tuoi attacchi vengono effettuati con <strong>svantaggio</strong>, indipendentemente da qualsiasi bonus o effetto che normalmente concederebbe vantaggio o annullerebbe lo svantaggio.</p><p>Durante questo periodo, tutti i tiri per colpire effettuati contro di te vengono effettuati con <strong>svantaggio</strong>.</p>"],
  premonition: ["icons/magic/perception/eye-ringed-glow-angry-small-red.webp", "<p>Quando una creatura ostile ti colpisce con un attacco, ottieni +1 alla Classe Armatura fino all'inizio del tuo turno successivo. Il bonus si accumula fino al tuo modificatore di Saggezza.</p>"],
  reasoning: ["icons/magic/perception/eye-tendrils-web-purple.webp", "<p>Quando effettui una prova di caratteristica, un tiro salvezza o un tiro per colpire, puoi scegliere di applicare Ragionamento Preciso prima di conoscere l'esito. Tira 1d6 e aggiungi il risultato al tiro.</p><p>Usi pari al modificatore di Intelligenza (minimo 1), recuperati al riposo lungo. Ogni 20 naturale su un tiro salvezza o un tiro per colpire recupera un uso.</p>"],
  lucky: ["icons/magic/perception/eye-tendrils-web-purple.webp", "<p>Quando usi Ragionamento Preciso per migliorare un tiro salvezza, puoi scegliere di ottenere anche vantaggio su quel tiro.</p><p>Se possiedi Eludere (Evasion), si applica anche agli effetti che consentono un tiro salvezza su Intelligenza per dimezzare i danni.</p>"],
  regeneration: ["icons/magic/life/heart-cross-strong-purple-orange.webp", "<p>The shield guardian regains 10 hit points at the start of its turn if it has at least 1 hit point.</p>"]
};

function utility(id, name) {
  return {_id: id, type: "utility", name,
    activation: {type: "special", value: null, override: true},
    consumption: {targets: [], scaling: {allowed: false}, spellSlot: false},
    duration: {units: "inst", concentration: false, override: true}, effects: [],
    target: {override: true, prompt: false, affects: {type: "self"}, template: {units: "ft"}},
    range: {units: "self", override: true}, roll: {formula: "", prompt: false, visible: false},
    midiProperties: {confirmTargets: "never"}, uses: {max: "", spent: 0, recovery: []}
  };
}
function verdictActivities() {
  const {use, pact, damage} = VERDICT_ACTIVITIES;
  const activities = {};
  for (const [id, name] of [[use, "Divine Smite"], [pact, "Divine Smite (slot del Patto)"], [damage, "Divine Smite · danni radianti"]]) {
    const activity = utility(id, name);
    activity.target.affects = {type: "creature", count: "1"};
    activity.range = {units: "any", override: true};
    activities[id] = activity;
  }
  const rider = activities[damage];
  delete rider.roll;
  rider.type = "damage";
  rider.damage = {critical: {allow: false}, parts: [{custom: {enabled: true, formula: "2d8"}, types: ["radiant"]}]};
  rider.flags = {cat: {hidden: true}};
  Object.assign(rider.midiProperties, {automationOnly: true, magicDamage: true, magicEffect: true});
  return activities;
}

const selected = process.argv[2] ? CAMPAIGN_AUTOMATIONS.filter(data => data.key === process.argv[2]) : CAMPAIGN_AUTOMATIONS;
if (!selected.length) throw new Error("Capacità di campagna sconosciuta.");
for (const data of selected) {
  const id = data.uuid.split(".").at(-1), [img, description] = content[data.key];
  const activities = data.key === "verdict" ? verdictActivities() : {};
  if (data.key === "defense") activities.KhzGuardActivate = utility("KhzGuardActivate", "Attiva Difesa Impenetrabile");
  const groups = data.key === "defense" ? ["roll", "combat"]
    : data.key === "reasoning" ? ["roll", "save", "check", "skill", "tool"]
    : data.key === "regeneration" ? ["combat"] : data.key === "lucky" ? [] : ["roll"];
  const item = {_id: id, _key: `!items!${id}`, name: data.name, type: "feat", img,
    system: {identifier: data.identifier, source: {rules: data.rules, custom: data.key === "regeneration" ? "Shield Guardian 2014" : "Cripta di Sangue"},
      description: {value: description, chat: ""}, type: {value: data.key === "regeneration" ? "monster" : "class"},
      activities, uses: data.key === "reasoning" ? {max: "max(1, @abilities.int.mod)", spent: 0, recovery: [{period: "lr", type: "recoverAll"}]} : {max: "", spent: 0, recovery: []},
      properties: [], requirements: ""},
    effects: [], folder: null, sort: 0, ownership: {default: 0},
    flags: {cat: {automation: {source: data.source, version: data.version}, macros: Object.fromEntries(groups.map(group => [group, [{source: data.source, rules: data.rules, identifier: data.identifier}]]))},
      "khuzoe-automations": {campaignFeature: data.key}, "midi-qol": {forceCEOff: true}}
  };
  const pack = data.uuid.includes(".KhuzoeNpc") ? "khuzoe-npc-features-2014" : "khuzoe-class-features-2014";
  if (data.key === "verdict") {
    item.system.source.custom = "Mago Folle";
    item.system.type = {value: "supernaturalGift", subtype: "epicBoon"};
  }
  const directory = new URL(`../packData/${pack}/`, import.meta.url);
  await mkdir(directory, {recursive: true});
  await writeFile(new URL(`${data.name.replace(/\W+/g, "_")}_${id}.json`, directory), JSON.stringify(normalizeAutomationData(item), null, 2) + "\n");
}
console.log(`Generate ${selected.length} capacità della campagna, senza accesso ai mondi.`);
