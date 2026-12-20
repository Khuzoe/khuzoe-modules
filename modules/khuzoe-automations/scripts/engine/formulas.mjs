export {registerFormulas} from "../blocks/formula-data.mjs";
export function prepareFormula(spec,{level,casterLevel,abilityMod}) {
  const up=Math.min(9,Math.max(0,Number(level)-spec.base));
  const n=spec.base===0?spec.number+[5,11,17].filter(x=>casterLevel>=x).length:
    spec.number+up*(spec.growth??0);
  const bonus=(spec.bonus??0)+up*(spec.flatGrowth??0)+(spec.mod?abilityMod:0);
  if(!Number.isSafeInteger(n)||!Number.isSafeInteger(bonus))throw Error("Livello o modificatore non disponibile");
  if(!n)return String(bonus);
  return n+"d"+spec.faces+(bonus===0?"":(bonus>0?"+":"")+bonus);
}
