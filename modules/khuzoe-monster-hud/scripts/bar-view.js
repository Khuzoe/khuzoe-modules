import {ABILITIES} from "./constants.js";
import {STANDARD, modifier, simpleStack,timings} from "./bar-model.js";

export const VIEWS = ["actions","standard","inventory","macros"];
const icons = ["wand-magic-sparkles","dice-d20","bag-shopping","terminal"];
const tr = key => game.i18n.localize(`KHMH.Bar.${key}`);
const esc = value => foundry.utils.escapeHTML(String(value ?? ""));
const fa = icon => `<i class="fa-solid fa-${icon}" aria-hidden="true"></i>`;
const signed = value => Number.isFinite(value) ? `${value >= 0 ? "+" : ""}${value}` : "–";
const back = () => `<button type="button" class="khmh-chip" data-action="back">${fa("chevron-left")}${esc(tr("back"))}</button>`;
const heading = (title,controls="") => `<div class="khmh-meta"><strong>${esc(title)}</strong>${controls}</div>`;

export function timingRail(active){
  const glyphs=["swords","bolt","reply"];
  return `<nav class="khmh-timing" aria-label="${esc(tr("timing"))}">${timings.map((type,i)=>{
    const label=tr(type);
    return `<button type="button" data-action="timing" data-timing="${type}" aria-pressed="${active===type}"
      data-tooltip-text="${esc(active===type?tr("allTiming"):label)}" aria-label="${esc(label)}">${fa(glyphs[i])}</button>`;
  }).join("")}</nav>`;
}

export function sheetButton(actor) {
  if (!game.khuzoeCharacterSheet?.canOpen(actor)) return "";
  const label = esc(game.i18n.localize("KCS.OpenSheet"));
  return `<button type="button" class="khmh-open-sheet" data-action="khuzoeSheet"
    data-tooltip-text="${label}" aria-label="${label}">${fa("user-shield")}</button>`;
}

export function barFooter({token, portrait, view, hasMore, pinned, reveal, nameRevealed}) {
  const name = esc(token.name || token.actor.name);
  const nav = VIEWS.map((id,i)=>`<button type="button" data-action="view" data-view="${id}"
      aria-label="${esc(tr(id))}"
      aria-pressed="${id === view}">${fa(icons[i])}<span>${esc(tr(id))}</span></button>`).join("");
  const tool = (id, icon, key) => `<button type="button" class="icon" data-action="${id}"
    data-tooltip="KHMH.HUD.${key}" aria-label="${esc(game.i18n.localize("KHMH.HUD."+key))}">${fa(icon)}</button>`;
  return `<footer class="khmh-dock">
    <button type="button" class="khmh-who" data-action="sheet" aria-label="${name}">${portrait}<strong>${name}</strong></button>
    <nav class="khmh-tabs">${nav}</nav>
    <div class="khmh-header-actions">
      ${hasMore ? `<button type="button" class="icon" data-action="more" data-tooltip-text="${esc(tr("more"))}" aria-label="${esc(tr("more"))}">${fa("ellipsis")}</button>` : ""}
      ${reveal ? tool("toggleName",nameRevealed ? "eye-slash" : "eye",nameRevealed ? "HideName" : "RevealName") : ""}
      ${token.actorOnly?"":tool("pin",pinned ? "thumbtack-slash" : "thumbtack","Pin")}
      ${tool("config","gear","Configure")}
    </div>
  </footer>`;
}

function command(id, icon, label, index, active=false, hint=label) {
  const key = (index+1)%10;
  return `<button type="button" class="khmh-action khmh-command" data-action="command" data-command="${id}"
    data-shortcut="${key}" aria-label="${esc(hint)}" data-tooltip-text="${esc(hint)}" ${active ? 'aria-pressed="true"' : ""}>
    <span class="khmh-number">${key}</span>${fa(icon)}<span class="khmh-action-label">${esc(label)}</span>
  </button>`;
}

