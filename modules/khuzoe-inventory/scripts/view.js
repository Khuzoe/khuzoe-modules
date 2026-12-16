import {ID,bar,filters,pages,getPins,tr} from "./model.js";
import {renderImage} from "./images.js";
import {editable,writable} from "./creation.js";

const icons={all:"grip",weapon:"swords",armor:"shield-halved",gear:"gem",consumable:"flask",tool:"screwdriver-wrench",loot:"sack-dollar"};
const colors={veryRare:"#9972cc",rare:"#5d97d3",uncommon:"#72b79d",legendary:"#d3a868",artifact:"#cf7865"};
const tone=r=>!r.unknown && colors[r.item.system.rarity] || "#9a8980";
const ring=`      <svg class="ki-ring" aria-hidden="true" viewBox="0 0 124 124" fill="none" stroke="currentColor">
        <circle cx="62" cy="62" r="52" stroke-width=".7"/><circle cx="62" cy="62" r="57" stroke-width=".6" stroke-dasharray="1 4.1"/>
        <path d="M22 22A57 57 0 0 1 50 6M74 6A57 57 0 0 1 102 22M22 102A57 57 0 0 0 50 118M74 118A57 57 0 0 0 102 102"/>
        <path fill="currentColor" d="M62 0l3 6-3 6-3-6zM0 62l6-3 6 3-6 3zM124 62l-6-3-6 3 6 3zM62 112l3 6-3 6-3-6z"/>
      </svg>`;
const icon=name=>`<i class="fa-solid fa-${name}" aria-hidden="true"></i>`;
const esc=text=>foundry.utils.escapeHTML(String(text??"")).replaceAll('"',"&quot;").replaceAll("'","&#39;");
const fmt=n=>Number(n).toLocaleString(game.i18n.lang,{maximumFractionDigits:2});
const tip=s=>`aria-label="${esc(s)}" data-tooltip-text="${esc(s)}"`;
const coins=()=>Object.fromEntries(["pp","gp","ep","sp","cp"].map((k,i)=>[k,tr("Coins").split("|")[i]]));
const tabLabel=k=>k.startsWith("lv")?(k==="lv0"?tr("Cantrip"):k.slice(2)+"°"):tr(k);
const pageIcons={items:"bag-shopping",spell:"book-sparkles",feat:"award"};
Object.assign(icons,{active:"bolt",passive:"feather",depleted:"box-open"});
function toolbar(page,query){
  return `<div class="ki-toolbar"><nav>${pages.map(k=>`<button type="button" data-page="${k}" aria-pressed="${page===k}">${icon(pageIcons[k])}${esc(tr(k==="items"?"Title":k+"s"))}</button>`).join("")}</nav>
    <label>${icon("magnifying-glass")}<input type="search" class="ki-query" autocomplete="off" value="${esc(query)}" placeholder="${esc(tr("Filter"))}" aria-label="${esc(tr("Filter"))}"></label></div>`;
}
const pic=id=>`<span class="ki-pic"><img alt="" draggable="false" loading="lazy" data-img="${esc(id)}"></span>`;
const place=r=>r.location||tr("Source");
export {esc,icon,ring,tip};

function header(actor,page){
  const c=actor.system.currency??{},labels=coins();
  const wallet=Object.keys(labels).filter(key=>Number(c[key])).map(k=>`${fmt(c[k])} ${esc(labels[k])}`).join(" · ");
  const enc=actor.system.attributes?.encumbrance;
  const weight=enc?.max>0 && Number.isFinite(enc.value) ? `<div class="ki-mass">
    <div>${icon("weight-hanging")} ${fmt(enc.value)} / ${Number.isFinite(enc.max)?fmt(enc.max):"∞"} ${esc(enc.units||"")}</div>
    <div class="ki-load"><div style="width:${Math.min(100,Math.max(0,100*enc.value/enc.max))}%"></div></div></div>`:"";
  return `<header class="ki-head">
    <button class="ki-header-icon" type="button" data-do="clear" data-main ${tip(tr("Clear"))}><img class="ki-pack" draggable="false" alt="" src="${esc(foundry.utils.getRoute(`modules/${ID}/assets/bag.svg`))}"></button>
    <div class="ki-person"><h2>${esc(actor.name)}</h2></div>
    <div class="ki-funds">${icon("coins")}${wallet||"0 "+esc(labels.gp)}</div>${weight}
    ${page==="items"&&writable(actor)?`<button type="button" class="ki-create" data-do="create" aria-label="${esc(tr("Create"))}">${icon("plus")}<span>${esc(tr("CreateShort"))}</span></button>`:""}</header>`;
}

