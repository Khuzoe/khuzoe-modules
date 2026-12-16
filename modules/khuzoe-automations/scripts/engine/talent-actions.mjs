import {values,actorLevel,completeCost} from "./class-model.mjs";
import {configOf,talentAbility,chosenScore,elements} from "./talent-model.mjs";
import {saveTalent,grant,counted,charge,planCast,storeCard,invocation} from "./talent-spells.mjs";
import {runFeatureProgram} from "./subclass-actions.mjs";
import {buff,tagged} from "./subclass-effects.mjs";
import {possibleTypes} from "./subclass-model.mjs";
import {failed,damage,setHp} from "./subclass-resolution.mjs";
import {choose,each,live,state,discard,advance,save,escape,caster,tell,throwDice,prompt} from "./spell-tools.mjs";
import {multiple,inputNumber} from "./subclass-options.mjs";
import {restoreActor} from "./restoration.mjs";
import {activeTalents} from "./talent-passives.mjs";
import {writeSpellDocument,condition} from "./effect-adapter.mjs";
import {abilities,pick,choices,copy} from "./class-choices.mjs";
import {effect} from "./class-combat.mjs";
import {asItem} from "./class-resources.mjs";
import {withDocumentLock} from "../operation-locks.mjs";

const owned=(a,n)=>activeTalents(a).has(n);
const selected=i=>configOf(asItem(i));
const alter=(i,field,options)=>async()=>{
 const rows=[];
 function flatten(values){
   for(const [id,t] of Object.entries(values??{})){
     if(t?.children)flatten(t.children);
     else rows.push({id,label:t?.label??(typeof t==="string"?t:id)});
   }
 }
 flatten(options);
 const accepted=await multiple(i,"Scegli le competenze · deseleziona per togliere il contributo di questo talento",rows,selected(i)[field]);
 if(accepted)await saveTalent(i,field,accepted.map(x=>x.id));
};
const styles={archery:"Tiro con l’arco",defense:"Difesa",dueling:"Duellare",great:"Armi possenti",two:"Due armi",blind:"Combattere alla cieca",thrown:"Armi da lancio",unarmed:"Combattere senz’armi",interception:"Intercettazione",protection:"Protezione"};
const dice=[4,6,8,10,12,20];
const give=(i,t,value,type="healing")=>value>0&&restoreActor(t.actor,{value,type},i.instance);
const maxHp=a=>Number(a.system.attributes.hp.effectiveMax??a.system.attributes.hp.max);
const update=(i,t,key,v)=>!i.cancelled()&&writeSpellDocument(t.actor,{["system.attributes."+key]:v});
const cast=kind=>i=>planCast(i,kind);
const plan={
 freecast:cast("freecast"),markSlot:cast("markSlot"),ritual:cast("ritual"),playCard:cast("playCard"),reactspell:cast("reactspell"),genie:cast("genie"),
 async mistEscape(i){
   const spell=await planCast(i,"freecast");if(!spell)return;
   return {run:async()=>{
     const allowed=[];
     for(const t of i.targets)if(t.actor.system.attributes.hp.value===1||await setHp(i,t,1))allowed.push(t);
     if(allowed.length&&!i.cancelled()){i.targets=allowed;await spell.run();}
   }};
 },
 async balance(i){
   const die=await inputNumber(i,"Risultato naturale del d20",1,1);
   if(die)return {run:()=>tell(i,"Nuovo dado 10 · correzione del totale "+(die<=10?"+":"")+(10-die))};
 },
 async weaponDie(i){
   const n=await choose(i,"Dado di danno",dice);if(n)return {steps:[["d","1d"+n,"physical"]]};
 },
 async swap(i){
   const origin=caster(i);
   const tokens=[...new Set([origin,...i.targets])];
   const scene=origin?.parent;
   if(!scene||tokens.length<2||tokens.some(t=>t.parent!==scene||!t.isOwner)){
     await tell(i,"Per lo scambio servono token modificabili sulla stessa scena. Il GM può spostarli.",true);return;
   }
   const positions=tokens.map(t=>({x:t.x,y:t.y}));
   if(!await choose(i,"Conferma scambio o rotazione delle posizioni",[tokens.map(t=>t.name).join(" → ")]))return;
   return {run:async()=>{
     if(tokens.some((t,k)=>t.x!==positions[k].x||t.y!==positions[k].y))return tell(i,"Le posizioni sono cambiate.",true);
     await scene.updateEmbeddedDocuments("Token",tokens.map((t,k)=>({_id:t.id,...positions[(k+1)%tokens.length]})));
   }};
 },
 async chaos(i){
   const n=await throwDice(i,"1d4","Fiammata");
   return {steps:[null,[["b","6","attackadv,checkpen"]],[["d","1d8","force"]],[["go"]],[["b","6","diswis"]]][n]};
 },
 async mythal(i){
   const n=await throwDice(i,"1d20","Mythal");
   if(n<3){
     const level=await inputNumber(i,"Livello della magia che ha provocato la reazione",0,1);
     if(level==null)return;
     return {steps:[["d","1d8*"+level,"force","dex","half"]]};
   }
   return {steps:n<8?[["b","3600","telepathy"]]:n<11?[["notice","Gravità_invertita_per_un_minuto._Il_GM_gestisce_l’altezza."],["go"]]:
    n<14?[["f","con"],["b","6","stunned"]]:n<18?[["b","60","ac:2"]]:n<20?[["d","1d4","fire"]]:
    [["notice","Dissoluzione._Concorda_col_GM_l’annullamento_della_magia_e_il_recupero_dello_slot."]]};
 },
 async fluid(i){
   const model=await choose(i,"Forma per i PF temporanei",values(game.actors).filter(a=>a.visible&&a.system.attributes?.hp));
   if(model)return {steps:[["t",String(20+maxHp(model))]]};
 },
 async hd(i,mode){
   const rows=values(i.owner.items).filter(f=>f.type==="class"&&/^d(4|6|8|10|12|20)$/.test(f.system.hd?.denomination));
   if(!rows.length){await tell(i,"Nessun dado vita di classe trovato.",true);return;}
   const form=await prompt(i,"<p>Dadi vita da spendere</p>"+rows.map((f,k)=>{
     const hd=f.system.hd;
     return '<label class="form-group">'+escape(f.name+" · "+hd.value+" "+hd.denomination)+'<input type="number" step="1" min="0" name="n'+k+'" value="'+Number(k===0)+'"></label>';
   }).join(""));
   if(!form)return;
   const use=rows.map((f,k)=>({f,n:Number(form.get("n"+k))})).filter(x=>x.n);
   if(!use.length||use.some(({n})=>!Number.isSafeInteger(n)||n<1||n>100))return;
   const type=mode==="channel"?await choose(i,"Tipo del danno aggiuntivo",possibleTypes.all):null;
   if(mode==="channel"&&!type)return;
   const rolled=use.map(({f,n})=>{
     const die=f.system.hd.denomination;
     if(mode==="healing"||mode==="sun"){
       if(owned(i.owner,215))return String(n*Number(die.slice(1)));
       if(owned(i.owner,230))return n+die+"min3";
     }
     return n+die;
   }).join("+");
   return {run:async()=>{
     const spentByActivity=values(i.instance.activity?.consumption?.targets).some(t=>t.type==="hitDice");
     if(!spentByActivity)await withDocumentLock(i.owner,"resources",async()=>{
       if(i.cancelled())return;
       if(use.some(({f,n})=>i.owner.items.get(f.id)!==f||f.system.hd.value<n))
         return tell(i,"Dadi vita insufficienti o cambiati. Risoluzione libera senza addebito parziale.",true);
       await i.owner.updateEmbeddedDocuments("Item",use.map(({f,n})=>({_id:f.id,"system.hd.spent":f.system.hd.spent+n})));
     });
     if(i.cancelled())return;
     const total=await throwDice(i,rolled,"Dadi vita");
     if(mode==="save")return tell(i,"Tiro salvezza +"+total);
     if(mode==="greater")await give(i,caster(i),total+i.stats.C,"temphp");
     if(mode==="aberrant"){
       if(total%2===0)return give(i,caster(i),total,"temphp");
       const n=i.targets.length===1?1:await throwDice(i,"1d"+i.targets.length,"Bersaglio casuale");
       i.targets=[i.targets[n-1]];
     }
     if(mode==="healing"||mode==="sun"){
       const minimum=owned(i.owner,24)?Math.max(2,2*i.stats.C):0;
       return each(i,t=>give(i,t,Math.max(minimum,total+(mode==="sun"?0:i.stats.C))));
     }
     return damage(i,String(total),type??(mode==="radiant"?"radiant":"force"));
   }};
 }
};

