import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { REBORN, LEGACY, readSimpleWorld, readBackup, convertSimpleCalendar } from "../scripts/simple-calendar.mjs";
import { eventsForDate, weekday } from "../scripts/calendar-math.mjs";
import { inspectDestination, planMigration, runMigration } from "../scripts/migration.mjs";
import { CalendarController } from "../scripts/controller.mjs";
import { renderCalendar } from "../scripts/view.mjs";

const date = (month, day, year = 12) => ({year, month, day, hour:3, minute:17, seconds:9});
function journal(id, options = {}) {
  const { legacy = false, ...props } = options;
  return { _id:id, name:`Festa ${id}`, ownership:{default:2}, pages:[
    { sort:30, text:{content:"Il corteo"} }, { sort:20, name:"Mattino", text:{content:"Campane"} }
  ], flags:{[legacy ? LEGACY : REBORN]:{noteData:{ calendarId:"A", allDay:false, startDate:date(0,3),
    endDate:date(1,0), repeats:3, categories:["Holiday","Città"], remindUsers:["not-for-wiki"], ...props }}} };
}
function backup() {
  const calendar = {id:"A",name:"Cronache", year:{firstWeekday:1,yearZero:10,postfix:" ER"},
    time:{ hoursInDay:30, minutesInHour:50, secondsInMinute:60 }, currentDate:{year:12,month:1,day:1,seconds:9067},
    weekdays:["Luce","Ombra","Luna"].map(name => ({name,abbreviation:name[0]})),
    months:[{name:"Alba",numberOfDays:4},{name:"Vélo",numberOfDays:5},{name:"Velo",numberOfDays:3}],
    moons:[{name:"Solea",cycleLength:11,phases:[{name:"Piena",length:1}]}],
    seasons:[{name:"Inverno",startingMonth:1,startingDay:2,sunriseTime:6000,sunsetTime:15000}] };
  return { exportVersion:2,calendars:[calendar,{...calendar,id:"B",name:"Altro"}],
    notes:{A:[journal("Hello"),journal("hello",{legacy:true,allDay:true,repeats:0})],B:[]} };
}
const convert = (data=backup(), options={}) => convertSimpleCalendar(readBackup(data)[0],options);
test("v2 currentDate uses seconds since midnight; journals use zero-based dates and separate time", () => {
  const data = backup(), original = structuredClone(data);
  const [first,other] = readBackup("\uFEFF"+JSON.stringify(data));
  assert.equal(first.notes.length,2);
  assert.equal(convertSimpleCalendar(other).events.length,0);
  const { definition:d,clock,events } = convert(data);
  assert.deepEqual(d.months.map(m=>m.id),["alba","velo","velo-2"]);
  assert.equal(d.epochName,"ER");
  assert.deepEqual(clock,{date:{year:12,monthId:"velo",day:2},time:{hour:3,minute:1,second:7}});
  assert.equal(weekday(d,clock.date),0);
  assert.equal(events[0].start.date.day,4);
  assert.equal(events[0].end.date.monthId,"velo");
  assert.deepEqual(events[0].start.time,{hour:3,minute:17,second:9});
  assert.equal(events[1].start.time,null);
  assert.equal(events[0].description,"Mattino\nCampane\n\nIl corteo");
  assert.equal(events[0].kind,"holiday");
  assert.notEqual(events[0].id,events[1].id);
  assert.equal(events[0].id,convert(data).events[0].id);
  assert.ok(events.every(e=>e.visibility==="dm"));
  assert.doesNotMatch(JSON.stringify(events),/not-for-wiki|ownership|sheetClass/);
  assert.deepEqual(data,original);
});
test("world reader is GM only, selects its namespace, and never collects unrelated journals",()=>{
  const data=backup();
  const world = {user:{isGM:false},modules:new Map([[REBORN,{active:true}]]),
    settings:{get:(_id,k)=>k==="calendar-configuration"?data.calendars:"B"},
    journal:[{flags:{},toObject(){assert.fail("unrelated journal")}},...data.notes.A.map(n=>({flags:n.flags,toObject:()=>n}))]};
  assert.throws(()=>readSimpleWorld(world),/Solo il GM/);
  world.user.isGM=true;
  const source=readBackup(readSimpleWorld(world));
  assert.equal(source[0].notes.length,1);
  assert.equal(source[1].active,true);
  world.modules.clear();
  assert.throws(()=>readSimpleWorld(world),/JSON/);
});
test("sharing is opt-in and closed on ownership exceptions, secret material and incomplete ACLs",()=>{
  const data=backup();
  const limited=journal("denied"); limited.ownership.player=0;
  const page=journal("page"); page.pages[0].ownership={default:0};
  const personal=journal("owner"); personal.ownership={theOwner:3};
  const secret=journal("secret");secret.pages[1].text.content="secret";
  data.notes.A.push(limited,page,personal,secret);
  const {events}=convert(data,{share:true,almanac:true});
  assert.deepEqual(events.map(e=>e.visibility),["players","players","dm","dm","dm","dm","dm"]);
  assert.match(events.at(-1).description,/Solea/);
  assert.match(events.at(-1).description,/3 Vélo/);
  data.permissions={viewCalendar:{player:false}};
  assert.ok(convert(data,{share:true}).events.every(e=>e.visibility==="dm"));
});
test("a single preset retains the weekday at a nonzero epoch and dates on leap-only months",()=>{
  const c=backup().calendars[0];
  c.year={yearZero:1970,firstWeekday:4};
  c.weekdays=Array.from("SMTWTFS",name=>({name}));
  c.months=[31,28,31,30,31,30,31,31,30,31,30,31].map((days,i)=>({name:`M${i+1}`,numberOfDays:days,numberOfLeapYearDays:i===1?29:days}));
  c.leapYear={rule:"gregorian"};
  c.currentDate={year:2024,month:1,day:28,seconds:0};
  const result=convert({calendar:c,notes:[]});
  assert.equal(weekday(result.definition,result.clock.date),4);
  assert.equal(result.clock.date.day,29);
  assert.equal(result.daysPerYear,366);
  c.currentDate={year:1969,month:11,day:30,seconds:0};
  const previous=convert({calendar:c,notes:[]});
  assert.equal(weekday(previous.definition,previous.clock.date),3);
});
test("long text, intercalary dates, variable years and nonstandard seconds are explicit",()=>{
  const data=backup(), c=data.calendars[0];
  c.months[1]={...c.months[1],numberOfDays:0,numberOfLeapYearDays:2,intercalary:true};
  c.time.secondsInMinute=30;
  c.leapYear={rule:"custom",customMod:4};
  data.notes.A[0].pages=[{text:{content:"Z".repeat(11999)+"🌒"+"A".repeat(300)}}];
  const result=convert(data);
  assert.equal(result.clock.time.second,14);
  assert.equal(result.events[0].start.time.second,18);
  assert.equal(result.events.length,3);
  assert.equal(result.events[0].description+result.events[1].description,data.notes.A[0].pages[0].text.content);
  assert.ok(result.events.every(e=>e.description.length<=12000));
  assert.match(result.warnings.join(" "),/anni fissi/);
  assert.equal(result.definition.months[1].days,2);
});
test("invalid dates, duplicate identifiers and limits fail before writes; interval repair requires opt-in",()=>{
  assert.throws(()=>readBackup("{broken"),/JSON/);
  assert.throws(()=>readBackup({exportVersion:2,notes:{}}),/configurazione/);
  for(const mutate of [
    d=>d.calendars[0].currentDate.day=-1,d=>d.calendars[0].currentDate.seconds=90000,
    d=>d.calendars[0].months=Array(49).fill({name:"x",numberOfDays:1}),
    d=>d.calendars[0].weekdays=[],d=>d.notes.A.push(journal("hello")),
    d=>d.notes.A.push(journal("x",{calendarId:"B"})), d=>d.notes.A.push(journal("bad",{startDate:date(1,5)}))
  ]){const d=backup();mutate(d);assert.throws(()=>convert(d))}
  const data=backup();data.notes.A=[journal("reverse",{endDate:date(0,0)})];
  assert.throws(()=>convert(data),/termina prima/);
  assert.equal(convert(data,{startOnly:true}).events[0].end,null);
});
test("weekly, monthly and yearly notes span boundaries and remain single series",()=>{
  for (const [mode,day,monthId,year] of [[1,3,"velo",12],[2,4,"velo",12],[3,1,"velo",16]]){
    const data=backup();data.notes.A=[journal("one",{repeats:mode})];
    const {events,definition}=convert(data);
    assert.equal(eventsForDate(events,definition,{day,monthId,year}).length,1,`repeat ${mode}`);
    assert.equal(eventsForDate(events,definition,{day:2,monthId:"velo",year}).length,0,`gap ${mode}`);
    events[0].status="archived";
    assert.equal(eventsForDate(events,definition,{day,monthId,year}).length,0);
  }
  const {events,definition}=convert();
  assert.equal(eventsForDate(events,definition,{year:14,monthId:"alba",day:2}).length,0);
});

