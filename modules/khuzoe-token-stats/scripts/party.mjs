import {ID, cachePartyMembers, hitPoints, onMap, partyMemberUuid, partyRoster as roster, tr} from "./stats.mjs";
import {passiveScores} from "./party-tools.mjs";

const eligible=actor=>actor?.type==="character" || actor?.type==="npc";
const sameHP=(a,b)=>a.current===b.current && a.max===b.max && a.temp===b.temp;
function now() {
  const serverTime=game.time?.serverTime;
  return Number.isFinite(serverTime) ? serverTime : Date.now();
}

function source(uuid) {
  const [kind,id,embedded,tokenId]=uuid.split(".");
  if (kind==="Actor" && !embedded) return {actor:game.actors.get(id)};
  const token=kind==="Scene" && embedded==="Token" && game.scenes.get(id)?.tokens.get(tokenId);
  return {actor:token?.actor,token};
}
export {source as partySource};

function publicVitals(uuid,{actor,token}) {
  const hp=eligible(actor) && hitPoints(actor);
  if (!hp) return null;
  const art=token?.texture?.src;
  const img=art && !/\.(webm|mp4)(?:[?#]|$)/i.test(art) ? art : actor.img;
  return {uuid,name:token?.name ?? actor.name,img,...hp};
}

let savedVitals;
function memberVitals(uuid, ref) {
  // The GM snapshot belongs to the base actor. A visible party form has
  // its own HP pool, including for players without access to its sheet.
  if (isForm(uuid,ref.token)) return publicVitals(uuid,ref);
  if (ref.actor?.testUserPermission(game.user,"OBSERVER")) {
    const live=publicVitals(uuid,ref);
    if (live) return live;
  }
  savedVitals ??= new Map(game.settings.get(ID,"partyVitals").map(row=>[row.uuid,row]));
  const share=savedVitals.get(uuid);
  return share ? sharedVitals(share) : publicVitals(uuid,ref);
}

export function isGroundItem(token) {
  const merchant=token.document.flags?.["khuzoe-merchant"];
  return merchant?.groundLoot || merchant?.container || token.actor?.flags?.["khuzoe-merchant"]?.groundLootProxy===true;
}

export function mapVitals(token) {
  if (!onMap(token) || isGroundItem(token)) return null;
  const doc=token.document;
  if (game.user.isGM) return hitPoints(token.actor);
  const uuid=partyMemberUuid(token);
  return uuid ? memberVitals(uuid,{actor:token.actor,token:doc}) : null;
}

function isForm(uuid,doc) {
  return doc?.actorLink && !!doc.actorId && uuid?.startsWith("Actor.") && uuid!=="Actor."+doc.actorId;
}

// Keep only visible forms on this canvas. The world roster, permission
// checks and shared snapshots remain tied to the original character.
const forms=new Map();
export function trackPartyForm(token) {
  const doc=token.document;
  const uuid=doc.actorLink && partyMemberUuid(token);
  if (!uuid || !isForm(uuid,doc) || !onMap(token) || isGroundItem(token)) return forms.delete(token);
  if (forms.get(token)===uuid) return false;
  forms.set(token,uuid);
  return true;
}
export const forgetPartyForm=token=>forms.delete(token);
export const clearPartyForms=()=>forms.clear();

export function partyMembers() {
  return roster().flatMap(uuid=>{
    let ref;
    for (const [token,member] of forms) {
      if (member===uuid && onMap(token) && partyMemberUuid(token)===uuid) {
        ref={actor:token.actor,token:token.document};
        break;
      }
    }
    ref ??= source(uuid);
    const row=memberVitals(uuid,ref);
    if (!row) return [];
    return [{...row,...passiveScores(ref.actor),actor:ref.actor,editable:!!ref.actor?.canUserModify(game.user,"update")}];
  });
}

// With no connected GM, an owner can still share updated HP through their own User
// document. Foundry enforces who can write it. The GM's roster controls which owners
// can publish for each member. These numbers are only used for display.
function sharedVitals(row) {
  let latest=row;
  for (const id of row.owners ?? []) {
    const updates=game.users.get(id)?.getFlag(ID,"partyUpdates");
    const update=Array.isArray(updates) && updates.find(u=>u?.uuid===row.uuid);
    if (Number.isFinite(update?.at) && update.at>latest.at
      && [update.current,update.max,update.temp].every(n=>Number.isFinite(n) && n>=0)) latest=update;
  }
  return latest===row ? row : {...row,current:latest.current,max:latest.max,temp:latest.temp,at:latest.at};
}

async function publishGM(ids,saved) {
  const rows=[];
  for (const uuid of ids) {
    const ref=source(uuid), values=publicVitals(uuid,ref);
    if (!values) continue;
    const owners=game.users.filter(u=>!u.isGM && ref.actor.canUserModify(u,"update")).map(u=>u.id).sort();
    const old=saved.get(uuid), shared=old && sharedVitals(old);
    const changed=!old || old.name!==values.name || old.img!==values.img || !sameHP(old,values)
      || owners.join()!==(old.owners ?? []).join() || !sameHP(shared,values);
    const at=changed ? Math.max(now(),(shared?.at ?? 0)+1) : old.at;
    rows.push({...values,owners,at});
  }
  if (JSON.stringify(rows)!==JSON.stringify([...saved.values()])) await game.settings.set(ID,"partyVitals",rows);
}

async function publishOwner(ids,saved) {
  const user=game.user, stored=user.getFlag(ID,"partyUpdates"), previous=Array.isArray(stored) ? stored : [];
  const next=new Map(previous.filter(u=>ids.includes(u.uuid) && saved.get(u.uuid)?.owners?.includes(user.id)).map(u=>[u.uuid,u]));
  for (const uuid of ids) {
    const base=saved.get(uuid);
    if (!base?.owners?.includes(user.id)) continue;
    const {actor}=source(uuid), hp=hitPoints(actor);
    if (!hp || !actor.canUserModify(user,"update")) continue;
    const shared=sharedVitals(base);
    if (!sameHP(hp,shared)) next.set(uuid,{uuid,...hp,at:Math.max(now(),shared.at+1)});
  }
  const updates=[...next.values()];
  if (JSON.stringify(updates)!==JSON.stringify(previous)) await user.setFlag(ID,"partyUpdates",updates);
}

// Coalesce document hooks and serialize publication so the newest values are sent last.
let timer=0, writing=false, pending=false;
export function queuePartySnapshot() {
  if (!game.ready || !game.user || (game.users.activeGM && !game.user.isActiveGM)) return;
  pending=true;
  if (!writing && !timer) timer=setTimeout(publish,60);
}
async function publish() {
  timer=0;pending=false;
  writing=true;
  try {
    const ids=roster(), saved=new Map(game.settings.get(ID,"partyVitals").map(row=>[row.uuid,row]));
    if (game.user.isActiveGM) await publishGM(ids,saved);
    else if (!game.users.activeGM && !game.user.isGM) await publishOwner(ids,saved);
  } catch (error) { console.warn("Khuzoe Token Stats | Party",error); }
  finally { writing=false;if (pending) queuePartySnapshot(); }
}

export function registerParty(refresh, refreshRoster) {
  game.settings.register(ID,"partyRoster",{
    scope:"world",config:false,type:Array,default:[],onChange:members=>{
      cachePartyMembers(members);refreshRoster();queuePartySnapshot();
    }
  });
  game.settings.register(ID,"partyVitals",{scope:"world",config:false,type:Array,default:[],onChange:()=>{
    savedVitals=undefined;refresh();
  }});
  game.settings.registerMenu(ID,"configureParty",{
    name:"KTS.party",label:"KTS.configureParty",hint:"KTS.partyHint",icon:"fa-solid fa-users",
    type:PartyConfig,restricted:true
  });
}

export class PartyConfig extends foundry.applications.api.ApplicationV2 {
  static DEFAULT_OPTIONS={
    id:"khuzoe-token-stats-party-config",tag:"form",position:{width:430},
    window:{title:"KTS.configureParty",icon:"fa-solid fa-users"},
    form:{handler:async function(){await this.save();},closeOnSubmit:false}
  };

  constructor(options={}) {
    super(options);
    this.original=new Set(roster());
    this.chosen=[...this.original];
  }

  async save() {
    if (!game.user.isGM || this.saving) return;
    this.saving=true;
    try {
      const current=roster(), selected=new Set(this.chosen);
      const added=this.chosen.filter(id=>!this.original.has(id));
      const merged=current.filter(id=>!this.original.has(id) || selected.has(id));
      merged.push(...added.filter(id=>!merged.includes(id)));
      // Membership-only edits preserve the current world order. An explicit reorder
      // rearranges our members' slots, leaving other GMs' additions in place.
      const baseline=[...this.original].filter(id=>selected.has(id)).concat(added);
      if (this.chosen.some((id,i)=>id!==baseline[i])) {
        const ordered=this.chosen.filter(id=>merged.includes(id));
        let next=0;
        for (let i=0;i<merged.length;i++) if (selected.has(merged[i])) merged[i]=ordered[next++];
      }
      if (merged.length!==current.length || merged.some((id,i)=>id!==current[i])) {
        await game.settings.set(ID,"partyRoster",merged);
      }
      await this.close();
    } catch (error) {ui.notifications.error(error.message);}
    finally {this.saving=false;}
  }

  async _renderHTML() {
    if (!game.user.isGM) throw new Error(tr("gmOnly"));
    const el=(tag,text)=>{const n=document.createElement(tag);if (text!==undefined)n.textContent=text;return n;};
    const root=el("div");root.className="kts-roster";
    const party=el("section");party.className="kts-roster-party";
    const heading=el("h3",tr("chosenMembers")), order=el("ol"), empty=el("p",tr("emptyParty"));
    order.setAttribute("aria-label",tr("chosenMembers"));
    party.append(heading,el("p",tr("orderHint")),order,empty);
    const catalog=el("section");catalog.className="kts-roster-catalog";
    const scope=el("select"), search=el("input");
    const selectOption=(value,text)=>{const n=el("option",text);n.value=value;return n;};
    scope.setAttribute("aria-label",tr("rosterSource"));
    scope.append(selectOption("actors",tr("worldActors")));
    const scenes=el("optgroup");scenes.label=tr("independentTokens");
    for (const scene of game.scenes.contents.toSorted((a,b)=>a.name.localeCompare(b.name))) {
      if (scene.tokens.size) scenes.append(selectOption(scene.id,scene.name));
    }
    if (scenes.childElementCount) scope.append(scenes);
    search.type="search";search.placeholder=tr("findMember");search.setAttribute("aria-label",tr("findMember"));
    const list=el("div");list.className="kts-roster-list";
    const count=el("small");count.setAttribute("aria-live","polite");
    const save=el("button",tr("saveParty"));save.type="submit";
    const footer=el("footer");footer.append(count,save);
    const renderParty=()=>{
      order.replaceChildren();
      empty.hidden=!!this.chosen.length;
      order.hidden=!this.chosen.length;
      count.textContent=tr("memberCount",{count:this.chosen.length});
      this.chosen.forEach((uuid,i)=>{
        const {actor,token}=source(uuid), name=token?.name ?? actor?.name ?? tr("missingMember");
        const detail=token?.parent.name ?? actor?.folder?.name;
        const row=el("li"), body=el("div");body.className="kts-roster-row";
        const member=el("div");member.className="kts-roster-name";member.tabIndex=-1;
        member.append(el("strong",name));
        if (detail) member.append(el("small",detail));
        body.append(member);
        for (const [action,symbol] of [["moveUp","↑"],["moveDown","↓"],["removeMember","×"]]) {
          const button=el("button",symbol);button.type="button";button.dataset.action=action;
          button.title=tr(action,{name});button.setAttribute("aria-label",button.title);
          button.disabled=(action==="moveUp" && i===0) || (action==="moveDown" && i===this.chosen.length-1);
          button.addEventListener("click",()=>{
            this.chosen.splice(i,1);
            let target=i;
            if (action==="removeMember") renderList();
            else {
              target=i+(action==="moveUp" ? -1 : 1);
              this.chosen.splice(target,0,uuid);
            }
            renderParty();
            const nextRow=order.children[Math.min(target,this.chosen.length-1)];
            const nextButton=nextRow?.querySelector(`[data-action="${action}"]:enabled`);
            (nextButton ?? nextRow?.querySelector(".kts-roster-name") ?? search).focus();
          });
          body.append(button);
        }
        row.append(body);order.append(row);
      });
    };
    const renderList=()=>{
      const filter=search.value.trim().toLocaleLowerCase();
      let options;
      if (scope.value==="actors") {
        options=game.actors.contents.filter(eligible).map(a=>({uuid:a.uuid,name:a.name,detail:a.folder?.name}));
      } else {
        const scene=game.scenes.get(scope.value);
        options=(scene?.tokens.contents ?? []).filter(t=>!t.actorLink && eligible(t.baseActor))
          .map(t=>({uuid:t.uuid,name:t.name,detail:t.baseActor.name}));
      }
      list.replaceChildren();
      for (const row of options.filter(r=>r.name.toLocaleLowerCase().includes(filter)).sort((a,b)=>a.name.localeCompare(b.name))) {
        const label=el("label"), check=el("input");check.type="checkbox";check.checked=this.chosen.includes(row.uuid);
        check.addEventListener("change",()=>{
          if (check.checked) this.chosen.push(row.uuid);
          else this.chosen=this.chosen.filter(id=>id!==row.uuid);
          renderParty();
        });
        label.append(check,el("span",row.name));if (row.detail) label.append(el("small",row.detail));
        list.append(label);
      }
      if (!list.childElementCount) list.append(el("p",tr("noMatches")));
    };
    scope.addEventListener("change",renderList);search.addEventListener("input",renderList);
    catalog.append(el("h3",tr("chooseMembers")),scope,search,list);
    root.append(party,catalog,footer);renderParty();renderList();return root;
  }

  _replaceHTML(result,content) {content.replaceChildren(result);}
}