const actions={
 copy:i=>copy(i,values(i.owner.items).filter(f=>i.spec.row===280?f.type==="consumable":["equipment","consumable","weapon","loot","tool"].includes(f.type))),
 async doses(i){
   return withDocumentLock(asItem(i),"talentDoses",async()=>{
     const total=Number(selected(i).doses??0)+i.stats.B;
     await saveTalent(i,"doses",total);
     await tell(i,"Dosi disponibili · "+total,true);
   });
 },
 async dose(i){
   return withDocumentLock(asItem(i),"talentDoses",async()=>{
     const stock=Number(selected(i).doses??0);
     if(!stock)return tell(i,"Nessuna dose registrata. Prosegui liberamente.",true);
     await saveTalent(i,"doses",stock-1);
     await tell(i,"Dosi rimaste · "+(stock-1),true);
   });
 },
 grant:i=>grant(i),markList:i=>grant(i,true),storeCard,invocation,
 skillpick:i=>alter(i,"skill",CONFIG.DND5E.skills)(),
 expertise:i=>alter(i,"expertise",CONFIG.DND5E.skills)(),
 toolpick:i=>alter(i,"tool",CONFIG.DND5E.tools)(),
 language:i=>alter(i,"language",CONFIG.DND5E.languages)(),
 weapons:i=>alter(i,"weapons",Object.fromEntries(Object.keys(CONFIG.DND5E.weaponIds??CONFIG.DND5E.weaponProficiencies).map(id=>[id,id])))(),
 async style(i){
   const key=await pick(i,"Stile di combattimento",styles);
   if(key)await saveTalent(i,"style",key);
 },
 async asi(i){
   const one=await pick(i,"Primo punto",abilities);if(!one)return;
   const two=await pick(i,"Secondo punto",abilities);if(two)await saveTalent(i,"asi",[one,two]);
 },
 async plane(i){
   const value=await pick(i,"Piano e resistenza",{poison:"Caos · Illusione Minore",necrotic:"Male · Tocco Gelido",radiant:"Bene · Fiamma Sacra",force:"Legge · Guida",psychic:"Terre Esterne · Mano Magica"});
   if(!value)return;
   await saveTalent(i,"affinity",[value]);
   const linked={poison:"minor illusion",necrotic:"chill touch",radiant:"sacred flame",force:"guidance",psychic:"mage hand"};
   await grant({...i,spec:{...i.spec,spells:[linked[value]]}});
 },
 async affinity(i,group){
   if(group==="standard"){
     const key=await pick(i,"Elemental Adept · Tipo di danno",elements);
     if(Object.hasOwn(elements,key))await saveTalent(i,"affinity",[key]);
     return;
   }
   const rows=(group==="planar"?["acid","cold","fire"]:possibleTypes[group]).map(id=>({id,label:id}));
   const s=await multiple(i,group==="energy"?"Scegli due tipi":"Scegli il tipo",rows,selected(i).affinity);
   if(s)await saveTalent(i,"affinity",s.map(r=>r.id));
 },
 async dismiss(i,tag){
   return each(i,async t=>{
     for(const e of values(t.actor.effects)){
       const s=state(e);
       if(live(e)&&s?.subKey===i.spec.n&&s.creator===i.owner.uuid&&s.subTags.includes(tag))await discard(e);
     }
   });
 },
 async mishap(i,stat){i.dc=13+i.stats.B;await failed(i,stat);},
 agenda:async i=>buff(i,3600*await throwDice(i,"1d12","Ore"),"charmed,repeatDamage:cha"),
 async fearSplit(i){
   return each(i,async t=>{
     const success=await save(i,t,"wis");
     if(success==null)return tell(i,"TS non risolto · "+t.actor.name,true);
     return buff({...i,targets:[t]},6,success?"disadv,nextattack":"frightened");
   });
 },
 async involuntary(i){
   if(charge(asItem(i),"spellalterself"))return buff(i,6,"stunned");
   const spell=await planCast(i,"freecast");if(spell)await spell.run();
 },
 async shadowRoll(i){
   const n=await throwDice(i,"1d8");
   if(n<2)return tell(i,"Movimento verso "+["nord","est","sud","ovest"][await throwDice(i,"1d4")-1]+". Nessuna azione.");
   if(n<=6)return tell(i,"Solo un attacco in mischia contro un bersaglio casuale a portata, se presente.");
   return each(i,t=>condition(t.actor,"prone"));
 },
 meta:i=>choices.metamagic(i),
 selfpinned:i=>buff(i,60,"restrained",true),
 stabilize:i=>each(i,t=>t.actor.system.attributes.hp.value===0&&give(i,t,1)),
 medic:i=>each(i,async t=>{
    const n=Number(t.actor.system.attributes.hd?.max)||actorLevel(t.actor);
    return give(i,t,await throwDice(i,"1d6+4+"+n,t.actor.name));
 }),
 heroic:i=>each(i,t=>update(i,t,"inspiration",true)),
 async shareInitiative(i){
   const a=i.owner;
   const has=a.system.attributes.inspiration;
   if(!await choose(i,has?"Spendi Ispirazione eroica":"Nessuna Ispirazione eroica in scheda",["Concedi vantaggio all’iniziativa"])||i.cancelled())return;
   if(has&&a.system.attributes.inspiration)await a.update({"system.attributes.inspiration":false});
   return buff({...i,targets:[caster(i),...i.targets.filter(t=>t.actor!==a)]},60,"initadv,nextinit");
 },
 refresh:i=>each(i,async t=>{
   const level=Number(t.actor.system.attributes.exhaustion);
   if(level>0)await update(i,t,"exhaustion",level-1);
   return give(i,t,i.stats.B+i.abilityMod,"temphp");
 }),
 sunlight:i=>counted(i,"sunlight",1,"lr",async()=>{await buff(i,3600,"light:20:40,sunlight");return true;}),
 async sunGroup(i){
   const e=tagged(i.owner,"daylight",i.owner);
   const party=[...new Set(i.targets.map(t=>t.actor.uuid))];
   if(e)return advance(e,{party});
   return buff({...i,effectState:{party}},3600,"light:30:60,daylight",true);
 },
 async infuse(i){
   const element=await choose(i,"Infusione",possibleTypes.dragon);if(!element)return;
   const choices=[];
   for(const t of i.targets){
     const f=await choose(i,t.actor.name+" · oggetto",values(t.actor.items).filter(f=>f.type==="weapon"));
     if(f)choices.push({t,f});
   }
   if(!choices.length)return tell(i,"Nessun oggetto selezionato.",true);
   return counted(i,"infusion",1,"lr",async()=>{
     for(const {t,f} of choices)await buff({...i,element,effectState:{weapon:f.id},targets:[t]},60,"chromatic");
     return true;
   });
 },
 async lastStand(i){
   return counted(i,"stand",1,"lr",async()=>{
     let done=false;
     for(const t of i.targets)if(await setHp(i,t,1+Math.floor(maxHp(t.actor)/2)))done=true;
     return done;
   });
 },
 async redie(i,mode){
   const d=await choose(i,"Tipo di dado",dice);if(!d)return;
   const n=mode==="pool"?await inputNumber(i,"Quanti dadi",1,1):1;
   if(!n||n>100)return;
   const old=await inputNumber(i,"Totale precedente dei dadi (0 per il solo tiro)",0);
   if(old==null)return;
   const value=await throwDice(i,n+"d"+d);
   if(old)await tell(i,"Sostituzione "+old+" → "+value+" · differenza "+(value-old));
 },
 async retry(i){
   const ability=await pick(i,"Tiro salvezza",abilities);
   if(ability)return each(i,t=>t.actor.rollSavingThrow({ability}));
 },
 async shieldSave(i){
   const f=values(i.owner.items).find(t=>t.system.equipped&&t.system.type?.value==="shield");
   const ac=Number(f?.system.armor?.value??2)+Number(f?.system.armor?.magicalBonus??0);
   return buff(i,6,"save:dex:"+ac+",nextsave");
 },
 async discount(i){
   const n=await inputNumber(i,"Prezzo in monete di rame",0);
   if(n!=null)await tell(i,"Prezzo scontato · "+n*8/10+" mr");
 },
 async prowess(i){
   const act=await choose(i,"Attacco da trasformare in colpo",values(i.owner.items).flatMap(f=>values(f.system.activities).filter(a=>a.type==="attack"&&a.rollDamage).map(a=>({a,label:f.name+" · "+a.name}))));
   if(act&&!i.cancelled())await act.a.rollDamage();
 },
 pole:i=>damage({...i,attackStat:"str",weaponAttack:true},"1d4+S","bludgeoning","melee",null,true),
 unarmed(i){
   const armed=values(i.owner.items).some(t=>t.system.equipped&&(t.type==="weapon"||t.system.type?.value==="shield"));
   return damage({...i,attackStat:"str",weaponAttack:true},armed?"1d6+S":"1d8+S","bludgeoning","melee",null,true);
 }
};
const program={actions,plan,setup(i){
 i.stats.M=i.abilityMod;
 if([49,64].includes(i.spec.row))i.weaponAttack=true;
 i.stats.V=Number(i.owner.system.abilities?.[i.spec.stat]?.value??10);
 i.rank=i.stats.L;
 if(i.spec.ability==="fixed14")i.dc=14;
 i.selected=i.targets;
 i.buff=(data,targets=false)=>each(targets?i:{...i,targets:[caster(i)]},t=>effect(i,t,data));
 i.effectState={talentItem:asItem(i).id,prepaid:!!completeCost(i.instance.activity)};
 return true;
}};
export async function runTalent(raw,create){
 const d=raw.rule.talent;
 let stat=talentAbility(raw.owner,raw.item,d);
 // For imported bonuses outside our choice effect ask which score was used,
 // without granting the score again or editing the original item.
 if(d.select&&!chosenScore(raw.item)&&(!d.ability||d.ability==="score")&&
   /\b(f|a|M|V|fearSplit|mythal|genie|mistEscape|grant)\b/.test(d.recipe??"")){
   const options=Object.fromEntries([...d.select.from].sort((a,b)=>Number(b===stat)-Number(a===stat)).map(key=>[key,abilities[key]]));
   stat=await pick(raw,"Caratteristica di riferimento · il punteggio resta invariato",options);
   if(!stat)return;
 }
 // A style acquired through Fighting Initiate shares the action provider.
 const style=configOf(raw.item).style;
 const extra=d.row===73?({interception:"Riduzione>reduce 1d10+B",protection:"Protezione>b 6 defence",unarmed:"Colpo>unarmed|Lotta>d 1d4 bludgeoning",two:"Seconda arma>b 6 offhand"})[style]:null;
 const recipe=extra?"Scegli stile>style|"+extra:d.recipe;
 return runFeatureProgram(raw,create,{...d,stat,recipe},program);
}
