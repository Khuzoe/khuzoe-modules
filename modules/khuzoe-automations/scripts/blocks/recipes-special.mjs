// These builders expand to JSON, including the programs executed once per
// recipient. Hosts iterate native targets without passing documents to a rule.
import {calc,ref} from "./core.mjs";

export function additional({operation:o,guard,done,eq,has,not,both,any,iff,add,sub,mul,rolled,flags}){
 const source=name=>ref("input."+name);
 const save=ref("saved"),dc=source("dc");
 const stat=(key,as)=>o("stat.read",{key},as);
 const active=test=>o("guard",{test,otherwise:true});
 const set=(as,value)=>o("set",{value},as);
 const apply=(duration,tags,self=false,when)=>o("effect.grant",{duration,tags,self},null,when);
 const every=(program,input={},serial=false,when)=>o("recipient.run",{program:"recipe."+program,input,serial},null,when);
 const request=(label,minimum,as,start=minimum,when)=>o("number.request",{label,minimum,start},as,when);
 const recipient=(id,...steps)=>({id:"recipe."+id,on:"recipe.recipient",steps:[...steps,done]});
 const social=source("social");
 const subrules=[
   recipient("contest",
     o("skill.check",{skill:iff(social,"ins","dec"),manual:true},"opposed"),
     guard(both(has(ref("opposed")),calc("gt",source("total"),ref("opposed")))),
     o("choice.one",{label:"Esito",choices:["charmed","challenge"]},"chosen",social),
     set("tag",iff(social,ref("chosen"),"insight")),guard(ref("tag")),
     apply(60,[[ref("tag")]])),
   recipient("survive",
     o("save.check",{ability:"cha",dc},"saved"),guard(save),
     o("hp.confirmSet",{value:source("value"),payment:{pool:"self",amount:1}})),
   recipient("palm",
     o("save.check",{ability:"con",dc},"saved"),guard(has(save)),
     o("damage.deal",{formula:"10d10",type:"necrotic"},null,save),
     o("hp.confirmSet",{value:0},null,not(save)),
     o("effect.remove",{tag:"palm",creator:true})),
   recipient("dispel",
     o("effect.select",{transfer:false,origin:true},"selected"),guard(ref("selected")),
     o("effect.confirm",{},"accepted"),guard(ref("accepted")),o("effect.discard")),
   recipient("fear",
     o("save.check",{ability:"wis",magic:true},"saved"),
     o("save.unresolved",{},null,not(has(save))),guard(has(save)),
     apply(6,iff(save,[["disadv"],["nextattack"]],[["frightened"]]))),
   recipient("medic",
     o("target.read",{key:"hitDice"},"hd"),o("dice.roll",{count:1,sides:6,bonus:add(4,ref("hd"))},"rolled"),
     o("hp.give",{type:"healing",amount:ref("rolled")})),
   recipient("refresh",
     o("target.read",{key:"exhaustion"},"level"),
     o("attribute.set",{key:"exhaustion",value:sub(ref("level"),1)},null,calc("gt",ref("level"),0)),
     o("hp.give",{type:"temphp",amount:source("value")})),
   recipient("stand",
     o("target.read",{key:"maxHp"},"hp"),
     o("hp.confirmSet",{value:add(1,calc("floor",calc("div",ref("hp"),2)))},"changed"),
     o("return",{value:ref("changed")}))
 ];
 const contest=social=>(x,y,z,w,n)=>[
   o("skill.check",{self:true,skill:social?"per":"ins"},"total"+n),
   every("contest",{social,total:ref("total"+n)},true,has(ref("total"+n)))
 ];
 const counted=(key,program,input={})=>o("resource.counted",{key,period:"lr",maximum:1,program,input});
 const dose=spend=>[o("resource.lock",{key:"talentDoses",program:"recipe.doses",input:{spend}})];
 subrules.push(
   recipient("doses",
     o("choice.read",{key:"doses"},"doses"),
     o("message.send",{text:"Nessuna dose registrata. Prosegui liberamente.",private:true},null,both(source("spend"),not(ref("doses")))),
     active(any(not(source("spend")),ref("doses"))),
     stat("B","prof"),set("stock",iff(source("spend"),sub(ref("doses"),1),add(ref("doses"),ref("prof")))),
     flags("doses",ref("stock")),o("counter.report",{remaining:ref("stock"),spent:source("spend")})),
   recipient("light",apply(3600,[["light",20,40],["sunlight"]])),
   recipient("lastStand",
     o("recipient.run",{program:"recipe.stand",input:{},serial:true},"done"),
     o("return",{value:ref("done")})),
   recipient("chromatic",o("effect.weapons",{element:source("element"),duration:60,tags:[["chromatic"]]}))
 );
 const commands={
   meta:()=>[
     o("choice.key",{label:"Metamagia",options:{transmute:"Trasmutato",distant:"Distante",extend:"Esteso",subtle:"Celato",
       quick:"Rapido",careful:"Preciso",empower:"Potente",heighten:"Intensificato",twin:"Raddoppiato",seeking:"Cercatore"}},"kind"),
     active(ref("kind")),
     o("choice.one",{label:"Costo in punti",choices:[1,2,3,4,5,6,7,8,9]},"twin",eq(ref("kind"),"twin")),
     active(any(not(eq(ref("kind"),"twin")),ref("twin"))),
     o("choice.one",{label:"Tipo",choices:["acid","cold","fire","lightning","poison","thunder"]},"type",eq(ref("kind"),"transmute")),
     active(any(not(eq(ref("kind"),"transmute")),ref("type"))),
     o("class.evaluate",{program:"class.metaCost",kind:ref("kind"),twin:ref("twin")},"cost"),
     o("turn.claim",{key:"freeTurn"},null,ref("cost.free")),
     o("resource.pay",{pool:"self",amount:ref("cost.cost")},"paid",not(ref("cost.free"))),
     active(any(ref("cost.free"),ref("paid"))),
     o("target.identifiers",{},"selected",eq(ref("kind"),"careful")),
     o("spell.modify",{kind:ref("kind"),seconds:60,damageType:ref("type"),selected:calc("coalesce",ref("selected"),[])},null,ref("cost.next")),
     o("message.send",{text:"Seleziona insieme tutti i destinatari del prossimo lancio."},null,eq(ref("kind"),"twin")),
     o("save.reportCount",{amount:calc("length",ref("selected"))},null,eq(ref("kind"),"careful")),
     active(not(ref("cost.next"))),
     o("effect.prepare",{seconds:60,changes:[["penalty","ability.save.all"]],expiry:["isSave"]},null,eq(ref("kind"),"heighten")),
     active(not(eq(ref("kind"),"heighten"))),
     o("dice.choose",{sides:[4,6,8,10,12]},"die",eq(ref("kind"),"empower")),
     o("dice.roll",{count:1,sides:ref("die")},null,ref("die")),
     o("resource.report",{kind:ref("kind"),cost:iff(ref("cost.free"),0,ref("cost.cost"))},null,not(ref("die")))],
   dose:()=>dose(true),doses:()=>dose(false),
   shieldSave:()=>[o("armor.read",{type:"shield"},"ac"),apply(6,[["save","dex",add(ref("ac.base"),ref("ac.bonus"))],["nextsave"]])],
   sunlight:()=>[counted("sunlight","recipe.light")],
   lastStand:()=>[counted("stand","recipe.lastStand")],
   infuse:()=>[
     o("choice.one",{label:"Infusione",choices:["acid","cold","fire","lightning","poison"]},"element"),
     active(ref("element")),o("item.selectEach",{type:"weapon"},"weapons"),
     o("message.send",{text:"Nessun oggetto selezionato.",private:true},null,not(ref("weapons"))),active(ref("weapons")),
     counted("infusion","recipe.chromatic",{element:ref("element")})],
   prowess:()=>[o("activity.pick",{type:"attack",damage:true},"chosen"),o("activity.rollDamage",{},null,ref("chosen"))],
   storeCard:()=>[
     o("item.select",{types:["spell"],minimum:1,label:"Imprimi una magia",clear:false},"card"),active(ref("card")),
     o("time.now",{},"now"),flags("card",{id:ref("card.id"),until:add(ref("now"),28800)}),
     o("card.report",{spell:ref("card.name"),hours:8})],
   invocation:()=>[
     o("feature.pick",{subtype:"eldritchInvocation"},"feature"),
     o("message.send",{text:"Aggiungi una supplica alla scheda per associarla.",private:true},null,not(ref("feature"))),
     active(ref("feature")),o("feature.import",{uuid:ref("feature.uuid")},"imported",not(ref("feature.id"))),
     set("identifier",calc("coalesce",ref("feature.id"),ref("imported"))),flags("invocation",ref("identifier"),ref("identifier"))],
   shadowRoll:()=>[
     rolled("1d8","n"),o("dice.roll",{formula:"1d4"},"direction",eq(ref("n"),1)),
     o("movement.direction",{index:sub(ref("direction"),1),directions:["nord","est","sud","ovest"]},null,ref("direction")),
     o("message.send",{text:"Solo un attacco in mischia contro un bersaglio casuale a portata, se presente."},null,
       both(calc("gt",ref("n"),1),calc("lte",ref("n"),6))),
     o("condition.apply",{condition:"prone"},null,calc("gt",ref("n"),6))],
   involuntary:()=>[
     o("resource.read",{key:"spellalterself"},"spent"),
     apply(6,[["stunned"]],false,ref("spent")),
     o("activity.prepare",{kind:"freecast"},"prepared",not(ref("spent"))),
     o("program.run",{program:"recipe.op.freecast",input:{}},null,ref("prepared"))],
   shareInitiative:()=>[
     o("owner.read",{key:"inspiration"},"inspiration"),
     o("choice.one",{label:iff(ref("inspiration"),"Spendi Ispirazione eroica","Nessuna Ispirazione eroica in scheda"),choices:["Concedi vantaggio all’iniziativa"]},"accept"),
     active(ref("accept")),o("flow.active",{},"ready"),active(ref("ready")),
     o("owner.consume",{key:"inspiration"},null,ref("inspiration")),
     o("effect.grant",{includeSelf:true,duration:60,tags:[["initadv"],["nextinit"]]})],
   sunGroup:()=>[
     o("target.identifiers",{},"party"),o("effect.find",{tag:"daylight",self:true},"existing"),
     o("effect.update",{state:{party:ref("party")}},null,ref("existing")),
     o("effect.grant",{self:true,state:{party:ref("party")},duration:3600,tags:[["light",30,60],["daylight"]]},null,not(ref("existing")))],
   plane:()=>[
     o("choice.key",{label:"Piano e resistenza",options:{poison:"Caos · Illusione Minore",necrotic:"Male · Tocco Gelido",radiant:"Bene · Fiamma Sacra",force:"Legge · Guida",psychic:"Terre Esterne · Mano Magica"}},"type"),
     active(ref("type")),flags("affinity",[ref("type")]),
     o("spell.filter",{key:ref("type"),options:{poison:"minor illusion",necrotic:"chill touch",radiant:"sacred flame",force:"guidance",psychic:"mage hand"}}),
     o("program.run",{program:"recipe.op.grant",input:{}})],
   social:contest(true),insight:contest(false),
   survive:()=>[
     stat("source","source"),stat("number","n"),stat("L","level"),stat("H","charisma"),
     every("survive",{dc:add(5,ref("n")),value:iff(eq(ref("source"),1270),add(ref("level"),ref("charisma")),1)})],
   palm:()=>[stat("dc","dc"),every("palm",{dc:ref("dc")})],
   dispel:()=>[every("dispel")],
   fearSplit:()=>[every("fear")],
   medic:()=>[every("medic")],
   refresh:()=>[stat("B","prof"),stat("M","mod"),every("refresh",{value:add(ref("prof"),ref("mod"))})],
   dictate:()=>[
     request("CD del tiro",1,"dc",10),active(ref("dc")),
     request("Modificatore",-100,"mod",0),active(has(ref("mod"))),
     set("need",sub(ref("dc"),ref("mod"))),o("roll.threshold",{success:ref("need"),failure:sub(ref("need"),1)})],
   flourish:mode=>[
     rolled("1dJ","die"),o("choice.one",{label:"Tipo di danno",choices:["bludgeoning","piercing","slashing"]},"type"),
     active(ref("type")),o("damage.deal",{formula:ref("die"),type:ref("type")}),
     apply(6,[["ac",ref("die")]],true,eq(mode,"defense")),
     o("movement.report",{feet:add(5,ref("die"))},null,eq(mode,"mobile"))],
   harvest:()=>[
     request("Livello dell’incantesimo",1,"level"),active(ref("level")),
     o("choice.one",{label:"Scuola",choices:["Necromanzia","Altra"]},"school"),
     o("hp.grant",{formula:mul(ref("level"),iff(eq(ref("school"),"Necromanzia"),3,2)),type:"healing"},null,ref("school"))],
   overchannel:()=>[
     o("counter.read",{key:"overchannel"},"uses"),
     set("next",add(ref("uses"),1)),request("Livello della magia per il contraccolpo",1,"level",1,ref("uses")),
     active(any(not(ref("uses")),ref("level"))),
     o("choice.one",{label:"Applica il contraccolpo necrotico?",choices:["Conferma"]},"accept",ref("uses")),
     o("damage.deal",{self:true,count:mul(ref("level"),ref("next")),sides:12,type:"necrotic"},null,ref("accept")),
     flags("overchannel",ref("next")),apply(60,[["maximize","all"]])],
   secondturn:()=>[
     o("initiative.read",{},"init"),o("initiative.report",{round:1,value:sub(ref("init"),10)},null,has(ref("init"))),
     apply(6,[["extraTurn"]])],
   portent:()=>[
     o("pool.read",{key:"portent"},"old"),
     o("pool.pick",{label:"Presagi",values:ref("old")},"choice"),active(ref("choice")),
     o("pool.consume",{key:"portent",values:ref("old"),index:ref("choice.index")},"used",not(ref("choice.roll"))),
     o("roll.override",{value:ref("used")},null,has(ref("used"))),active(ref("choice.roll")),
     o("choice.one",{label:"Sostituisci i presagi rimasti",choices:["Conferma"]},"confirmed",calc("length",ref("old"))),
     active(any(not(calc("length",ref("old"))),ref("confirmed"))),
     o("feature.has",{any:[337,1049]},"extra"),rolled("1d20","first","Presagio"),rolled("1d20","second","Presagio"),
     o("dice.roll",{formula:"1d20",label:"Presagio"},"third",ref("extra")),
     flags("portent",iff(ref("extra"),[ref("first"),ref("second"),ref("third")],[ref("first"),ref("second")]))]
 };
 return {commands,subrules};
}
