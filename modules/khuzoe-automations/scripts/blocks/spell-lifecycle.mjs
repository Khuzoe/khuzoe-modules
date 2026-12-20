import {ref,calc} from "./core.mjs";

const i=k=>ref("input."+k),value=(k,fallback=0)=>calc("coalesce",i(k),fallback);
const step=(op,args={},as,when)=>({op,args,...(as?{as}:{}),...(when?{when}:{})});
const set=(key,v)=>step("set",{value:v},key),guard=test=>step("guard",{test}),done=v=>step("return",{value:v});
const eq=(a,b)=>calc("eq",a,b),and=(...x)=>calc("and",...x),or=(...x)=>calc("or",...x),not=x=>calc("not",x);
const lte=(a,b)=>calc("lte",a,b),gte=(a,b)=>calc("gte",a,b),gt=(a,b)=>calc("gt",a,b);
const plus=(...args)=>calc("add",...args),minus=(a,b)=>calc("sub",a,b),times=(a,b)=>calc("mul",a,b);
const pick=(test,a,b)=>calc("if",test,a,b),positive=x=>gt(x,0);
const remove=(when,group="source")=>step("effect.remove",{group},null,when);
const save=ability=>step("save.roll",{ability,dc:i("dc"),magic:true},"saved");
const roll=(n,faces,type,when,ability)=>step("roll.resolve",{damage:[[n,faces,type]],...(ability?{save:ability,half:true}:{})},null,when);
const short=(status,when)=>step("effect.apply",{suffix:"-round",seconds:6,statuses:[status],expiry:["turnEnd"]},null,when);
const d=(formula,label,key,when)=>step("dice.roll",{formula,label},key,when);
const saved=ref("saved"),r=ref("roll"),level=value("level");
const ticks=new Map();
export const rules=[];
function add(name,on,...steps){rules.push({id:"spell."+name,on,steps});}
function tick(name,phase,...steps){
 const id="tick."+name;
 ticks.set(name,{id:"spell."+id,phase});
 add(id,"turn."+phase,...steps);
}
export function tickId(name,phase){
 const rule=ticks.get(name);
 if(rule&&rule.phase===phase)return rule.id;
}
tick("charge","end",step("effect.update",{elapsed:plus(value("elapsed"),1)}));
tick("regenerate","start",step("healing.grant",{amount:1}));
tick("vines","start",roll(calc("max",1,level),6,"piercing"));
tick("blink","end",d("1d20","Intermittenza","roll"),guard(gte(r,11)),
 step("effect.apply",{suffix:"-ethereal",seconds:6,label:"Piano etereo",expiry:["turnStart"]}));
const directions=["N","NE","E","SE","S","SO","O","NO"];
tick("confusion","start",d("1d10","Confusione","roll"),d("1d8","Direzione","direction",eq(r,1)),
 step("notice.show",{text:pick(eq(r,1),directions.reduceRight((out,dir,j)=>
   pick(eq(ref("direction"),j+1),"Movimento verso "+dir,out),"Movimento casuale"),
   pick(lte(r,6),"Fermo, nessuna azione",pick(lte(r,8),"Attacco in mischia casuale","Turno normale")))}));
const tele=and(gt(r,5),lte(r,8));
tick("reality","start",d("1d10","Frattura","roll"),
 roll(6,12,"psychic",lte(r,2)),short("stunned",lte(r,2)),
 roll(8,12,"force",and(gt(r,2),lte(r,5)),"dex"),
 roll(10,12,"force",tele),step("condition.apply",{status:"prone"},null,tele),
 step("notice.show",{text:"Scegli una destinazione per il teletrasporto."},null,tele),
 roll(10,12,"cold",gt(r,8)),short("blinded",gt(r,8)));
for(const [id,ability,faces,type] of [["immolation","dex",6,"fire"],["weird","wis",10,"psychic"]])
 tick(id,"end",save(ability),remove(saved),roll(4,faces,type,eq(saved,false)));
for(const [id,effect] of [
 ["stone",{suffix:"-stone",statuses:["petrified"],seconds:0,concentration:true,label:"Pietrificato · verifica permanenza alla scadenza"}],
 ["disease",{suffix:"-disease",label:i("name"),seconds:604800,statuses:["poisoned"]}]
]){
 const update=pick(saved,{success:ref("count")},{failure:ref("count")});
 tick(id,"end",save("con"),guard(not(eq(saved,null))),
   set("count",plus(1,pick(saved,value("success"),value("failure")))),
   step("effect.update",{values:update},null,lte(ref("count"),2)),guard(gte(ref("count"),3)),
   step("effect.apply",effect,null,not(saved)),remove());
}
add("linked","damage.after",guard(and(positive(i("loss")),not(i("same")))),
 step("damage.pure",{amount:i("loss")},null,i("owner")),
 step("notice.show",{private:true,amount:i("loss"),text:"Riporta {amount} PF di danno anche sul bersaglio collegato."},null,not(i("owner"))));
add("retaliate","attack.hit",
 guard(and(not(i("aborted")),eq(i("range"),"melee"))),
 step("turn.claim",{},"first"),guard(ref("first")),
 step("roll.resolve",{damage:[[2,4,"necrotic",1]]}));
add("after-cast","activity.after",
 guard(not(i("same"))),
 set("spell",and(i("onSpell"),i("cast"),positive(level))),
 set("weapon",and(i("next"),i("weapon"),positive(i("hits")))),
 guard(or(ref("spell"),ref("weapon"))),
 done(pick(ref("spell"),{spend:level},{targets:1,index:0})));
