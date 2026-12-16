export const ID = "khuzoe-inventory";
export const categories = ["all", "weapon", "armor", "gear", "consumable", "tool", "loot"];
export const pages=["items","spell","feat"];
const canPin=item=>item&&!hidden(item)&&((category(item)&&item.type!=="container")||item.type==="feat");
const armors = new Set(["light", "medium", "heavy", "shield", "natural"]);
const physical = new Set(["weapon", "equipment", "tool", "consumable", "loot", "container"]);
const unarmed = new Set(["unarmed-strike", "unarmedstrike", "colpo-senz-armi", "colpo-senzarmi"]);

export const tr = key => game.i18n.localize(`KHI.${key}`);
export const quantity = item => Number(item.system.quantity ?? 1);
export const allowed = actor => !!actor && ["character","npc"].includes(actor.type)
  && (game.user.isGM || actor.isOwner) && !actor.pack;
export const owns = (actor,item) => allowed(actor) && !!item && item.actor === actor
  && actor.items.get(item.id) === item && (game.user.isGM || item.isOwner !== false);
export const hidden = item => !game.user.isGM && item.system.identified === false;
export const itemName = item => hidden(item) ? item.system.unidentified?.name || tr("Unknown") : item.name;
export const itemImage = item => hidden(item) ? item.system.unidentified?.img || "icons/svg/mystery-man.svg" : item.img;
export const bar = () => game.khuzoeMonsterHud?.inventory;
const pinScope = actor => [game.world?.id, game.user.id, actor.uuid].join(":");
export const pref = key => game.settings.get(ID,key);
export function getPins(actor) {
  if (!allowed(actor)) return [];
  const saved = pref("pins")?.[pinScope(actor)];
  if (!Array.isArray(saved)) return [];
  return [...new Set(saved)].filter(id => {
    const item = actor.items.get(id);
    return canPin(item);
  }).slice(0,9);
}

export async function togglePin(actor,item) {
  if (!owns(actor,item) || !canPin(item) || !bar()) return;
  const ids = getPins(actor);
  if (!ids.includes(item.id) && ids.length >= 9) return ui.notifications.warn(tr("Limit"));
  const next = ids.includes(item.id) ? ids.filter(id=>id!==item.id) : [...ids,item.id];
  const saved = {...pref("pins")};
  if (next.length) saved[pinScope(actor)] = next;
  else delete saved[pinScope(actor)];
  await game.settings.set(ID,"pins",saved);
}

export async function removePins(actor,ids) {
  if(!allowed(actor)||!Array.isArray(ids)||!ids.length)return;
  const saved={...pref("pins")},key=pinScope(actor);
  if(!Array.isArray(saved[key]))return;
  saved[key]=saved[key].filter(id=>!ids.includes(id));
  if(!saved[key].length)delete saved[key];
  await game.settings.set(ID,"pins",saved);
}

export function category(item) {
  if (!physical.has(item.type)) return null;
  const s = item.system;
  if (item.type === "weapon" && (s.type?.value === "natural"
    || unarmed.has(s.identifier || item.identifier) || s.type?.baseItem === "unarmedStrike")) return null;
  if (item.type === "equipment") return armors.has(s.type?.value) ? "armor" : "gear";
  return item.type === "container" ? "bag" : item.type;
}

function duplicates(rows) {
  const count = new Map();
  for (const r of rows) count.set(r.name,(count.get(r.name) || 0)+1);
  return row => count.get(row.name) > 1;
}