function box(r,lines){
  const label=`${r.name}${r.qty>1?" ×"+r.qty:""} · ${place(r)}${r.equipped?" · "+tr("Equipped"):""}`;
  const subtitle=r.duplicate?`<span class="ki-place">${esc(place(r))}</span>`:"";
  return `<button type="button" class="ki-box" style="--aura:${tone(r)}"
    ${tip(label)} data-item="${esc(r.id)}" draggable="${r.qty>0&&!["feat","spell"].includes(r.kind)}" aria-pressed="false">
    <span class="ki-frame">${pic(r.id)}
    ${r.qty!==1||r.kind==="spell"?`<span class="ki-n">${r.kind==="spell"?r.level+"°":"×"+fmt(r.qty)}</span>`:""}
    ${r.equipped?`<span class="ki-worn">${icon("check")}</span>`:""}</span>
    ${lines?`<span class="ki-line">${esc(r.name)}<small>${esc(place(r))}</small></span>${icon("check")}`:
      `<span class="ki-caption">${esc(r.name)}${subtitle}</span>`}</button>`;
}

function controls(row,status,actor,busy) {
  const item=row.item, pinned=bar() && getPins(actor).includes(item.id);
  const buttons=[];
  const btn=(id,label,symbol,cls="",attrs="")=>buttons.push(`<button type="button" data-do="${id}"
    class="ki-op ${cls}" ${busy?"disabled":""} ${attrs}>${icon(symbol)}${esc(label)}</button>`);
  if (row.qty>0&&typeof item.system.equipped==="boolean" && row.kind!=="consumable"){
    btn("equip",tr(row.equipped?"Unequip":"Equip"),"shield-halved","ki-main");
  }
  if(status.active){
    const text=tr(status.plain?"Consume":"Use");
    btn("use",text,"hand",buttons.length?"":"ki-main",status.blocked?`disabled ${tip(tr("Unavailable"))}`:"");
  }
  if(bar() && item.type!=="spell" && !row.unknown && (pinned||status.active)){
    btn("pin",tr(pinned?"Pinned":"Pin"),pinned?"check":"plus","ki-priority",
      `aria-pressed="${pinned}" ${tip(tr(pinned?"UnpinHint":"PinHint"))}`);
  }
  btn("sheet","","book-open","ki-square",tip(tr("Sheet")));
  if(!["feat","spell"].includes(row.kind)&&writable(actor)&&item.canUserModify?.(game.user,"delete")!==false)
    btn("delete","","trash-can","ki-square ki-danger",tip(tr("Delete")));
  return `<div class="ki-ops">${buttons.join("")}</div>`;
}

