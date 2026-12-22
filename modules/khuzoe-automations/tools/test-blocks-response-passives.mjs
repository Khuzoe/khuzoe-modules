// Replay every public root of all 35 non-activated talents from exported JSON.
// No actor documents, game globals, Foundry hooks or seeded world are required.
import assert from "node:assert/strict";
import {coverage} from "./blocks-coverage.mjs";
import {exportRules} from "../scripts/blocks/index.mjs";
import {compile} from "../scripts/blocks/core.mjs";

const rows=coverage().talents.filter(t=>!t.recipe);
assert.equal(rows.length,35);
const names=[...new Set(rows.flatMap(r=>r.roots))];
const plans=compile(JSON.parse(JSON.stringify(exportRules(names))));
const expected={
  8:"armor.bonus",10:"ability.str.1",18:"initiative.5",24:"ability.con.1",28:"ability.str.1",
  30:"ability.int.1",31:"abilityChoice",36:"armor.bonus",37:"walk.10",38:"abilityChoice",
  40:"passive.prc.5",42:"abilityChoice",50:"perLevel.2",68:"abilityChoice",80:"ability.dex.1",
  81:"trait.dr.cold",94:"abilityChoice",114:"archery",115:"defense",116:"dueling",117:"great",
  120:"thrown",128:"abilityChoice",136:"abilityChoice",138:"abilityChoice",144:"abilityChoice",
  148:"blind",167:"abilityChoice",215:"abilityChoice",217:"abilityChoice",228:"trait.dr.lightning",
  231:"ability.dex.1",243:"abilityChoice",245:"abilityChoice",249:"abilityChoice"
};
const grants={8:["armor.bonus",1],28:["armorProf","hvy"],31:["armorProf","lgt"],36:["armor.bonus",1],
  38:["armorProf","med"],80:["weaponProf","firearm"],94:["armor.bonus",1],115:["armor.bonus",1],
  128:["walk",10],138:["truesight",60],144:["hp.increase",40],148:["blindsight",10],
  167:["weaponProf","mar"],217:["dr","acid"],228:["di","thunder"]};
