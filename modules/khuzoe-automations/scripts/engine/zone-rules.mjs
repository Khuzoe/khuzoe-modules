// 2014 ongoing areas. The triggering event, damage dice, save and scaling
// are resolved locally, never by evaluating a formula from a Region flag.
export const zones=Object.freeze({
 "moonbeam":{radius:5,height:40,events:["enter","start"],save:"con",damage:[2,10,"radiant",2],half:true},
 "spirit-guardians":{radius:15,height:15,mobile:true,events:["enter","start"],save:"wis",damage:[3,8,"radiant",3],half:true,terrain:true},
 "cloud-of-daggers":{radius:2.5,height:5,square:true,events:["enter","start"],damage:[4,4,"slashing",2,2]},
 "cloudkill":{radius:20,height:20,events:["enter","start"],save:"con",damage:[5,8,"poison",5],half:true},
 "flaming-sphere":{radius:7.5,height:7.5,events:["end"],save:"dex",damage:[2,6,"fire",2],half:true},
 "hunger-of-hadar":{radius:20,height:20,terrain:true,events:["start","end"],damage:[2,6,"cold"],endDamage:[2,6,"acid"],endSave:"dex"},
 "sickening-radiance":{radius:30,height:30,events:["enter","start"],save:"con",damage:[4,10,"radiant"]},
 "spike-growth":{radius:20,height:0.1,terrain:true,events:["distance"],damage:[2,4,"piercing"]},
 "sleet-storm":{radius:40,height:20,terrain:true,events:["enter","start"],save:"dex",status:"prone"},
 "web":{radius:10,height:20,square:true,terrain:true,events:["enter","start","left"],save:"dex",status:"restrained"}
});