// Do not flatten the document tree. A bag filter includes all its descendants.
export function inventory(actor,page="items") {
  const rows = [], bags = [], depleted=[];
  for (const item of actor.items) {
    const kind = page==="items"?category(item):item.type===page?page:null;
    if (!kind || (kind==="bag"&&quantity(item)<=0)) continue;
    const row = {item,kind,id:item.id,name:itemName(item),img:itemImage(item),qty:page==="items"?quantity(item):1,
      equipped:item.system.equipped === true, unknown:hidden(item), parents:[]};
    if(kind==="spell")row.level=Number(item.system.level)||0;
    if(kind==="feat")row.active=Array.from(item.system.activities?.values?.()??[]).some(a=>{
      const type=a.activation?.type||(!a.activation?.override&&item.system.activation?.type);
      return type&&type!=="passive"&&a.canUse!==false&&!a.isRider&&!a.flags?.cat?.hidden&&!a.midiProperties?.automationOnly;
    });
    (kind === "bag" ? bags : row.qty<=0?depleted:rows).push(row);
  }
  const byId = new Map(bags.map(b=>[b.id,b]));
  const duplicate = duplicates(bags), counters = new Map();
  for (const bag of bags) {
    const n = (counters.get(bag.name) || 0) + 1;
    counters.set(bag.name,n);
    bag.label = duplicate(bag) ? `${bag.name} ${n}` : bag.name;
    bag.count = 0;
  }
  const repeated = duplicates(rows);
  for (const row of [...rows,...depleted,...bags]) {
    const seen = new Set([row.id]);
    let parent = byId.get(row.item.system.container);
    while (parent && !seen.has(parent.id)) {
      seen.add(parent.id);
      if (row.kind !== "bag"&&row.qty>0) parent.count++;
      row.parents.push(parent.id);
      parent=byId.get(parent.item.system.container);
    }
    row.location = row.parents.map(id=>byId.get(id).label).reverse().join(" › ");
    row.duplicate = repeated(row);
  }
  const collator = new Intl.Collator(game.i18n.lang, {numeric:true,sensitivity:"base"});
  rows.sort((a,b)=>(a.level??0)-(b.level??0)||categories.indexOf(a.kind)-categories.indexOf(b.kind)
    || Number(b.equipped)-Number(a.equipped) || collator.compare(a.name,b.name));
  return {rows,bags,depleted,page};
}

export function filters(model){
  if(model.page==="spell")return ["all",...new Set(model.rows.map(r=>"lv"+r.level))];
  if(model.page==="feat")return ["all","active","passive"];
  return [...categories.filter(k=>k!=="tool"||model.rows.some(r=>r.kind===k)),...(model.depleted.length?["depleted"]:[])];
}
const fold=s=>String(s).normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().trim();
export function inView(model,cat,bag,query=""){
  const words=fold(query).split(/\s+/);
  return (cat==="depleted"?model.depleted:model.rows).filter(row=>{
    if(bag&&!row.parents.includes(bag))return false;
    if(cat!=="all"&&cat!=="depleted"&&row.kind!==cat&&"lv"+row.level!==cat
      &&!(row.kind==="feat"&&cat===(row.active?"active":"passive")))return false;
    const text=fold(row.name+" "+row.location);
    return words.every(w=>text.includes(w));
  });
}

// Use the same activity selection rules as the Action Bar when present.
// A separate inventory installation falls back to native 5e Item.use.
export async function capability(item) {
  const api=bar();
  const fallback={active:false,plain:false,blocked:false};
  if (!item || hidden(item) || quantity(item)<=0) return fallback;
  const unprepared=item.type==="spell"&&item.actor?.type==="character"&&item.system.level&&item.system.canPrepare&&item.system.prepared===0;
  if (api) {
    const option=await api.inspectItem(item);
    const plain=api.simpleStack(option);
    return {option,plain,active:plain || (option.hasActivities && !option.passive && !option.unavailable),
      blocked:!!(option.blocked||unprepared)};
  }
  const all=Array.from(item.system.activities?.values?.() ?? []);
  const uses=item.system.uses;
  const plain=item.type==="consumable" && !all.length && Number.isInteger(quantity(item))
    && (!Number(uses?.max) || (Number(uses.max)===1 && uses.autoDestroy && !Number(uses.spent)));
  const active=all.some(a=>a.canUse!==false && !a.isRider && !a.flags?.cat?.hidden
    && !a.midiProperties?.automationOnly && !a.flags?.["khuzoe-automations"]?.saveOnly);
  return {plain,active:plain||active,blocked:!!unprepared||(!plain && uses?.max>0 && uses.value===0)};
}

export async function useItem(actor,item,expected,event,valid) {
  if (!owns(actor,item) || !valid()) return;
  const status=await capability(item);
  if (!valid() || !owns(actor,item) || !status.active || status.blocked || quantity(item)!==expected || expected<1) return;
  if (status.plain) {
    const ok=bar() ? await bar().consumeOne(item,expected) : await item.update({"system.quantity":expected-1});
    if (ok && quantity(item)===expected-1) return {item,quantity:expected-1};
  } else if (status.option) await bar().useAction(status.option,event);
  else await item.use({event});
}
