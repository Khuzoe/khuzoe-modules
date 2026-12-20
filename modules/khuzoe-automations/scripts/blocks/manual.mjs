import {ref,calc,compile} from "./core.mjs";

const normalize=s=>String(s??"").toLowerCase().replace(/[^a-z0-9]/g,"");
const dice=/^(?:\d{1,3}d(?:4|6|8|10|12|20|100)|\d{1,4})(?:[+\-](?:\d{1,3}d(?:4|6|8|10|12|20|100)|\d{1,4}))*$/;
const ability=/^(?:str|dex|con|int|wis|cha)$/;
const cond=/^(?:blinded|charmed|deafened|frightened|grappled|incapacitated|invisible|paralyzed|petrified|poisoned|prone|restrained|stunned|unconscious)$/;
const damage=/^(?:acid|bludgeoning|cold|fire|force|lightning|necrotic|piercing|poison|psychic|radiant|slashing|thunder|healing|temphp)$/;

export function validAction(op) {
  if (!Array.isArray(op))return false;
  const [kind,a,b,c]=op;
  const safeNumber=n=>Number.isSafeInteger(n)&&n>=-100&&n<=10000;
  switch(kind) {
    case "attack":case "charges":case "ac":return safeNumber(a);
    case "save":return ability.test(a)&&(b===undefined||safeNumber(b));
    case "damage":return dice.test(a)&&damage.test(b);
    case "roll":return dice.test(a);
    case "skill":return /^(acr|ani|arc|ath|dec|his|ins|itm|inv|med|nat|prc|prf|per|rel|slt|ste|sur)$/.test(a);
    case "condition":return cond.test(a);
    case "trait":return ["di","dr","dv"].includes(a)?damage.test(b):a==="ci"&&cond.test(b);
    case "ability":return ability.test(a)&&safeNumber(b);
    case "check":return a==="spell";
    case "spell":return typeof a==="string"&&a.length<70&&normalize(a)!=="";
    case "healSpell":return [1,2].includes(a)&&[4,8].includes(b)&&[1,3].includes(c);
    default:return false;
  }
}


const i=k=>ref("input."+k),eq=(a,b)=>calc("eq",a,b);
const step=(op,args,as,when)=>({op,args,...(as?{as}:{}),...(when?{when}:{})});
const done=(value,when)=>step("return",{value},null,when);
const set=(key,value)=>step("set",{value},key);
const rule=(id,...steps)=>({id:"manual."+id,on:"manual.resolve",steps});
const kind=i("action.0"),yes=k=>eq(kind,k),pick=(c,a,b)=>calc("if",c,a,b);
const success=ref("result.success"),health=calc("includes",["damage","healSpell"],kind);
const half=calc("and",health,eq(i("success"),"half"));
export const rules=[
 rule("route",
   done("spell",yes("spell")),done("test",calc("includes",["skill","check"],kind)),
   done("charge",yes("charges")),done("roll",calc("includes",["attack","roll"],kind)),
   done("health",health),done("targets")),
 rule("binding",done(null,calc("and",i("nativeDamage"),health)),done("roll",yes("roll")),
   done("condition",yes("condition")),done("heal",calc("or",yes("healSpell"),calc("includes",["healing","temphp"],i("action.2")))),done("damage")),
 rule("heal",done({count:calc("mul",i("dice"),calc("add",1,calc("max",0,calc("sub",i("slot"),i("base"))))),faces:i("faces"),bonus:i("mod")})),
 rule("recipient",
   step("save.roll",{ability:i("ability"),dc:i("dc")},"result",i("ability")),
   done("annullato",calc("and",i("ability"),calc("not",ref("result")))),
   done(pick(success,"superato","fallito"),yes("save")),
   done("evitato",calc("and",success,calc("not",half))),
   set("amount",pick(success,calc("floor",calc("div",i("total"),2)),i("total"))),
   step("health.apply",{amount:ref("amount"),type:pick(yes("healSpell"),"healing",i("action.2"))},null,
     calc("and",health,calc("gt",ref("amount"),0))),
   done("risolto",health),step("effect.apply",{action:i("action")}),done("applicato"))
];
export const plans=compile(rules);
export const linkable=op=>validAction(op)&&["damage","healSpell","condition","roll"].includes(op[0]);
export function bindingRoute(action,nativeDamage=false){
 if(!linkable(action))throw Error("Collegamento non valido");
 return plans.runSync("manual.binding",{action,nativeDamage});
}
export function healingFormula([,dice,faces,base],slot,mod){
  if(!Number.isInteger(slot)||slot<1||slot>9||!Number.isInteger(mod)||Math.abs(mod)>100)throw Error("Controlla slot e modificatore");
  const {count:n}=plans.runSync("manual.heal",{dice,faces,base,slot,mod});
  return n+"d"+faces+(mod<0?"":"+")+mod;
}

