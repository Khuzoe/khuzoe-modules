import {calc,compile,ref} from "./core.mjs";

const i=key=>ref("input."+key),eq=(a,b)=>calc("eq",a,b);
const all=(...xs)=>calc("and",...xs),any=(...xs)=>calc("or",...xs),not=v=>calc("not",v);
const end=(value,when)=>({op:"return",args:{value},...(when?{when}:{})});
const value=(id,on,v)=>({id,on,steps:[end(v)]});
const melee=eq(i("mode"),"melee"),weapon=eq(i("type"),"weapon");
const attack=eq(i("activity"),"attack");
const template={base:"shortsword",category:"martialM",traits:["mgc","fin","lgt"],bonus:2,
  damage:{count:1,sides:6,type:"piercing"},attack:{mode:"melee",kind:"weapon",includeBase:true,slot:false}};

// An imported placeholder can be completed in memory. An authored attack or
// damage specification takes precedence, including a custom formula.
export const rules=[
  {id:"equipment.profile",on:"item.inspect",steps:[
    end("missingWeapon",all(weapon,eq(i("identifier"),"ago-nevra-gil"))),
    end("spellAttack",all(eq(i("type"),"spell"),eq(i("identifier"),"spiritual-weapon"),not(eq(i("edition"),2024)))),
    end(null)
  ]},
  value("equipment.weapon","item.supply",calc("if",all(
    eq(i("profile"),"missingWeapon"),i("emptyAttack"),eq(i("bonus"),0),
    not(any(i("base"),i("count"),i("sides"),i("custom")))),template,null)),
  value("equipment.spell","item.merge",calc("if",all(
    eq(i("profile"),"spellAttack"),eq(i("activity"),"utility"),i("strike"),not(i("damage")),not(eq(i("slot"),false))),
    {mode:"melee",kind:"spell",includeBase:false},null)),
  value("attack.cantrip","attack.prepare",calc("if",eq(i("targets"),1),{
    extra:calc("if",calc("gt",i("dice"),0),{count:i("dice"),sides:8,type:i("damageType")},null),
    consume:{usage:false,resources:false,slot:false,action:false},damage:"onHit"
  },null)),
  value("attack.weapon","weapon.inspect",all(weapon,any(i("replacement"),calc("includes",i("modes"),"melee")))),
  value("attack.melee","attack.inspect",all(attack,any(melee,all(not(i("mode")),eq(i("prepared"),"melee")))))
];
export const plans=compile(rules);
const weaponRules=["attack.cantrip","attack.weapon","attack.melee","equipment.profile","equipment.weapon"];
export const links={
 "spell.2014.booming-blade":weaponRules,"spell.2014.green-flame-blade":weaponRules,
 "spell.2014.spiritual-weapon":["equipment.profile","equipment.spell"]
};