export function standardPanel(actor, menu) {
  if (menu === "skills") {
    const skills = Object.entries(actor.system.skills ?? {}).map(([key,data]) => {
      const label = game.i18n.localize(CONFIG.DND5E.skills?.[key]?.label ?? key);
      return `<button type="button" data-action="skill" data-skill="${esc(key)}">
        <span>${esc(label)}</span><b>${signed(data.total)}</b></button>`;
    }).join("");
    return heading(tr("skills"),back()) + `<div class="khmh-skills">${skills}</div>`;
  }
  const labels = ABILITIES.map(key => {
    const data = CONFIG.DND5E.abilities[key];
    return {key, label:game.i18n.localize(data?.label ?? key), short:game.i18n.localize(data?.abbreviation ?? key).toUpperCase()};
  });
  const rows = ["check","save"].map((kind,i) => {
    const title = tr(kind);
    return `<span class="khmh-rowname">${fa(i ? "shield-halved" : "dice-d20")}${esc(title)}</span>`
      + labels.map(({key,label}) => {
        const score = modifier(actor.system.abilities?.[key],i);
        const text = esc(`${title} · ${label} ${signed(score)}`);
        return `<button type="button" class="khmh-mod" data-action="${kind}" data-ability="${key}"
          data-tooltip-text="${text}" aria-label="${text}" ${score == null ? "disabled" : ""}>${signed(score)}</button>`;
      }).join("");
  }).join("");
  const active = new Set(Array.from(actor.effects ?? []).filter(e => !e.disabled && !e.duration?.expired && !e.isSuppressed)
    .map(e => e.flags?.["khuzoe-automations"]?.expandedSpell?.identifier));
  return `<div class="khmh-checks"><span></span>
    ${labels.map(({short}) => `<span>${esc(short)}</span>`).join("")}${rows}</div>
    <div class="khmh-grid">${STANDARD.map(([id,icon],i) => command(id,icon,tr(id),i,active.has(id))).join("")}</div>`;
}

export function inventoryPanel(items, selected, undo, busy) {
  const item = selected?.item;
  const plain = selected && simpleStack(selected);
  const blocked = selected?.blocked || (!selected?.hasActivities && !plain ? "NoActivity" : "");
  const use = item && `<button type="button" class="khmh-chip khmh-use" data-action="useConsumable"
    ${blocked || busy ? "disabled" : ""}>${fa("check")}${esc(tr(plain ? "consume" : "use"))}</button>`;
  const controls = item
    ? `${blocked ? `<small>${esc(tr(blocked))}</small>` : ""}${use}${back()}`
    : `<span>${items.length} ${esc(tr("types"))} · ${items.reduce((n,it) => n+Number(it.system.quantity ?? 1),0)} ${esc(tr("objects"))}</span>
       ${undo ? `<button type="button" class="khmh-chip" data-action="undoConsume">${fa("rotate-left")}${esc(tr("undo"))}</button>` : ""}`;
  const title = item ? `${item.name} ×${selected.quantity}` : tr("inventory");
  const bag = game.khuzoeInventory?.open ? `<button type="button" class="khmh-chip" data-action="openInventory"
    aria-label="${esc(game.i18n.localize("KHI.Open"))}" data-tooltip-text="${esc(game.i18n.localize("KHI.Open"))}">${fa("bag-shopping")}</button>` : "";
  return heading(title,controls+bag) + (items.length ? `<div class="khmh-grid khmh-bag">${items.map((it,i)=>{
    const qty = Number(it.system.quantity ?? 1);
    const uses = it.system.uses;
    const details = `${it.name} ×${qty}${uses?.max > 0 ? ` · ${uses.value}/${uses.max}` : ""}`;
    return `<button type="button" class="khmh-action" draggable="true" data-action="pick" data-item-id="${esc(it.id)}"
      aria-pressed="${it === item}" data-tooltip-text="${esc(details)}" aria-label="${esc(details)}"
      ${i < 10 ? `data-shortcut="${(i+1)%10}"` : ""}>
      ${i<10 ? `<span class="khmh-number">${(i+1)%10}</span>` : ""}
      <img src="${esc(it.img)}" alt="" loading="lazy" draggable="false">
      <span class="khmh-action-label">${esc(it.name)}</span><span class="khmh-qty">×${qty}</span>
    </button>`;
  }).join("")}</div>` : `<p class="khmh-empty">${esc(tr("emptyBag"))}</p>`);
}

