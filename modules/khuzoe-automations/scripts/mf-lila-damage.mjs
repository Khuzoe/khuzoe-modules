import {values,scope,doc,primary,owner} from "./runtime/provider.mjs";
import {combat} from "./runtime/combat-provider.mjs";
import {offer} from "./mf-offer.mjs";
import {readyToAid,shareOptions,feyLink,forceParts,feat,scene,turn,canSee,inRange,living,own,currentSource,uniqueTokens} from "./mf-lila-rules.mjs";
import {plans} from "./blocks/party.mjs";
import {decide} from "./blocks/form-events.mjs";
import {extraDice,reservation} from "./mf-lila-ports.mjs";
import {tokenDistanceFeet} from "./geometry.mjs";
import {adjustAppliedDamage,appliedDamageAmount} from "./damage-adjustment.mjs";
import {withDocumentLock} from "./operation-locks.mjs";
import {reactionReady} from "./runtime/variants.mjs";
import {khuzoeLog} from "./diagnostics.mjs";
import {healActor} from "./healing.mjs";
import {snapshot} from "./runtime/concurrent-hits.mjs";
import {grantTemporaryHP} from "./temporary-hp.mjs";

const transfers=new WeakMap(),seen=new WeakSet();
const warn=msg=>khuzoeLog.warn("Khuzoe · "+msg);
const reactionFree=a=>reactionReady(a)&&!combat()?.hasUsedReaction?.(a);
export async function pure(a,n,w){
  if(!a||!Number.isSafeInteger(n)||n<=0)return false;
  const {commit}=await import("./runtime/combat-bridge.mjs");
  const old=snapshot(a.system.attributes.hp);
  const next=plans.runSync("party.pure",{amount:n,hp:old.value,temporary:old.temp});
  const patch={"system.attributes.hp.value":next.hp,"system.attributes.hp.temp":next.temporary,"system.attributes.hp.tempmax":old.tempmax};
  const result=await commit(a,patch,old,w?.itemCardId,false,n);
  return !!result&&result!=="gmBlocked";
}
export async function lilaDamage(w,token,d){
  if(!w||!d||seen.has(d))return;
  const victim=doc(token),amount=appliedDamageAmount(d);
  if(!victim?.actor||!scene()||victim.parent!==scene()||!Number.isFinite(amount))return;
  const a=victim.actor;
  const policy=decide("share.choose",{amount,quiet:!!w.quiet,aborted:!!w.aborted,
    transfer:!!w.workflowOptions?.khuzoeDamageTransfer,unreducible:!!w.workflowOptions?.khuzoeUnreducible,
    bond:!!w.khuzoeDamageBondTransfers?.length,spirit:!!w.khuzoeSpiritualProtectorTransfers?.some(e=>e.ditem===d),
    queen:!!feat(a,"Per la regina"),link:values(a.items).some(i=>i.type==="spell"&&i.name?.endsWith("Fey Link"))});
  if(!policy.enabled)return;
  seen.add(d);
  const all=values(scene().tokens);
  const opts=policy.offer?shareOptions(a,victim,all):[];
  // Stage both sides in memory. Publish only after the decision and the
  // requested hold have succeeded and the original damage is still current.
  const entry={victim,d};
  const current=()=>!w.aborted&&amount===appliedDamageAmount(d)&&victim.parent===scene();
  const staging={
    "damage.prevent":({amount})=>{entry.prevented=amount;},
    "damage.defer":({amount})=>{entry.n=amount;}
  };
  let queued=false;
  try{
    if(opts.length){
      await plans.run("party.share",{amount,entries:opts.map((o,index)=>({index,limited:o.kind==="queen",
        label:o.kind==="queen"?"Per la regina":"Fey Link",name:String(o.token.name??"")}))},{
        ...staging,
        "reaction.offer":async({amount,transfer,entries})=>{
          const chosen=await offer(w,a,{heading:a.name+" · "+amount+" danni",accept:"Trasferisci "+transfer,
            entries:entries.map(o=>({...o,title:o.label+" · "+o.name+" ("+transfer+")"}))});
          if(!chosen)return null;
          const selection=opts[chosen.index];
          entry.target=selection.token;entry.kind=selection.kind;
          return {limited:chosen.limited};
        },
        "state.current":()=>current()&&shareOptions(a,victim,values(scene().tokens)).some(o=>o.kind===entry.kind&&o.token===entry.target),
        "turn.reserve":async()=>{
          const claim={action:"queen",actorUuid:a.uuid,target:entry.target.id,stamp:turn(),card:w.itemCardId,id:foundry.utils.randomID()};
          if(await queenCall(a,claim,"reserve")!==true)return false;
          entry.claim=claim;return true;
        }
      });
    }
    const next=decide("share.next",{chosen:!!entry.kind,paid:!!entry.n,current:current()});
    if(next==="stop")return;
    if(next==="generosity")for(const t of uniqueTokens(all)){
      const guard=t.actor;
      if(guard===a||!feat(guard,"Boon dell’Immensa Generosità")||!reactionFree(guard)||t.parent!==victim.parent)continue;
      const feet=tokenDistanceFeet(t,victim);
      if(!Number.isFinite(feet))continue;
      const payment=reservation(guard,{workflow:w});
      entry.payment=payment;
      const accepted=await plans.run("party.generosity",{amount,other:guard!==a,ready:true,feet,visible:canSee(t,victim)},{
        ...staging,...payment.ports,
        "reaction.offer":async({amount,cost})=>!!await offer(w,guard,{heading:"Immensa Generosità · "+victim.name,accept:"Proteggi",
          entries:[{title:"Previeni "+amount+" danni e subisci "+cost+" danni puri"}]}),
        "state.current":({range})=>current()&&reactionFree(guard)&&!!feat(guard,"Boon dell’Immensa Generosità")&&inRange(t,victim,range)&&canSee(t,victim)
      });
      if(accepted){entry.target=t;entry.kind="boon";break;}
      if(!current())return;
    }
    if(!entry.target||!entry.n||!entry.prevented||!current())return;
    adjustAppliedDamage(d,-entry.prevented);
    d.mfLilaTransfer=true;
    const queue=transfers.get(w)??[];
    queue.push(entry);
    transfers.set(w,queue);
    queued=true;
  }finally{if(!queued)await release(entry);}
}
async function release({claim,payment,victim}){
  if(claim)await queenCall(victim.actor,claim,"refund").catch(()=>warn("Verifica il limite per turno."));
  if(payment)await payment.rollback();
}
const queenClaims=new WeakMap();
const queenCall=(a,p,phase)=>primary()?queenReceipt(a,{...p,phase},game.user):combat().socket().executeAsGM("mfLila",{...p,phase});
// Only the issuer of the current attack, the owner or a GM can request the
// turn-limited benefit. All mechanical values are derived locally on the GM.
export async function queenReceipt(a,p,sender){
  const msg=game.messages?.get(p.card);
  const controlled=sender.isGM||a.testUserPermission?.(sender,"OWNER");
  if(!controlled&&(!msg||msg.author?.id!==sender.id||!msg.flags?.dnd5e?.item))return "gmBlocked";
  const target=scene()?.tokens?.get(p.target);
  return withDocumentLock(a,"mfQueen",async()=>{
    if(!sender.active||typeof p.id!=="string"||!p.id||p.id.length>64)return "gmBlocked";
    const old=queenClaims.get(a);
    if(p.phase==="reserve"){
      if(!target||!feat(a,"Per la regina")||!readyToAid(a,target)||turn()!==p.stamp)return "gmBlocked";
      if(!decide("share.reserve",{pending:!!old&&old.until>Date.now(),turn:!!p.stamp,used:own(a).mfQueenStamp===p.stamp}))return false;
      queenClaims.set(a,{id:p.id,stamp:p.stamp,user:sender.id,target,until:Date.now()+180000});
      return true;
    }
    if(!old||old.id!==p.id||old.user!==sender.id||old.stamp!==p.stamp)return "gmBlocked";
    if(p.phase==="refund"){queenClaims.delete(a);return true;}
    if(p.phase!=="commit"||old.target!==target)return "gmBlocked";
    queenClaims.delete(a);
    if(p.stamp&&turn()===p.stamp&&!await a.setFlag(scope,"mfQueenStamp",p.stamp))return false;
    const source=feat(a,"Bardic Inspiration");
    if(source){
      try{const {inspireOne}=await import("./main.mjs");await inspireOne(target.actor,a,source);}
      catch(e){warn("Concedi manualmente l’Ispirazione a "+target.name+".");}
    }
    return true;
  });
}
async function resolveOne(w,e){
  const {target,victim,kind,d,n,prevented,payment,claim}=e;
  if(!w.damageList?.includes(d)||!d.applied){await release(e);return;}
  let paid=false;
  try{
    const success=await plans.run("party.transfer",{
      amount:n,applied:true,present:target.parent?.tokens?.get(target.id)===target&&living(target),reserved:!!payment?.pending,limited:!!claim
    },{
      "damage.pure":async({amount})=>paid=await pure(target.actor,amount,w),
      "resource.commit":async()=>{await payment.ports["resource.commit"]();},
      "turn.commit":async()=>{
        if(await queenCall(victim.actor,claim,"commit")!==true)warn("Per la regina · verifica Ispirazione e limite per turno su "+target.name+".");
      }
    });
    if(!success)throw Error("Trasferimento non confermato.");
    khuzoeLog.info((kind==="boon"?"Immensa Generosità":kind==="queen"?"Per la regina":"Fey Link")+" · "+n+" danni a "+target.name+".");
  }catch(error){
    if(paid){warn("Trasferimento applicato. Verifica le risorse.");return;}
    await release(e);
    if(!await pure(victim.actor,prevented,w))throw error;
    warn("Trasferimento non riuscito. Danno ripristinato su "+victim.name+".");
  }
}
export async function resolveLila(w){
  const queue=transfers.get(w)??[];
  transfers.delete(w);
  for(const entry of queue)try{await resolveOne(w,entry);}catch(e){warn("Controlla i PF di "+entry.victim.name+" e "+entry.target.name+".");}
}
export function attachFeyStrike(w,activity,config){
  if(!w?.actor||w.activity?.type!=="attack"||!config)return;
  const e=feyLink(w.actor);
  const penalty=values(w.actor.effects).find(e=>own(e).mfLila?.kind==="allurePenalty"&&!e.disabled&&!e.isSuppressed&&!e.duration?.expired);
  if(!e&&!penalty)return;
  plans.runSync("party.link-attack",{linked:!!e,penalty:!!penalty,other:!!penalty&&values(w.targets).some(t=>t.actor?.uuid!==own(penalty).mfLila.caster)},{
    "roll.add":({value})=>{
      config.rolls??=[];config.rolls[0]??={};
      (config.rolls[0].parts??=[]).push(String(value));w.mfFeyLink=e;
    },
    "roll.disadvantage":()=>{w.disadvantage=true;}
  });
}
export function extraFeyDamage(config){
  const w=config?.workflow;
  if(!w?.mfFeyLink||w.aborted||!config.rolls?.length)return;
  const base=config.rolls.find(r=>Array.isArray(r.parts)&&!["healing","temphp"].includes(r.options?.type));
  if(!base)return;
  plans.runSync("party.link-hit",{
    linked:w.mfFeyLink===feyLink(w.actor),hit:!w.targets?.size||!!w.hitTargets?.size,applied:config.rolls.some(r=>r.options?.mfFeyForce)
  },{
    "roll.add":({value})=>{base.parts.push(String(value));},
    "damage.addDice":args=>{config.rolls.push(extraDice(args,"mfFeyForce"));}
  });
}
export async function restoreFey(w){
  if(!w?.mfFeyLink||w.aborted||w.mfFeyLink!==feyLink(w.actor))return;
  const link=w.mfFeyLink;
  w.mfFeyLink=null;
  const source=globalThis.fromUuidSync?.(link.origin,{strict:false});
  if(!source?.actor||source.actor.uuid!==own(link).mfLila.caster)return;
  for(const entry of w.damageList??[]){
    if(!entry.applied)continue;
    const token=doc(w.token)??currentSource(w.actor),a=source.actor;
    await plans.run("party.link-heal",{...forceParts(entry,w),present:!!token,applied:true,temporary:Number(a.system.attributes.hp.temp??0)},{
      "healing.grant":async({amount})=>{await healActor(w.actor,String(amount),{token,sourceItem:w.item,name:"Fey Link",fast:true});},
      "hp.temporary":async({amount})=>{
        if(Number(a.system.attributes.hp.temp??0)>=amount)return;
        if(a.isOwner)await grantTemporaryHP(a,amount,source);
        else{
          const {commit}=await import("./runtime/combat-bridge.mjs");
          await commit(a,{"system.attributes.hp.temp":amount},snapshot(a.system.attributes.hp),w.itemCardId);
        }
      }
    });
  }
}
