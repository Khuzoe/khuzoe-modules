// Spells and equipment use the roll data of the affected actor. Use the
// ability score because .mod is not populated during the initial AE pass.
const abilities={str:"Forza",dex:"Destrezza",con:"Costituzione",int:"Intelligenza",wis:"Saggezza",cha:"Carisma"};
export const stats=[
 {code:"PROF",label:"Bonus di competenza",formula:"@attributes.prof"},
 {code:"LEVEL",label:"Livello del personaggio",formula:"@details.level"},
 ...["mod","value"].flatMap(kind=>Object.entries(abilities).map(([id,name])=>{
   const value="@abilities."+id+".value";
   return {code:id.toUpperCase()+(kind==="value"?".value":""),label:name+(kind==="value"?" · punteggio":" · modificatore"),
     formula:kind==="value"?value:"floor(("+value+" - 10)/2)"};
 }))
];
const aliases=new Map(stats.map(s=>[s.code.toUpperCase(),s.formula]));
for(const name of ["PB","PROFICIENCY"])aliases.set(name,stats[0].formula);
for(const id of Object.keys(abilities))aliases.set(id.toUpperCase()+".MOD",aliases.get(id.toUpperCase()));
export function expandStats(text){
 return String(text??"").replace(/(?<![\w@.])(?:PROFICIENCY|PROF|PB|LEVEL|(?:STR|DEX|CON|INT|WIS|CHA)(?:\.(?:mod|value))?)(?![\w.])/gi,
   (token,offset,source)=>{
     const ref=aliases.get(token.toUpperCase());
     if(!ref)return token;
     // A hyphen is legal inside Foundry data paths, so delimit subtraction.
     return ref.startsWith("@")&&source[offset+token.length]==="-"?ref+" ":ref;
   });
}
export function displayStats(value){
 const s=String(value??"");
 if(!s.includes("@"))return s;
 const named=stats.reduce((v,r)=>v.replaceAll(r.formula,r.code),s);
 return expandStats(named)===s?named:s;
}
export function statField(key){
 return /^system\.(?:attributes\.(?:hp\.tempmax|ac\.bonus|init\.bonus|movement\.(?:walk|climb|fly|burrow|swim))|abilities\.(?:str|dex|con|int|wis|cha)\.(?:value|bonuses\.(?:save|check))|skills\.[a-z]{3}\.bonuses\.check|bonuses\.(?:abilities\.(?:check|save)|[mr][ws]ak\.(?:attack|damage)|spell\.dc))$/.test(key);
}
export const scales={one:"Intero",down:"Metà per difetto",up:"Metà per eccesso",half:"Metà esatta",twice:"Doppio"};
export function scaleStat(code,scale){
 switch(scale){
   case "down":return "floor("+code+"/2)";
   case "up":return "ceil("+code+"/2)";
   case "half":return code+"/2";
   case "twice":return code+"*2";
   default:return code;
 }
}
// Permit only the exact references inserted by the editor and short sums.
// No property traversal, user functions or arbitrary dice on GM requests.
export function statExpression(text,allowDice=false){
 const v=String(text??"");
 if(v.length>320||!v.includes("@")||v.includes("#"))return false;
 if(/@[a-z.0-9_]+-/i.test(v))return false;
 const refs=stats.reduce((t,r)=>t.replaceAll(r.formula,"#"),v);
 if(/\d\s+\d|\w\s+\w/.test(refs))return false;
 const s=refs.replace(/ /g,"").replace(/(?:floor|ceil)\(#\/2\)|#(?:\*2|\/2)(?!\d)|(?<!\d)2\*#/g,"#");
 if(!s.includes("#")||!/^[-+]?(?:#|\d{1,5}|[1-9]\d?d(?:4|6|8|10|12|20))(?:[-+](?:#|\d{1,5}|[1-9]\d?d(?:4|6|8|10|12|20))){0,5}$/.test(s))return false;
 return !s.includes("d")||allowDice&&(s.match(/d/g)??[]).length===1;
}
