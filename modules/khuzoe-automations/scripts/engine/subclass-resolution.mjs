import {dc,scope,values,completeCost} from "./class-model.mjs";
import {expression,possibleTypes,ability} from "./subclass-model.mjs";
import {choose,each,live,state,discard,escape,caster,tell,throwDice,makeRoll,outcome,prompt} from "./spell-tools.mjs";
import {inputNumber,remember,saved} from "./subclass-options.mjs";
import {buff,tagged} from "./subclass-effects.mjs";
import {followupOptions} from "./bindings.mjs";
import {pay,pool,left} from "./class-resources.mjs";
import {restoreActor,restoreGroup} from "./restoration.mjs";
import {rollTargetSavingThrow} from "../target-saves.mjs";
import {runSyntheticActivityData} from "../activity-compat.mjs";
import {writeBalances,executionId} from "../automation-runtime.mjs";
import {withDocumentLock} from "../operation-locks.mjs";

const result=(w,i)=>w&&!w.aborted&&!i.cancelled();
export async function damage(i,raw,type,stat,mode,attack=false){
 if(!i.targets.length||i.cancelled())return;
 const cast={save:attack?undefined:stat,attack:attack?(stat==="ranged"?"R":"M"):undefined,half:mode==="half",damage:[[1,6,type]]};
 const data=makeRoll(i,cast);
 const formula=expression(i,raw);
 Object.assign(data.damage.parts[0],{number:null,denomination:0,custom:{enabled:true,formula}});
 if(attack){
   const key=i.attackStat??(i.spec.n===20||i.spec.n===438?"str":raw.includes("+D")?"dex":ability(i.spec));
   if(i.weaponAttack)data.attack.type.classification="weapon";
   data.attack.ability=key;
 }
 const w=await runSyntheticActivityData(data,i.item,i.targets,followupOptions());
 i.last=w;
 i.targets=result(w,i)?outcome(w,cast,i.targets):[];
}
export async function failed(i,stat,by){
 const threshold=by&&by!=="combat"?dc(i.owner,by):i.dc;
 if(by&&by!=="combat")i.dc=threshold;
 const targets=[];
 for(const t of i.targets){
   if(i.cancelled())break;
   try{
     const s=await rollTargetSavingThrow(t,stat,threshold,{saveItemUuid:i.item.uuid});
     if(s?.success===false)targets.push(t);
     if(!s)await tell(i,"TS non risolto · "+t.actor.name,true);
   }catch(e){i.errors.push(e);}
 }
 i.targets=targets;
}
export async function distribute(i,raw,mode){
 const n=await throwDice(i,expression(i,raw),"Riserva");
 let remaining=n;
 const form=await prompt(i,'<p>Distribuisci '+n+' punti. Puoi modificare la proposta.</p>'+i.targets.map((t,k)=>{
   const hp=t.actor.system.attributes.hp,max=hp.effectiveMax??hp.max;
   const suggested=Math.min(remaining,Math.max(0,mode==="temp"?Math.floor(n/i.targets.length):Math.floor(max/(mode==="half"?2:1))-hp.value));
   remaining-=suggested;
   return '<label class="form-group">'+escape(t.actor.name+" · "+hp.value+"/"+max)+'<input type="number" step="1" min="0" name="p'+k+'" value="'+suggested+'"></label>';
 }).join(""));
 if(!form||i.cancelled())return;
 const parts=i.targets.map((_,k)=>Number(form.get("p"+k)));
 if(parts.some(n=>!Number.isSafeInteger(n)||n<0))return;
 const total=parts.reduce((a,b)=>a+b,0);
 if(!total||total>n&&!await choose(i,"Conferma la distribuzione oltre la riserva",[total+" / "+n]))return;
 return parts;
}
const maximum=a=>Number(a.system.attributes.hp.effectiveMax??a.system.attributes.hp.max);
export async function setHp(i,t,value,before){
 const a=t.actor,hp=a.system.attributes.hp;
 const current=hp.value,next=Math.min(maximum(a),Math.max(0,Math.floor(value)));
 if(current===next||!Number.isFinite(next)||!await choose(i,"Conferma modifica dei PF",[a.name+" · "+current+" → "+next]))return;
 if(before&&!await before())return;
 return withDocumentLock(a,"restore",async()=>{
    if(i.cancelled()||current!==hp.value)return;
    if(!await writeBalances(a,{"system.attributes.hp.value":next},{key:executionId(i.instance),event:"Privilegio"}))throw Error("PF da verificare su "+a.name);
    return true;
 });
}
async function reduce(i,key,raw){
 const ward=key==="ward"?await pool(i,"ward"):null;
 if(ward&&ward.flags?.[scope]?.wardCreated===false)return tell(i,"Protezione Arcana da creare.",true);
 if(key==="ward"&&!ward)return tell(i,"Controlla la riserva della Protezione Arcana.",true);
 const max=ward?left(ward):key==="reduce"?Math.max(0,await throwDice(i,expression(i,raw))):null;
 if(max===0)return tell(i,"Nessun danno da assorbire.",true);
 for(const t of i.targets){
    const value=await inputNumber(i,t.actor.name+" · danno già sottratto ai PF"+(max==null?"":" · riduzione fino a "+max),0,0);
    if(!value)continue;
    const refund=Math.min(key==="half"?Math.ceil(value/2):value,max??Infinity);
    if(!refund)continue;
    const correction=await choose(i,"Riduzione "+refund,["Restituisci i PF già persi","Segnala l’importo in chat"]);
    if(!correction||i.cancelled())continue;
    if(ward){
       if(!completeCost(i.instance.activity)){
          const debit=await withDocumentLock(i.owner,"arcane-ward",async()=>{
             if(i.cancelled()||!i.owner.items.has(ward.id)||left(ward)<refund)return false;
             const spent=Number(ward.system.uses.spent??0)+refund;
             await ward.update({"system.uses.spent":spent});
             return Number(ward.system.uses.spent)===spent;
          });
          if(!debit)return tell(i,"Protezione Arcana cambiata. Verifica il saldo.",true);
          if(ward.flags?.[scope]?.wardCreated)await (await import("../arcane-ward.mjs")).syncWardIcon(i.owner);
       }
    }
    if(correction.startsWith("Restituisci")){
      if(key==="transfer"&&t.actor===i.owner)continue;
      if(key==="transfer"){
        const type=await choose(i,"Tipo del danno trasferito",possibleTypes.all);
        if(!type)continue;
        const copy={...i,targets:[caster(i)]};
        await damage(copy,refund,type);
        if(!result(copy.last,i))continue;
      }
      await restoreActor(t.actor,{value:refund,type:"healing"},i.instance);
    }
    await tell(i,t.actor.name+" · riduzione "+refund);
    if(ward)return;
 }
}
const rollSkill=async(a,skill,advantage=false)=>{
 if(!a.isOwner||!a.rollSkill)return;
 const rolls=await a.rollSkill({skill,advantage},{configure:false});
 return (Array.isArray(rolls)?rolls[0]:rolls)?.total;
};
async function contest(i,key){
 const total=await rollSkill(i.owner,key==="social"?"per":"ins");
 if(total==null)return;
 for(const t of i.targets){
   const opposed=await rollSkill(t.actor,key==="social"?"ins":"dec")??await inputNumber(i,"Prova contrapposta di "+t.actor.name,-30,10);
   if(opposed==null||total<=opposed)continue;
   const choice=key==="social"?await choose(i,"Esito",["charmed","challenge"]):"insight";
   if(choice)await buff({...i,targets:[t]},60,choice);
 }
}
export async function special(i,key,x,y){
 const dice=raw=>throwDice(i,expression(i,raw));
 switch(key){
  case "boost":case "r":case "reroll":case "dictate":{
    if(key==="dictate"){
      const n=await inputNumber(i,"CD del tiro",1,10);
      if(!n)return;
      const mod=await inputNumber(i,"Modificatore",-100,0);
      if(mod==null)return;
      return tell(i,"d20 necessario "+(n-mod)+" · fallimento "+(n-mod-1)+". Verifica l’affaticamento.");
    }
    if(key==="reroll")return throwDice(i,x==="advantage"?"2d20kh":"1d20","Sostituzione facoltativa · applica i modificatori");
    const n=await dice(key==="boost"?y:x);
    if(key==="boost")return tell(i,"Correzione del tiro già effettuato · "+x+" +"+n);
    return;
  }
  case "skill":case "check":return each(i,async t=>{
    if(await rollSkill(t.actor,x,y==="advantage")==null)await tell(i,t.actor.name+" · prova "+x+(y?" con vantaggio":""));
  });
  case "social":case "insight":return contest(i,key);
  case "half":case "ward":case "reduce":case "transfer":return reduce(i,key,x);
  case "sethp":return each(i,t=>setHp(i,t,x==="half"?maximum(t.actor)/2:1));
  case "survive":case "palm":return each(i,async t=>{
     const palm=key==="palm";
     const s=await rollTargetSavingThrow(t,palm?"con":"cha",palm?i.dc:5+i.number,{saveItemUuid:i.item.uuid});
     if(!s)return;
     if(!palm){
       if(s.success)await setHp(i,t,i.spec.n===1270?i.stats.L+i.stats.H:1,()=>pay(i,"self",1));
       return;
     }
     if(s.success)await damage({...i,targets:[t]},"10d10","necrotic");else await setHp(i,t,0);
     const mark=tagged(t.actor,"palm",i.owner);
     if(mark)await discard(mark);
  });
  case "flourish":{
    const n=await dice("1dJ"),type=await choose(i,"Tipo di danno",possibleTypes.physical);
    if(!type)return;
    await damage(i,n,type);
    if(x==="defense")await buff(i,6,"ac:"+n,true);
    if(x==="mobile")await tell(i,"Spinta fino a "+(5+n)+" piedi e movimento di reazione facoltativo.");
    return;
  }
  case "guard":return buff(i,6,"ac:"+await dice(x));
  case "drain":{
     const n=values(i.last?.damageList).reduce((sum,d)=>sum+Math.max(0,Number(d.hpDamage||0)+Number(d.tempDamage||0)),0);
     if(n)return restoreActor(i.owner,{value:n,type:"healing"},i.instance);
     return tell(i,"Verifica l’ammontare dei PF assorbiti.",true);
  }
  case "psiresult":{
     await dice("1dQ");
     if(await choose(i,"Il dado ha trasformato il tiro in un successo?",["Sì, spendi il dado"]))await pay(i,"psi",1);
     return;
  }
  case "duration":return buff(i,3600*await dice("1dQ"),"telepathy");
  case "die":{
    const die=await choose(i,"Dado da ritirare",[4,6,8,10,12,20]);
    if(die)return dice("1d"+die);return;
  }
  case "harvest":{
    const n=await inputNumber(i,"Livello dell’incantesimo",1,1);
    if(!n)return;
    const school=await choose(i,"Scuola",["Necromanzia","Altra"]);
    if(school)return restoreGroup(i,String(n*(school==="Necromanzia"?3:2)),"healing");return;
  }
  case "overchannel":{
    const uses=Number(saved(i).overchannel??0);
    if(uses){
       const level=await inputNumber(i,"Livello della magia per il contraccolpo",1,1);
       if(!level)return;
       if(await choose(i,"Applica il contraccolpo necrotico?",["Conferma"]))await damage({...i,targets:[caster(i)]},level*(uses+1)+"d12","necrotic");
    }
    await remember(i,"overchannel",uses+1);
    return buff(i,60,"maximize:all");
  }
  case "inspect":case "sense":{
    if(!game.user.isGM&&!i.targets.every(t=>t.actor.isOwner))return tell(i,"Il GM verifica i tratti nascosti dei bersagli scelti.",true);
    for(const t of i.targets){
      const s=t.actor.system;
      const info=key==="inspect"?["di","dr","dv"].map(k=>k+" · "+values(s.traits[k]?.value).join(", ")).join(" / "):x==="undead"?s.details?.type?.value:values(t.actor.effects).filter(live).map(e=>e.name).join(", ");
      await tell(i,t.actor.name+" · "+(info||"—"),true);
    }
    return;
  }
  case "dispel":return each(i,async t=>{
    const candidates=values(t.actor.effects).filter(e=>live(e)&&!e.transfer&&!!e.origin);
    const effect=await choose(i,"Effetto da dissolvere · "+t.actor.name,candidates);
    if(effect&&await choose(i,"Conferma la rimozione dell’effetto scelto",[effect.name]))await discard(effect);
  });
  case "secondturn":{
    const init=game.combat?.combatant?.actor===i.owner?game.combat.combatant.initiative:values(game.combat?.combatants).find(t=>t.actor===i.owner)?.initiative;
    if(init!=null)await tell(i,"Secondo turno nel primo round a iniziativa "+(Number(init)-10));
    return buff(i,6,"extraTurn");
  }
  case "reaction":return tell(i,"Reazione supplementare disponibile per l’attacco di opportunità. Mantieni la reazione ordinaria.");
  case "notice":return tell(i,x.replaceAll("_"," "));
  default:throw Error("Comando sconosciuto · "+key);
 }
}
