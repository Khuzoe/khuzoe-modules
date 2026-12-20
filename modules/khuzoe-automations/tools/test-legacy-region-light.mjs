// Exercise Foundry 14's installed DocumentTypeField, TypeDataField and
// EmbeddedCollection. No connected client, scene files or world writes.
import {registerLegacyRegionLight} from "../scripts/runtime/legacy-region-light.mjs";
import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
const app=new URL('../../../../App/resources/app/',import.meta.url);
const core=f=>import(new URL('common/'+f+'.mjs',app));
await core('primitives/_module');
globalThis.CONST=await core('constants');
globalThis.foundry={abstract:await core('abstract/_module'),data:{...await core('data/_module')},utils:{...await core('utils/helpers')}};
const {default:Behavior}=await core('documents/region-behavior');
const {default:Region}=await core('documents/region');
const {default:Scene}=await core('documents/scene');
foundry.documents=await core('documents/_module');
const behaviorClass=await fs.readFile(new URL("client/data/region-behaviors/base.mjs",app),"utf8");
const {default:ParentType}=await import("data:text/javascript;base64,"+Buffer.from(behaviorClass.replaceAll("@common/",new URL("common/",app).href)).toString("base64"));
foundry.data.regionBehaviors={RegionBehaviorType:ParentType};
globalThis.CONFIG={RegionBehavior:{documentClass:Behavior,dataModels:{},typeLabels:{},typeHints:{},typeIcons:{}}};
globalThis.game={version:"14.367",system:{id:"dnd5e",version:"5.3.3",documentTypes:{}},modules:new Map(),model:Object.freeze({RegionBehavior:Object.fromEntries(Behavior.metadata.coreTypes.map(k=>[k,{}]))}),release:{generation:14,version:"14.367"}};
const errors=[];
globalThis.logger={warn:e=>errors.push(e.message),error:e=>errors.push(e.message)};
const raw={_stats:{coreVersion:"14.367",systemId:"dnd5e",systemVersion:"5.3.3"},_id:"KhzLightTest0001",type:"midi-qol.regionLight",name:"Light",disabled:false,flags:{},system:{dim:20,bright:10,color:"#001122",alpha:.5,luminosity:.5,animationType:null,animationSpeed:5,animationIntensity:5,lightDocId:"L8v7CvMUuuGjFz6u"}};

const scene=Object.create(Scene.prototype,{id:{value:"KhzSceneTest0001"},uuid:{value:"Scene.KhzSceneTest0001"},pack:{value:null}});
const region=Object.create(Region.prototype,{id:{value:"KhzRegioTest0001"},uuid:{value:scene.uuid+".Region.RKnsj8fwzeV0wO9c"},parent:{value:scene},pack:{value:null}});
function loadRegion(source=raw){
 const docs=new foundry.abstract.EmbeddedCollection("behaviors",region,[structuredClone(source)]);
 docs.initialize();
 return docs;
}

const cfg=CONFIG.RegionBehavior, field=Behavior.schema.fields.type;
const initial=field.choices, before=Behavior.TYPES;
Object.freeze(game.model.RegionBehavior);
assert.ok(loadRegion().invalidDocumentIds.has(raw._id));
assert.match(errors.pop(),/midi-qol\.regionLight.+is not a valid type/);

game.modules.set("midi-qol",{active:true});
registerLegacyRegionLight();
assert.equal(field.choices,initial);
assert.equal(cfg.dataModels[raw.type],undefined);
game.modules.get("midi-qol").active=false;
cfg.dataModels[raw.type]=ParentType;
registerLegacyRegionLight();
assert.equal(cfg.dataModels[raw.type],ParentType);
assert.equal(field.choices,initial);
delete cfg.dataModels[raw.type];
registerLegacyRegionLight();
const accepted=field.choices;
registerLegacyRegionLight();
assert.equal(field.choices,accepted);
assert.deepEqual(Behavior.TYPES,before);
assert.deepEqual(field.choices(),[...before,raw.type]);

const existing=Object.freeze({id:raw.system.lightDocId,x:720,y:110});
scene.lights=new Map([[existing.id,existing]]);
for(const system of [raw.system,{...raw.system,extra:{keep:7}}, {...raw.system,color:null,lightDocId:null}, {dim:10,bright:0}]){
 const docs=loadRegion({...raw,system});
 for(let i=0;i<25;i++)docs.initialize();
 assert.deepEqual(errors,[]);
 assert.equal(docs.invalidDocumentIds.size,0);
 const b=docs.get(raw._id);
 assert.ok(b.system instanceof ParentType);
 assert.equal(b.system.dim,system.dim);
 assert.equal(b.type,raw.type);
 assert.deepEqual(JSON.parse(JSON.stringify(b.toObject().system)),system);
 assert.equal(b.system.events.size,0);
 assert.deepEqual(b.system.constructor.events,{});
 assert.deepEqual([...scene.lights.values()],[existing]);
}
assert.ok(loadRegion({...raw,type:"missing.other"}).invalidDocumentIds.has(raw._id));
assert.match(errors.pop(),/missing\.other.+is not a valid type/);
assert.equal(loadRegion({...raw,type:"pauseGame",system:{}}).size,1);
assert.deepEqual(errors,[]);
console.log("Midi region lights · v14 load and repeated initialization, data preservation, unrelated types and active Midi OK");