function environment() {
  const context={campaignId:"demo",authenticated:true,remoteWrites:true,identityVersion:1};
  const writes=[], hints=[];
  const converted=convert();
  const remote={source:"default",campaignId:"demo",version:0,capabilities:{seconds:true,coordinatedWrites:true,idempotency:true},
    permissions:{canEdit:true},calendar:{definition:{...structuredClone(converted.definition),revision:1,name:"Prima"},
      clock:structuredClone(converted.clock),events:[]}};
  const binding={enabled:false};
  const api={getContext:()=>context,request:async(path,body)=>{
    if(!path)return structuredClone(remote);
    assert.equal(body.expectedVersion,remote.version);
    assert.match(body.operationId,/^[a-z0-9-]+$/);
    writes.push(structuredClone({path,body}));
    if(path==="config"){
      remote.calendar.definition={...body.definition,revision:remote.calendar.definition.revision+1};
      remote.calendar.clock=body.clock;
    }else{
      assert.equal(path,"events/upsert");
      assert.equal(body.expectedDefinitionRevision,remote.calendar.definition.revision);
      assert.equal(body.expectedRevision,0);
      remote.calendar.events.push({...body.event,revision:1});
    }
    remote.version++;remote.source="kv";
    return structuredClone(remote);
  }};
  globalThis.Hooks={callAll(){}};
  globalThis.game={user:{id:"dm",isGM:true},modules:new Map([["cripta-wiki-sync",{api:{calendar:api}}]]),
    settings:{get:()=>binding,set(){assert.fail("no binding writes")}},socket:{emit:(...args)=>hints.push(args)},
    time:{worldTime:4200,set(){assert.fail("no time change")},advance(){assert.fail("no time advancement")}}};
  const c=new CalendarController();
  const origin=c.captureContext();
  const run=(version=remote.version)=>runMigration(c,converted,{origin,version});
  return {context,c,remote,api,converted,writes,hints,binding,origin,run};
}
test("GM preview is read only; apply sends version-checked config then notes; replay leaves later dates intact",async()=>{
  const f=environment();
  const d=await inspectDestination(f.c,f.origin);
  const plan=planMigration(f.converted,d);
  assert.equal(f.writes.length,0);
  assert.equal(plan.pending.length,2);
  assert.deepEqual(await f.run(),{added:2,skipped:0,configured:true});
  assert.deepEqual(f.writes.map(w=>w.path),["config","events/upsert","events/upsert"]);
  f.remote.calendar.clock.date.year++;
  f.remote.calendar.events[0].status="archived";
  assert.deepEqual(await f.run(),{added:0,skipped:2,configured:false});
  assert.equal(f.writes.length,3);
  assert.equal(f.hints.length,1);
  assert.doesNotMatch(JSON.stringify(f.hints),/Campane|Festa/);
  assert.equal(game.time.worldTime,4200);
});
test("a lost response resumes without overwriting existing notes or issuing a second config",async()=>{
  const f=environment(), send=f.api.request;
  let once=true;
  f.api.request=async(path,body)=>{
    const data=await send(path,body);
    if(once && path==="events/upsert"){once=false;throw new Error("offline")}
    return data;
  };
  await assert.rejects(f.run(),/interrotta/);
  assert.equal(f.remote.calendar.events.length,1);
  assert.deepEqual(await f.run(),{added:1,skipped:1,configured:false});
  assert.equal(f.remote.calendar.events.length,2);
  assert.equal(f.writes.length,3);
});
test("retains existing month ids and quick steps, and refuses to invert an old range",()=>{
  const {converted,remote}=environment();
  const d=remote.calendar.definition;
  d.months[0].id="custom-first";
  d.timeSystem.quickSteps=[{unit:"day",amount:2}];
  const plan=planMigration(converted,remote);
  assert.equal(plan.pending[0].start.date.monthId,"custom-first");
  assert.deepEqual(plan.definition.timeSystem.quickSteps,d.timeSystem.quickSteps);
  assert.equal(converted.events[0].start.date.monthId,"alba");
  const first={date:{year:0,monthId:"custom-first",day:1}};
  const second={date:{year:0,monthId:"velo",day:1}};
  remote.calendar.events=[{id:"old",title:"Old",start:second,end:first}];
  d.months.reverse();
  assert.throws(()=>planMigration(converted,remote),/incompatibili/);
});
test("a matching structure keeps later wiki time unless the GM requests a clock change",async()=>{
  const f=environment();
  await f.run();
  f.remote.calendar.clock=structuredClone(f.remote.calendar.clock);
  f.remote.calendar.clock.date.year+=2;
  const keep=planMigration(f.converted,f.remote);
  assert.equal(keep.setTime,false);
  assert.equal(keep.clock.date.year,14);
  const set=await runMigration(f.c,f.converted,{origin:f.origin,version:f.remote.version,useSourceClock:true});
  assert.equal(set.configured,true);
  assert.equal(f.remote.calendar.clock.date.year,12);
  assert.equal(f.writes.length,4);
});
test("account, version, rights, binding, archived events and ID conflicts stop the import",async()=>{
  for (const mutate of [
    f=>f.context.campaignId="other", f=>f.context.identityVersion++, f=>f.context.remoteWrites=false,
    f=>f.remote.permissions.canEdit=false, f=>f.binding.enabled=true, f=>game.user.isGM=false, f=>f.remote.version++,
    f=>f.remote.calendar.events.push({id:"old",title:"Old",status:"archived",start:{date:{year:1,monthId:"lost",day:1}}}),
    f=>f.remote.calendar.events.push({...f.converted.events[0],migratedFrom:null})
  ]) {
    const f=environment();mutate(f);
    await assert.rejects(f.run(0));
    assert.equal(f.writes.length,0);
  }
  const f=environment();game.user.isGM=false;
  assert.doesNotMatch(renderCalendar(f.c,{}),/data-action="migrate"/);
  game.user.isGM=true;
  assert.match(renderCalendar(f.c,{}),/data-action="migrate"/);
});
test("a campaign switch during a write stops remaining requests and announcements",async()=>{
  const f=environment(),send=f.api.request;
  f.api.request=async(path,body)=>{
    const data=await send(path,body);
    if(path==="config") f.context.campaignId="different";
    return data;
  };
  await assert.rejects(f.run(),/campagna/);
  assert.equal(f.writes.length,1);
  assert.equal(f.hints.length,0);
});
test("the actual wiki handlers round-trip imports in memory", { skip: !process.env.KHUZOE_CALENDAR_WORKER }, async()=>{
  const read = async name=>import("data:text/javascript;base64,"+(await readFile(join(process.env.KHUZOE_CALENDAR_WORKER,name))).toString("base64"));
  const handlers=await read("calendar-v2.js");
  const { CalendarStoreBase }=await read("calendar-store.js");
  const memory=new Map(),storage={get:k=>memory.get(k),put:(k,v)=>memory.set(k,v),list:()=>new Map(),transaction:fn=>fn(storage)};
  const user={username:"DM"};
  const services={getAuthenticatedAccountId:()=>"editor",getOptionalAuthenticatedUser:()=>user,
    requireUser:()=>user,isAuthenticatedCampaignContentEditor:()=>true};
  const store=new CalendarStoreBase({storage},{SIGILLO_KV:{get:()=>null}});
  const paths={"":handlers.handleCalendarGet,"events/upsert":handlers.handleCalendarEventUpsert,config:handlers.handleCalendarConfigPost};
  const f=environment();
  f.api.request=async(path="",body)=>{
    store.context=()=>({campaignId:"demo",services,handler:paths[path],readHandler:paths[""],corsHeaders:{}});
    const result=await store.fetch(new Request("https://example.invalid/"+path, body?{method:"POST",body:JSON.stringify(body)}:{}));
    const data=await result.json();
    assert.ok(result.ok,data.error);
    return data;
  };
  const initial=await inspectDestination(f.c,f.origin);
  assert.equal((await f.run(initial.version)).added,2);
  const saved=await inspectDestination(f.c,f.origin);
  assert.equal(saved.calendar.events[0].refs[0].id,"yearly");
  assert.equal(saved.calendar.events[0].visibility,"dm");
  assert.equal(saved.calendar.clock.time.second,7);
  assert.equal((await f.run(saved.version)).skipped,2);
  services.getOptionalAuthenticatedUser=()=>null;
  assert.equal((await f.api.request()).calendar.events.length,0);
});
