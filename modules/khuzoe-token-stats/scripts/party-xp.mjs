import {ID,partyRoster,tr} from "./stats.mjs";
import {partySource} from "./party.mjs";
import {postXPMessage} from "./xp-chat.mjs";

// Use the saved roster, not the current HP display. A druid can be showing
// a temporary creature's health while XP belongs to the original character.
export function xpMembers() {
  const members=new Map();
  if (!game.user.isGM) return members;
  for (const id of partyRoster()) {
    const {actor,token}=partySource(id);
    if (actor?.type!=="character" || members.has(actor.uuid) || !actor.canUserModify(game.user,"update")) continue;
    const details=actor.system.details, xp=details?.xp?.value;
    if (!Number.isSafeInteger(xp) || xp<0) continue;
    members.set(actor.uuid,{actor,xp,name:token?.name ?? actor.name,level:details.level,
      minimum:details.xp.min,threshold:details.xp.max});
  }
  return members;
}

// Keep every point in a split. The preview and write use the same roster order.
export function xpPlan(selected,amount,each) {
  const count=selected.length;
  if (!count || !Number.isSafeInteger(amount) || amount<=0) return null;
  const total=each ? amount*count : amount;
  if (!Number.isSafeInteger(total)) return null;
  const share=Math.floor(total/count), remainder=total%count;
  const awards=new Map();
  for (const [i,member] of selected.entries()) {
    const delta=share+(i<remainder ? 1 : 0), next=member.xp+delta;
    if (!Number.isSafeInteger(next)) return null;
    awards.set(member.actor.uuid,{member,delta,next});
  }
  return {awards,total,remainder};
}

export async function grantXP(plan) {
  if (!game.user.isGM || !plan) return null;
  const current=xpMembers(), world=[], tokens=[];
  for (const [uuid,{member,delta,next}] of plan.awards) {
    const live=current.get(uuid);
    if (live?.actor!==member.actor || live.xp!==member.xp) return null;
    if (!delta) continue;
    if (live.actor.isToken) tokens.push({actor:live.actor,next});
    else world.push({_id:live.actor.id,"system.details.xp.value":next});
  }

  // One world operation. An independent token's ActorDelta must instead be
  // updated via its synthetic actor, never the world actor with the same id.
  const writes=tokens.map(async ({actor,next})=>actor.update({"system.details.xp.value":next}));
  if (world.length) writes.push(CONFIG.Actor.documentClass.updateDocuments(world));
  const results=await Promise.allSettled(writes);
  const updated=new Set();
  for (const result of results) {
    if (result.status==="rejected") {
      console.error(ID,result.reason);
      continue;
    }
    const documents=Array.isArray(result.value) ? result.value : [result.value];
    for (const actor of documents) {
      if (actor && actor.system.details.xp.value===plan.awards.get(actor.uuid)?.next) updated.add(actor.uuid);
    }
  }
  const result={updated:updated.size,expected:world.length+tokens.length};
  if (updated.size) {
    // Keep party order even when token updates resolve before the world batch.
    // A chat failure must never suggest that the GM should repeat the award.
    try {
      const confirmed=[];
      for (const [uuid,{delta,next}] of plan.awards) {
        if (delta && updated.has(uuid)) confirmed.push({member:current.get(uuid),delta,next});
      }
      await postXPMessage(confirmed);
    } catch (error) {
      console.warn(ID,error);
      result.chatFailed=true;
    }
  }
  return result;
}

const dialogId=ID+"-xp";
export async function openPartyXP() {
  if (!game.user.isGM) return;
  const template=await foundry.applications.handlebars.getTemplate(`modules/${ID}/templates/party-xp.hbs`);
  if (!game.user.isGM || document.getElementById(dialogId)) return;
  const members=xpMembers();
  if (!members.size) return ui.notifications.warn(tr("xpEmpty"));
  const format=new Intl.NumberFormat(game.i18n.lang,{useGrouping:"always"}).format;
  const dialog=document.createElement("dialog");
  dialog.id=dialogId;
  dialog.setAttribute("aria-label",tr("awardXP"));
  const placeholder="icons/svg/mystery-man.svg";
  dialog.addEventListener("error",({target})=>{
    if (target.tagName==="IMG" && target.getAttribute("src")!==placeholder) target.src=placeholder;
  },true);
  const selectedXP=(globalThis.canvas?.tokens?.controlled ?? []).reduce((sum,{actor})=>{
    const value=actor?.type==="npc" && actor.system.details.xp?.value;
    return sum+(Number.isSafeInteger(value) && value>0 ? value : 0);
  },0);
  dialog.innerHTML=template({
    members:Array.from(members,([uuid,{actor,name,xp}])=>({uuid,name,img:actor.img || placeholder,current:format(xp)})),
    selectedXP:selectedXP ? tr("xpFromSelection",{amount:format(selectedXP)}) : null,
    hiddenXP:game.settings.get("dnd5e","levelingMode")==="noxp"
  });
  const find=selector=>dialog.querySelector(selector);
  const form=find("form"), amount=find("[name=amount]"), all=find("[data-all]");
  const submit=find("[type=submit]"), total=find("[data-total]"), remainder=find("[data-remainder]");
  const rows=Array.from(dialog.querySelectorAll("[data-member]"),row=>({
    member:members.get(row.dataset.member),check:row.querySelector("input"),
    delta:row.querySelector("strong"), next:row.querySelector("[data-next]")
  }));
  let saving=false;

  function preview() {
    const chosen=rows.filter(row=>row.check.checked).map(row=>row.member);
    all.checked=chosen.length===rows.length;
    all.indeterminate=chosen.length>0 && !all.checked;
    const plan=xpPlan(chosen,amount.valueAsNumber,form.elements.distribution.value==="each");
    for (const row of rows) {
      const award=plan?.awards.get(row.member.actor.uuid);
      row.delta.textContent=award ? "+"+format(award.delta) : "";
      row.next.textContent=award ? " → "+format(award.next) : "";
    }
    total.textContent=tr("xpTotal",{count:chosen.length,amount:format(plan?.total ?? 0)});
    remainder.hidden=!plan?.remainder;
    submit.disabled=!plan || saving;
    return plan;
  }

  form.addEventListener("input",event=>{
    if (event.target===all) for (const row of rows) row.check.checked=all.checked;
    preview();
  });
  find("[data-selected]")?.addEventListener("click",()=>{
    amount.value=selectedXP;
    form.elements.distribution.value="split";
    preview();
  });
  form.addEventListener("submit",async event=>{
    event.preventDefault();
    if (saving) return;
    const plan=preview();
    if (!plan) return;
    saving=true;
    form.inert=true;
    try {
      const result=await grantXP(plan);
      if (!result) ui.notifications.warn(tr("xpChanged"));
      else if (result.updated!==result.expected) ui.notifications.error(tr("xpIncomplete",result));
      else ui.notifications.info(tr("xpDone",{amount:format(plan.total),count:result.updated}));
      if (result?.chatFailed) ui.notifications.warn(tr("xpChatFailed"));
    } catch (error) {
      console.error(ID,error);
      ui.notifications.error(tr("xpFailed"));
    } finally {
      // Never offer a blind retry after a stale or partially applied award.
      dialog.close();
    }
  });
  find("[data-cancel]").addEventListener("click",()=>dialog.close());
  dialog.addEventListener("keydown",event=>event.stopPropagation());
  dialog.addEventListener("cancel",event=>{if (saving) event.preventDefault();});
  dialog.addEventListener("close",()=>dialog.remove(),{once:true});
  preview();
  document.body.append(dialog);
  dialog.showModal();
}
