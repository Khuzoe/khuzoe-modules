// Portable expansion of the short formulae used in the published recipes.
// Leaves dice notation to the host. Does not evaluate code or read actor data.
import {plans as scaling} from "./scaling.mjs";
export function recipeFormula(raw,{stats,number=0,symbiotic=false,count=0}){
 const {L,W,K}=stats,X=Number(number??0);
 const last=(n,a,b)=>L>=n?a:b;
 const forms={samurai:last(15,15,last(10,10,5)),whip:(X+1)+"d10",jolt:last(15,"4d6","2d6"),spirit:(2+Number(L>=10)+Number(L>=14))+"d6",
  cleaver:last(14,"2d6","1d6"),tree:(2+Number(L>=9)+Number(L>=16))+"d6",divine:last(14,"2d8","1d8"),
  whispers:[2,3,5,8][[5,10,15].filter(n=>L>=n).length]+"d6",
  stars:last(10,"2d8+W","1d8+W"),land:(2+Number(L>=10)+Number(L>=14))+"d6",
  spores:(symbiotic?2:1)+"d"+(4+2*[6,10,14].filter(n=>L>=n).length),
  oceandice:Math.max(1,W)+"d6",breath:(L>=11?3:2)+"d"+K,twiceXd10:2*X+"d10",sunburst:(2+2*X)+"d6",
  dreadful:last(11,"1d6","1d4"),drake:last(15,"10d6","8d6"),swarm:last(11,"1d8","1d6"),
  wails:Math.ceil(Math.ceil(L/2)/2)+"d6",tentacle:last(10,"2d8","1d8"),...(raw==="spellfire"||raw==="flare"?scaling.runSync("scaling.spellfire",{level:Number(L)||0}):{}),
  count:count,telepathy:60*L,vessel:7200*stats.B};
 const s=String(forms[raw]??raw),keys={...stats,count:count,X};
 return s.replace(/maxhp|max[HIW]|count|[LBSDCIWHKJQXMV]/g,k=>String(keys[k])).replaceAll("+-","-");
}
export const possibleTypes={
 physical:["bludgeoning","piercing","slashing"],holy:["radiant","necrotic"],nature:["cold","fire","lightning"],
 standard:["acid","cold","fire","lightning","thunder"],storm:["lightning","thunder"],dragon:["acid","cold","fire","lightning","poison"],
 genie:["bludgeoning","cold","fire","thunder"],scion:["psychic","poison","necrotic"],solar:["fire","radiant"]
};
possibleTypes.monk=possibleTypes.standard;
possibleTypes.energy=[...possibleTypes.standard,"necrotic","poison","psychic","radiant"];
possibleTypes.all=[...new Set(Object.values(possibleTypes).flat().concat("force"))];
export const types=possibleTypes.all;
export function branches(recipe){
 return recipe.split("|").map(part=>{
  const [label,body]=part.includes(">")?part.split(">"):["",part];
  return {label,steps:body.split(";").map(s=>s.trim().split(/\s+/))};
 });
}