function details(r,status,actor,busy,counts){
  if(!r)return `<span class="ki-empty">${esc(tr("Select"))}</span>`;
  const s=r.item.system;
  const rarity=!r.unknown && CONFIG.DND5E.itemRarity?.[s.rarity];
  const tags=[tr(r.kind),rarity?game.i18n.localize(rarity):""].filter(Boolean).join(" · ");
  const change=editable(actor,r.item);
  const facts=counts.map(({key,value,max,label},i)=>{
    const title=key==="quantity"?tr("Quantity"):label||tr("Charges");
    const step=n=>change?`<button type="button" data-do="adjust" data-counter="${i}" data-step="${n}"
      ${tip((n<0?tr("Decrease"):tr("Increase"))+" · "+title)} ${busy||value+n<0||value+n>max?"disabled":""}>${icon(n<0?"minus":"plus")}</button>`:"";
    return `<div><small>${esc(title)}</small><span class="ki-step">${step(-1)}<b>${fmt(value)}${key==="quantity"?"":" / "+fmt(max)}</b>${step(1)}</span></div>`;
  });
  const ability=["spell","feat"].includes(r.kind);
  if(!ability&&!r.unknown)facts.push(`<div><small>${esc(tr("Weight"))}</small>${fmt(Number(s.weight?.value||0)*r.qty)} ${esc(s.weight?.units||"")}</div>`);
  const context=r.kind==="spell"?[tabLabel("lv"+r.level),s.canPrepare&&r.level?tr(s.prepared?"Prepared":"Unprepared"):""].filter(Boolean).join(" · ")
    :r.kind==="feat"?tr(r.active?"active":"passive"):place(r);
  const price=!r.unknown && s.price?.value>0 ? ` · ${fmt(s.price.value*r.qty)} ${coins()[s.price.denomination]||s.price.denomination||""}`:"";
  const paint=change?`<button class="ki-change" type="button" data-do="changeArt" ${busy?"disabled":""}>${icon("palette")}${esc(tr("ChangeIcon"))}</button>`:"";
  return `<div class="ki-visual">
      <button class="ki-hero" draggable="${!ability&&r.qty>0}" type="button" data-do="sheet" ${tip(tr("Sheet"))}>${ring}${pic(r.id)}</button>
      ${paint}
    </div>
    <div class="ki-name"><h3><button type="button" class="ki-title-action" data-do="sheet">${esc(r.name)}</button></h3>
    <span class="ki-eyebrow">${esc(tags)}</span></div>
    <div class="ki-description">${icon(r.equipped?"check":pageIcons[r.kind]||"bag-shopping")}${esc([context,r.equipped?tr("Equipped"):""].filter(Boolean).join(" · ")+price)}</div>
    ${facts.length?`<div class="ki-facts">${facts.join("")}</div>`:""}
    ${controls(r,status,actor,busy)}`;
}

// Selection, pin and unrelated document updates must not reload the grid's images.
const layouts=new WeakMap();
export function paint(host,{actor,model,pool,current,status,cat,bag,mode,names,busy,undo,scroll,query="",counts=[]}){
  const tabs=filters(model);
  const lines=pool.length<=6 && names;
  const empty=query?"NoResults":bag&&!model.bags.find(b=>b.id===bag)?.count?"Empty":"NoItems";
  const head=header(actor,model.page)+toolbar(model.page,query);
  const activeBag=model.bags.find(b=>b.id===bag);
  const canEditBag=!!activeBag&&editable(actor,activeBag.item);
  const key=JSON.stringify([head,cat,bag,canEditBag,tabs,mode,names,
    pool.map(r=>[r.id,r.name,r.img,r.qty,r.level,r.equipped,r.duplicate,r.location,tone(r)]),
    model.bags.map(r=>[r.id,r.label,r.img,r.count])]);
  const focus=host.contains(document.activeElement)?document.activeElement?.dataset:null;
  if(layouts.get(host)!==key){
    drawLayout(host,{head,cat,bag,canEditBag,tabs,mode,names,lines,empty,model,pool,scroll});
    layouts.set(host,key);
  }
  const stock=host.querySelector(".ki-stock");
  if(!scroll)stock.scrollTop=0;
  const previous=stock.querySelector('[aria-pressed="true"]');
  if(previous?.dataset.item!==current?.id){
    previous?.setAttribute("aria-pressed","false");
    if(current)stock.querySelector(`[data-item="${CSS.escape(current.id)}"]`)?.setAttribute("aria-pressed","true");
  }
  const info=host.querySelector(".ki-info");
  const tint=current?tone(current):"#968775";
  info.style.setProperty("--aura",tint);
  info.innerHTML=details(current,status,actor,busy,counts)+
    (undo?`<div class="ki-notice">${esc(tr("Used"))}<button type="button" class="ki-undo" data-do="undo">${esc(tr("Undo"))}</button></div>`:"");
  const hero=info.querySelector("img[data-img]");
  if(hero)renderImage(hero,current.img,mode==="adapted");
  if(focus && !host.contains(document.activeElement)){
    const key=Object.keys(focus).find(k=>["item","cat","bag","style","do"].includes(k));
    if(key)Array.from(host.querySelectorAll("button")).find(b=>b.dataset[key]===focus[key])?.focus({preventScroll:true});
  }
}