const visited=new Set();
for(const row of rows){
  const n=Number(row.source.split(".")[1]),seen=new Set(),results=[],writes=[],talents=[n];
  assert(Object.hasOwn(expected,n),row.source);
  const mark=id=>{assert(row.roots.includes(id),row.source+" / "+id);seen.add(id);visited.add(id);};
  const run=(id,input={},ports={})=>{mark(id);return plans.runSync(id,input,ports);};
  const check=(id,input,expected)=>assert.deepEqual(run(id,input),expected,row.source+" / "+id);
  if(row.roots.includes("sheet.talent."+n)){
    run("sheet.talent."+n,{},{
      "sheet.bonus":({stat,subject,amount})=>results.push([stat,subject,amount].filter(x=>x!=null).join(".")),
      "sheet.abilityChoice":({from,save,limit})=>{
        assert(from.length>0&&[20,30].includes(limit));assert.equal(save,n===42);
        results.push("abilityChoice");
      }
    });
    if(n===40)assert(results.includes("passive.inv.5"));
    if(n===81)assert(results.includes("trait.dr.poison"));
    if(n===228)assert(results.includes("trait.dr.thunder"));
  }
  const input={armorMode:"default",dex:3,walking:true};
  if(n===8){
    input.weapons=run("response.paired",{weapons:[{melee:true},{melee:false},{melee:true,two:true},{melee:true}]});
    assert.equal(input.weapons,2);
  }
  if(n===36){
    input.dexCap=run("response.armorCap",{equipment:[{type:"shield"},{type:"medium",dex:2}]}).dex;
    assert.equal(input.dexCap,2);
  }
  if(n===94){
    input.doubleBlade=run("response.doubleBlade",{names:["doublebladedscimitar"]});
    check("response.doubleBlade",{names:["longsword"]},false);
  }
  if(n===217||n===228){
    input.bloodied=run("response.bloodied",{hp:20,maximum:40});
    check("response.bloodied",{hp:21,maximum:40},false);
  }
  if(row.roots.includes("response.styles")){
    const styles=run("response.styles",{talents}).filter(Boolean);
    assert.deepEqual(styles,[expected[n]]);
    results.push(...styles);
    check("progress.style",{class:"archery",subclass:"defense"},{class:true,subclass:true});
    if(n===115||n===148){
      run("progress.styleGrants",{styles},{"trait.toggle":({tag,enabled})=>{if(enabled)results.push(tag);}});
      assert(results.includes(n===115?"defense":"blind:10"));
    }
    if(n===115)input.bare=run("progress.armor",{armor:["medium"]}).bare;
  }
  for(const id of row.roots.filter(id=>id.startsWith("grant."))){
    const ports=Object.fromEntries(plans.describe(id).ports.map(op=>[op,args=>{
      results.push(op);
      writes.push([args.key??op,args.value??args.amount??args.feet]);
    }]));
    run(id,input,ports);
  }
  if(grants[n])assert(writes.some(pair=>pair.join(".")===grants[n].join(".")),row.source);
  if(n===38)assert(writes.some(([key,val])=>key==="armorProf"&&val==="shl"));
  if(n===217)assert(!writes.some(([,val])=>val==="force"));
  if(n===228)assert(writes.some(([k,v])=>k==="di"&&v==="lightning"));
  assert(results.includes(expected[n]),row.source+" expected "+expected[n]);
  const flags=seen.has("response.features")||!row.roots.includes("response.features")?{}:run("response.features",{talents});
  if(n===10){
    assert(flags.armor);
    const budget=run("talentRoll.armor",{heavy:true,spell:false});
    assert.equal(budget,3);
    check("talentRoll.physical",{budget,type:"slashing",amount:9,magical:false},3);
    check("talentRoll.physical",{budget,type:"slashing",amount:9,magical:true},0);
  }
  if(n===24||n===215){
    const heal=run("talentRoll.hitDie",{...flags,constitution:3});
    assert.equal(heal.minimumTotal,n===24?6:0);
    assert.equal(heal.maximize,n===215);
  }
  if(n===68||n===114||n===128){
    const attack=run("talentRoll.attack",{...flags,ability:"dex",opportunity:true,archery:n===114,rangedWeapon:true});
    assert.equal(attack.accuracy,n===68);
    assert.equal(attack.disadvantage,n===128);
    assert.equal(attack.bonus,n===114?2:0);
  }
  if(n===80||n===231){
    const params={...flags,cause:n===80?"nearbyfoe":"longrange",throwable:true};
    check("talentRoll.range",{...params,count:1},true);
    check("talentRoll.range",{...params,count:2},false);
  }
  if(n===81||n===228){
    const save=run("talentRoll.save",{...flags,poisoned:true,lightning:true});
    assert.deepEqual(save,{advantage:n===81,disadvantage:n===228});
  }
  if(n===94){
    assert(flags.finesse);
    check("talentRoll.finesse",{doubleBlade:true,ability:"str",dex:4,str:1},3);
  }
  if([116,117,120].includes(n)){
    const damage=run("talentRoll.weapon",{...flags,melee:n!==120,two:n===117,throwable:true,weapons:1,[expected[n]]:true});
    assert.equal(damage.bonus,n===117?0:2);
    assert.equal(damage.minimum,n===117?3:0);
  }
  if(n===136){
    const slot={spell:true,slot:true,consume:true,free:false,known:true,rank:3,before:2,after:1};
    check("response.debit",slot,true);
    for(const bad of [{rank:5},{free:true},{after:0},{consume:false}])check("response.debit",{...slot,...bad},false);
    check("response.receipt",{debits:1},true);check("response.receipt",{debits:2},false);
    const id="talentRoll.recall";mark(id);
    let restored=0;
    await plans.run(id,{debited:true,current:true,rank:3},{"dice.roll":()=>3,
      "slot.restore":({amount})=>!!(restored+=amount),"slot.report":()=>{}});
    assert.equal(restored,1);
  }
  if(n===144||n===215){
    const args={...flags,eligible:true,type:n===144?"healing":"temphp",constitution:3};
    check("talentRoll.restore",args,n===144?3:5);
    if(n===144){
      check("talentRoll.restore",{...args,used:true},0);
      check("response.trackHealing",{enabled:flags.fortitude,turn:true,gain:true,constitution:3},true);
      check("response.confirmHealing",{sameActor:true,sameTurn:true,gain:true},"fortitude");
    }
  }
  if([243,245,249].includes(n)){
    const [base,spell,skill]=({243:[195,"curewounds","med"],245:[197,"magicweapon","arc"],249:[201,"invisibility","ste"]})[n];
    const marks=run("response.marks",{talents:[n,base]}).filter(Boolean);
    assert.deepEqual(marks,[{base,greater:true}]);
    check("talentRoll.mark"+base,{skill,greater:marks[0].greater},6);
    check("talentRoll.markSpell",{row:base,spell,greater:true,base:2,proficiency:4},{maximum:n===243?4:1,level:n===243?2:3});
    if(n===243){
      check("response.damage",{type:"healing"},false);
      check("talentRoll.healingDice",{greater:flags.greaterHealing,spell,type:"healing"},3);
    }
  }
  assert.deepEqual(seen,new Set(row.roots),row.source);
}
assert.deepEqual(visited,new Set(names));
console.log("OK · "+rows.length+" talenti passivi e a evento, "+names.length+" programmi distinti da JSON.");