export function legendaryControls(resources, failedSave) {
  if (!resources.length) return "";
  const adjust = game.i18n.localize("KHMH.HUD.AdjustResource");
  const counters = resources.map(({key, value, max}) => {
    const actions = key === "legact";
    const label = game.i18n.localize(actions ? "KHMH.HUD.LegendaryActions" : "KHMH.HUD.LegendaryResistances");
    const hint = esc(`${label} · ${value}/${max}. ${adjust}`);
    return `<button type="button" data-action="adjustResource" data-resource="${key}"
      data-tooltip-text="${hint}" aria-label="${hint}"><span>${actions ? "LA" : "LR"}</span>${value}/${max}</button>`;
  }).join("");
  const resist = failedSave && resources.some(r => r.key === "legres" && r.value > 0)
    ? `<button type="button" data-action="resistSave" data-message-id="${esc(failedSave.id)}"
        data-tooltip="KHMH.HUD.ResistSave" aria-label="${esc(game.i18n.localize("KHMH.HUD.ResistSave"))}">${fa("dragon")}</button>`
    : "";
  return `<div class="khmh-counters">${counters}${resist}</div>`;
}

export function actionPanel({actor, data, menu, renderAction, timing}) {
  const list = entries => `<div class="khmh-grid khmh-list">${entries.map(a=>renderAction(a)).join("")}</div>`;
  if (menu === "more") return heading(tr("more"),back()) + list(data.more);
  const slots = Object.entries(actor.system.spells ?? {}).filter(([,v])=>v?.max>0).map(([id,v])=>{
    const label = id === "pact" ? tr("pact") : `${Number(v.level ?? id.replace("spell",""))}°`;
    return `${label} ${Number(v.value)}/${Number(v.max)}`;
  });
  const summary = slots.length ? `${tr("slots")} · ${slots.join(" · ")}` : "";
  if (menu === "spells") {
    const counts = summary ? `<span class="khmh-slots">${esc(summary)}</span>` : "";
    return heading(tr("book"),counts+back()) + data.spells.map(({level,spells}) => {
      const label = game.i18n.localize(CONFIG.DND5E.spellLevels?.[level] ?? `DND5E.SpellLevel${level}`);
      return `<div class="khmh-level">${esc(label)}</div>` + list(spells);
    }).join("");
  }
  const follow = data.granted.length ? `<div class="khmh-list khmh-granted" role="group" aria-label="${esc(tr("granted"))}">${data.granted.map(a=>renderAction(a)).join("")}</div>` : "";
  const top = follow ? `<div class="khmh-meta">${follow}</div>` : "";
  const hint = [tr("book"),summary].filter(Boolean).join(" · ");
  const book = data.spells.length ? command("book","book-open",tr("book"),9,false,hint) : "";
  const quick = data.quick.map((a,i)=>renderAction(a,i)).join("");
  const row = quick || book ? `<div class="khmh-grid khmh-quick">${quick}${book}</div>` : "";
  if (!row && data.more.length) {
    return top + `<button type="button" class="khmh-chip" data-action="more">${fa("ellipsis")}${esc(tr("more"))}</button>`;
  }
  if(timing&&!top&&!row)return `<button type="button" class="khmh-chip" data-action="timing" data-timing="${timing}">${esc(tr(timing))} · ${esc(tr("allTiming"))}</button>`;
  return top+row || `<p class="khmh-empty">${esc(tr("emptyActions"))}</p>`;
}
