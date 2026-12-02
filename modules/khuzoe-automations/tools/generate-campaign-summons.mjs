import {writeFile} from "node:fs/promises";
import {ACTIONS, MODULE, SUMMONS, VERSION, artwork, isProp} from "../scripts/summon-profiles.mjs";
import {normalizeAutomationData} from "../scripts/pack-normalization.mjs";

const root = new URL("../packData/", import.meta.url);
const images = {cannon: artwork.flame, hand: artwork.hand, nythera: "icons/svg/fire.svg",
  spirit: "icons/svg/wing.svg", fey: "icons/svg/wing.svg", woodland: "icons/svg/oak.svg"};
for (const d of SUMMONS) {
  const {key, id, type, rules} = d;
  const actions = {cast: "Evoca", command: "Gestisci evocazioni", config: isProp(key) ? "Scegli immagine token" : "Associa Actor"};
  const activities = {};
  for (const [action, name] of Object.entries(actions)) {
    const _id = ACTIONS[action];
    activities[_id] = {_id, type: "utility", name, sort: Object.keys(activities).length * 100000,
      activation: {override: true, type: action === "cast" ? (key === "fey" ? "minute" : "action") : "special", value: 1},
      consumption: {spellSlot: false, targets: [], scaling: {allowed: false}},
      target: {override: true, affects: {type: "self"}, prompt: false}, range: {override: true, units: "self"},
      duration: action === "cast" && type === "spell" ? {override: true, value: "1", units: "hour", concentration: true}
        : {override: true, units: "inst", concentration: false}, effects: [],
      roll: {formula: "", prompt: false, visible: false}, midiProperties: {confirmTargets: "never"}};
  }
  const system = {identifier: d.identifier, source: {rules, custom: "Khuzoe Automations"}, activities,
    description: {value: `<p>${d.notes}</p><p>${isProp(key) ? "Scegli immagine token personalizza l’aspetto." : "Associa Actor accetta il trascinamento dalla directory e dai compendi."} Usa Evoca per scegliere il punto sulla scena.</p>`},
    uses: {max: ["cannon","nythera"].includes(key) ? "1" : "", spent: 0, recovery: ["cannon","nythera"].includes(key) ? [{period: "lr", type: "recoverAll"}] : []}};
  if (type === "spell") Object.assign(system, {level: d.level, school: "con", properties: ["concentration","vocal","somatic"],
    activation: {type: key === "fey" ? "minute" : "action", value: 1}, duration: {value: "1", units: "hour"}, method: "spell"});
  else system.type = {value: "class"};
  const data = normalizeAutomationData({_id: id, _key: "!items!" + id, name: d.name, type, img: images[key], system,
    effects: [], flags: {cat: {automation: {source: MODULE, version: VERSION}}}, ownership: {default: 0}});
  await writeFile(new URL((type === "spell" ? "khuzoe-spells-2014/" : "khuzoe-class-features-2014/") + d.identifier + "_" + id + ".json", root), JSON.stringify(data, null, 2) + "\n");
}
const prop = {_id: "KhzSummonProp001", _key: "!actors!KhzSummonProp001", name: "Oggetto evocato", type: "npc", img: images.cannon,
  system: {attributes: {ac: {calc: "flat", flat: 20}, hp: {value: 1, max: 1}}, details: {type: {value: "construct"}, source: {rules: "2014"}},
    traits: {size: "sm"}},
  prototypeToken: {name: "Oggetto evocato", actorLink: true, texture: {src: images.cannon}, width: 1, height: 1,
    displayBars: 40, bar1: {attribute: "attributes.hp"}, sight: {enabled: false}},
  items: [], effects: [], flags: {}, ownership: {default: 0}};
await writeFile(new URL("khuzoe-summons-2014/Oggetto_evocato_KhzSummonProp001.json", root), JSON.stringify(prop, null, 2) + "\n");