function drawLayout(host,{head,cat,bag,canEditBag,tabs,mode,names,lines,empty,model,pool,scroll}){
  let f=document.createElement("div");
  f.className="ki-window";f.dataset.mode=mode;f.dataset.names=String(names);
  f.innerHTML=head+`<div class="ki-middle">
    <nav class="ki-tabs" style="--ki-tabs:${tabs.length}">
      ${tabs.map(k=>`<button type="button" data-cat="${k}" aria-pressed="${k===cat}">${model.page==="spell"?"":icon(icons[k])}${esc(tabLabel(k))}</button>`).join("")}
    </nav>
    <div class="ki-stock${lines?" filtered":""}" role="group" aria-label="${esc(tabLabel(cat))}">
      ${pool.map(r=>box(r,lines)).join("")||`<span class="ki-empty">${esc(tr(empty))}</span>`}
    </div>
    <div class="ki-info" aria-live="polite"></div>
    </div><footer class="ki-bottom">
      <div class="ki-bags" role="group" aria-label="${esc(tr("bag"))}">${model.bags.length?`<button type="button" data-main data-do="clear" ${tip(tr("Source"))}>${icon("house")}${esc(tr("Main"))}</button>`:""}${model.bags.map(r=>`<button type="button" draggable="true" data-bag="${esc(r.id)}"
        aria-pressed="${r.id===bag}" ${tip(`${r.label} · ${r.count}`)}><img alt="" draggable="false" data-img="${esc(r.id)}">${esc(r.label)}</button>${canEditBag&&r.id===bag
          ?`<button type="button" data-do="bagArt" aria-label="${esc(tr("ChangeIcon")+" · "+r.label)}">${icon("palette")}${esc(tr("ChangeIcon"))}</button>
            <button type="button" class="ki-danger" data-do="deleteBag" ${tip(`${tr("Delete")} · ${r.label}`)}>${icon("trash-can")}</button>`:""}`).join("")}</div>
      <button type="button" class="ki-names" data-do="names" aria-pressed="${names}">${esc(tr("Names"))}</button>
      <div class="ki-style" role="group" aria-label="${esc(tr("Mode"))}">${["adapted","original"].map(key=>`<button type="button"
        data-style="${key}" aria-pressed="${mode===key}">${esc(tr(key))}</button>`).join("")}</div>
    </footer>`;
  const previous=host.querySelector(".ki-stock")?.scrollTop||0;
  const bagsY=host.querySelector(".ki-bags")?.scrollTop||0;
  f.dataset.page=model.page;
  // Keep the search field mounted while typing, including IME composition.
  const old=host.firstElementChild;
  if(old?.dataset.page===model.page){
    for(const key of [".ki-head",".ki-middle",".ki-bottom"])old.querySelector(key).replaceWith(f.querySelector(key));
    const input=old.querySelector(".ki-query"),query=f.querySelector(".ki-query").value;
    if(input.value!==query)input.value=query;
    Object.assign(old.dataset,f.dataset);
    f=old;
  }else host.replaceChildren(f);
  if(scroll)f.querySelector(".ki-stock").scrollTop=previous;
  f.querySelector(".ki-bags").scrollTop=bagsY;
  const images=new Map([...pool,...model.bags].map(row=>[row.id,row.img]));
  for(const img of f.querySelectorAll("img[data-img]"))renderImage(img,images.get(img.dataset.img),mode==="adapted"&&!!img.closest(".ki-pic"));
}