add("discharge","action.complete",guard(i("completed")),remove(),remove(null,"actions"));
add("temp-bound","hp.changed",guard(eq(i("temporary"),0)),remove());
add("recovery","rest.complete",guard(and(i("longRest"),positive(i("recovery")))),
 set("left",minus(i("recovery"),1)),remove(eq(ref("left"),0)),
 step("effect.update",{recovery:ref("left"),penalty:minus(0,ref("left"))},null,positive(ref("left"))));

// Native roll adapters report what has already been resolved. Never retry a
// native damage workflow or ask to spend a second slot on supplemental dice.
add("cast.route","roll.before",
 set("hasSave",and(i("save"),i("nativeSave"))),set("hasAttack",and(i("attack"),i("nativeAttack"))),
 set("hasDamage",or(i("rolled"),i("parts"))),
 set("native",and(not(i("follow")),or(ref("hasSave"),ref("hasAttack"),ref("hasDamage")))),
 set("extra",and(ref("native"),not(ref("hasDamage")),i("damage"))),
 done({native:ref("native"),extra:ref("extra"),notifyHalf:and(ref("extra"),ref("hasSave"),i("half")),
   group:pick(i("save"),"failedSaves",pick(i("attack"),"hitTargets","targets"))}));
add("growth","spell.prepare",
 done(pick(positive(value("base")),calc("max",0,minus(level,value("base"))),
   plus(...[5,11,17].map(n=>pick(gte(value("rank"),n),1,0))))));
add("part","damage.prepare",
 done(plus(i("count"),pick(i("stepped"),calc("floor",calc("div",i("growth"),2)),times(i("step"),i("growth"))))));
add("pool","target.select",
 guard(and(positive(i("hp")),lte(i("hp"),i("budget")),not(i("unconscious")))),
 guard(not(pick(i("sleep"),or(i("undead"),i("immuneCharm"),i("immuneSleep")),or(i("blind"),i("immuneBlind"))))),
 done({remaining:minus(i("budget"),i("hp"))}));
add("share","health.distribute",
 set("base",calc("floor",calc("div",i("points"),i("count")))),
 set("extra",minus(i("points"),times(ref("base"),i("count")))),
 done(plus(ref("base"),pick(gt(ref("extra"),i("index")),1,0))));
add("leech","damage.after",set("amount",calc("floor",times(i("loss"),i("fraction")))),
 guard(positive(ref("amount"))),step("healing.grant",{amount:ref("amount")}));
add("explode","damage.after",set("count",calc("min",i("limit"),i("matches"))),
 done({number:ref("count"),limit:minus(i("limit"),ref("count"))}));
add("cap","damage.before",
 step("damage.calculate",{type:i("type"),value:pick(i("failed"),i("amount"),calc("floor",calc("div",i("amount"),2)))},"loss"),
 guard(and(positive(ref("loss")),gte(i("hp"),i("minimum")))),
 set("absorbed",calc("min",ref("loss"),i("temporary"))),
 set("actual",calc("min",minus(ref("loss"),ref("absorbed")),minus(i("hp"),i("minimum")))),
 set("total",plus(ref("actual"),ref("absorbed"))),guard(positive(ref("total"))),
 step("damage.pure",{amount:ref("total"),hp:minus(i("hp"),ref("actual")),temporary:minus(i("temporary"),ref("absorbed"))}),
 step("effect.apply",{seconds:i("duration"),label:"Massimo ridotto",changes:[["maximum",minus(0,ref("actual"))]]},null,
   and(i("failed"),positive(ref("actual")),i("duration"))));

add("hit-dice","healing.select",
 guard(and(positive(i("count")),lte(i("count"),i("maximum")))),
 step("resource.spend",{amount:i("count")}),
 step("dice.roll",{formula:i("formula"),label:"Dadi vita"},"amount"),
 guard(positive(ref("amount"))),step("healing.grant",{amount:ref("amount")}));
add("grant","healing.distribute",
 guard(positive(i("amount"))),
 step("healing.grant",{amount:i("amount"),type:pick(eq(i("type"),"temphp"),"temphp","healing")}),
 step("condition.clear",{statuses:i("clear"),all:true},null,positive(calc("length",i("clear")))));
add("relocate","movement.prepare",
 done({slide:and(i("native"),positive(i("feet")),not(i("self"))),caster:or(i("self"),not(i("count")))}));
export function spellLifecycleIds(s){
 const ids=new Set();
 for(const x of [s,...s.options??[],...s.commands??[]]){
   if(x.cast||x.optionalSave)ids.add("spell.cast.route");
   if(x.cast||x.commands||x.heal||x.area||x.roll||x.tick||x.retaliate||x.mechanic)ids.add("spell.growth");
   if(x.cast?.damage||x.roll?.damage||x.tick||x.retaliate||x.area?.roll?.damage||x.mechanic)ids.add("spell.part");
   if(ticks.has(x.tick))ids.add(ticks.get(x.tick).id);
   if(x.next||x.onSpell)ids.add("spell.after-cast");
   if(x.mechanic==="divide")ids.add("spell.grant");
   if(x.onSpell||x.mechanic==="hitDice")ids.add("spell.hit-dice");
   if(x.move||["move","pull","lift"].includes(x.mechanic))ids.add("spell.relocate");
   if(x.next)ids.add("spell.discharge");
   if(x.tempBound)ids.add("spell.temp-bound");
   if(x.retaliate)ids.add("spell.retaliate");
   const key={divide:"share",tether:"linked",pool:"pool",drain:"leech",harm:"cap",revive:"recovery",burst:"explode"}[x.mechanic];
   if(key)ids.add("spell."+key);
 }
 return [...ids];
}
