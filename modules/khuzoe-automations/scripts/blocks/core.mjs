// Portable data contract. No Foundry globals, code strings, dynamic modules or global registrations.
export const VERSION = 1;
export const ref = path => ({$ref:path});
export const calc = (op, ...args) => ({$calc:op, args});
const forbidden = new Set(["__proto__", "prototype", "constructor"]);
const identifier = /^[a-z][A-Za-z0-9._-]{0,159}$/;
const variable = /^[a-zA-Z][A-Za-z0-9_]{0,63}$/;
const own = (o,k) => Object.hasOwn(o,k);
function check(ok, error) { if (!ok) throw new TypeError("Khuzoe Blocks · " + error); }
function object(v) { return !!v && typeof v === "object" && !Array.isArray(v); }
function name(s) {
  check(typeof s === "string" && identifier.test(s) && s.split(".").every(k=>k && !forbidden.has(k)), "nome non valido");
  return s;
}
function fields(o, keys, label) {
  check(object(o) && Object.keys(o).every(k=>keys.includes(k)), "campi non validi · " + label);
}
// Validate before cloning. Getters, prototypes, sparse arrays, cycles and special
// numbers must not slip through a JSON round trip or change a compiled rule.
function data(v, depth=0, budget={left:100000}) {
  check(depth<=40 && --budget.left>=0, "limite dati");
  if (v===null || typeof v==="boolean" || Number.isFinite(v)) return v;
  if (typeof v==="string") { check(v.length<=65536,"stringa troppo lunga"); return v; }
  check(!!v && typeof v==="object", "richiesti dati JSON");
  const array=Array.isArray(v);
  check(array || [Object.prototype,null].includes(Object.getPrototypeOf(v)), "oggetto esterno");
  const result=array?[]:{};
  const keys=Reflect.ownKeys(v);
  check(keys.length<=budget.left+1,"limite dati");
  for (const k of keys) {
    if (array && k==="length") continue;
    check(typeof k==="string" && !forbidden.has(k) && (!array || k===String(result.length)), "chiave non valida");
    const descriptor=Object.getOwnPropertyDescriptor(v,k);
    check(descriptor?.enumerable && own(descriptor,"value"), "proprietà non serializzabile");
    result[k]=data(descriptor.value,depth+1,budget);
  }
  check(!array || result.length===v.length, "array incompleto");
  return Object.freeze(result);
}
const numeric = n => {check(Number.isFinite(n),"numero non valido");return n;};
const binary = fn => ([a,b])=>fn(numeric(a),numeric(b));
const functions = {
  eq: ([a,b])=>a===b, ne: ([a,b])=>a!==b,
  lt:binary((a,b)=>a<b),lte:binary((a,b)=>a<=b),gt:binary((a,b)=>a>b),gte:binary((a,b)=>a>=b),
  not:([a])=>!a, add:a=>a.map(numeric).reduce((x,y)=>x+y), sub:binary((a,b)=>a-b),
  mul:a=>a.map(numeric).reduce((x,y)=>x*y), div:binary((a,b)=>a/b),
  min:a=>Math.min(...a.map(numeric)),max:a=>Math.max(...a.map(numeric)),
  floor:([a])=>Math.floor(numeric(a)),ceil:([a])=>Math.ceil(numeric(a)),
  abs:([a])=>Math.abs(numeric(a)),round:([a])=>Math.round(numeric(a)),
  startsWith:([a,b])=>typeof a==="string"&&typeof b==="string"&&a.startsWith(b),
  includes:([a,b])=>Array.isArray(a)?a.includes(b):typeof a==="string"&&typeof b==="string"&&a.includes(b),
  length:([a])=>Array.isArray(a)||typeof a==="string"?a.length:0
};
const lazy = {
  and:(args,env)=>args.every(f=>!!f(env)), or:(args,env)=>args.some(f=>!!f(env)),
  if:([test,yes,no],env)=>test(env)?yes(env):no(env),
  coalesce:(args,env)=>{for(const f of args){const v=f(env);if(v!=null)return v;}return null;}
};
const arity = k => ["length","abs","round","floor","ceil","not"].includes(k)?[1,1]:
  k==="if"||k==="fold"?[3,3]:["and","or","min","max","add","mul","coalesce"].includes(k)?[1,64]:[2,2];
const work=Symbol("budget");
export const operators = Object.freeze([...Object.keys(functions),...Object.keys(lazy),"fold"]);
function expr(v, known, reads) {
  if (v===null || typeof v!=="object") return ()=>v;
  if (Array.isArray(v)) {
    const parts=v.map(x=>expr(x,known,reads));
    return env=>parts.map(f=>f(env));
  }
  if (own(v,"$ref")) {
    fields(v,["$ref"],"riferimento");
    const path=v.$ref;
    check(typeof path==="string" && path.length<=256,"percorso");
    const keys=path.split(".");
    check(known.has(keys[0]) && keys.slice(1).every(k=>/^[\w-]+$/.test(k) && !forbidden.has(k)), "riferimento non disponibile · "+path);
    if (keys[0]==="input") reads.add(path);
    return env=>{
      let value=env;
      for (const k of keys) {
        if (value==null || typeof value!=="object" || !own(value,k)) return null;
        value=value[k];
      }
      return value;
    };
  }
  if (own(v,"$calc")) {
    fields(v,["$calc","args"],"calcolo");
    const op=v.$calc;
    check(operators.includes(op) && Array.isArray(v.args),"calcolo non valido");
    const [min,max]=arity(op);
    check(v.args.length>=min && v.args.length<=max,"argomenti · "+op);
    if(op==="fold"){
      const list=expr(v.args[0],known,reads),seed=expr(v.args[1],known,reads);
      const next=expr(v.args[2],new Set([...known,"$row","$memo","$index"]),reads);
      return env=>{
        const rows=list(env);
        check(Array.isArray(rows),"fold richiede un elenco");
        const local={...env,$memo:seed(env)};
        for(let i=0;i<rows.length;i++){
          local.$row=rows[i];local.$index=i;
          check(--env[work].left>=0,"limite iterazioni");
          local.$memo=data(next(local),0,env[work]);
        }
        return local.$memo;
      };
    }
    const args=v.args.map(a=>expr(a,known,reads));
    if (own(lazy,op)) return env=>lazy[op](args,env);
    return env=>{
      const result=functions[op](args.map(f=>f(env)));
      return typeof result==="number"?numeric(result):result;
    };
  }
  const parts=Object.entries(v).map(([k,x])=>{
    check(!k.startsWith("$"),"operatore non valido");
    return [k,expr(x,known,reads)];
  });
  return env=>{const out={};for(const [k,f] of parts)out[k]=f(env);return out;};
}
const builtins=new Map([["guard",["test","otherwise"]],["return",["value"]],["set",["value"]]]);
function program(rule, allow) {
  fields(rule,["id","on","steps"],"regola");
  name(rule.id); name(rule.on);
  const known=new Set(["input"]), reads=new Set(), needs=new Set();
  let pending=false,transactional=false;
  check(Array.isArray(rule.steps) && rule.steps.length>0 && rule.steps.length<=128, "passaggi · "+rule.id);
  const steps=rule.steps.map((s,i)=>{
    const label=rule.id+" #"+(i+1);
    fields(s,["op","args","as","when","rollback","commit"],label);
    const op=name(s.op), args=own(s,"args")?s.args:{};
    check(object(args) && !own(args,"$ref") && !own(args,"$calc"),"argomenti · "+label);
    if (builtins.has(op)) {
      check(!own(s,"rollback")&&!own(s,"commit"),"transazione · "+label);
      const keys=builtins.get(op);
      fields(args,keys,label);
      check(own(args,keys[0]) && ((op==="set")===own(s,"as")), "blocco · "+label);
    } else {
      check(!allow || allow.has(op),"operazione non autorizzata · "+op);
      needs.add(op);
      if(own(s,"rollback")){
        const undo=name(s.rollback);
        check(!pending&&!own(s,"commit")&&!builtins.has(undo)&&undo!=="program.run","compensazione · "+label);
        check(!allow||allow.has(undo),"operazione non autorizzata · "+undo);
        needs.add(undo);
        pending=transactional=true;
      }
      if(own(s,"commit")){
        check(pending&&s.commit===true&&!own(s,"when"),"conferma · "+label);
        pending=false;
      }
    }
    const when=own(s,"when")?expr(s.when,known,reads):null;
    const run=op==="guard"?expr(args.test,known,reads):expr(args,known,reads);
    const otherwise=op==="guard"&&own(args,"otherwise")?expr(args.otherwise,known,reads):null;
    if (own(s,"as")) {
      check(typeof s.as==="string" && variable.test(s.as) && !forbidden.has(s.as) && !known.has(s.as),"variabile · "+label);
      known.add(s.as);
    }
    return {op,when,run,otherwise,as:s.as,rollback:s.rollback,commit:s.commit};
  });
  check(!pending,"conferma mancante · "+rule.id);
  const contract=data({id:rule.id,on:rule.on,inputs:[...reads],ports:[...needs]});
  function start(input,ports,sync,options) {
    const env=Object.create(null),handlers=new Map();
    env[work]={left:100000};
    env.input=data(input);
    // Resolve the complete host contract before the first side effect.
    for(const key of needs){
      const fn=Object.getOwnPropertyDescriptor(ports,key)?.value;
      check(typeof fn==="function","adattatore mancante · "+key);
      check(!sync || fn.constructor?.name!=="AsyncFunction","adattatore asincrono · "+key);
      handlers.set(key,fn);
    }
    let i=0,undo;
    function advance() {
      while(i<steps.length) {
        options?.signal?.throwIfAborted();
        const step=steps[i++],{op,as}=step;
        if(step.when && !step.when(env))continue;
        const args=step.run(env);
        if(op==="guard"){
          if(!args)return step.otherwise?data(step.otherwise(env)):undefined;
          continue;
        }
        if(op==="return")return data(args.value);
        if(op==="set"){env[as]=data(args.value);continue;}
        const payload=data(args);
        options?.beforeCall?.({program:rule.id,step:i-1,op,as});
        const accept=result=>{
          // A receipt belongs to this invocation, including nested programs.
          if(step.rollback&&result)undo=()=>handlers.get(step.rollback)(payload);
          if(step.commit&&result!==false)undo=undefined;
          if(as)env[as]=data(result===undefined?null:result);
        };
        const result=handlers.get(op)(payload);
        if(result && typeof result.then==="function"){
          check(!sync,"risposta asincrona · "+op);
          return Promise.resolve(result).then(value=>{accept(value);return advance();});
        }
        accept(result);
      }
    }
    if(!transactional)return advance();
    // A guard, an exception or an aborted signal can all leave a payment
    // pending. Cleanup must finish even when the signal is already aborted.
    if(sync){
      try{return advance();}
      finally{
        const rollback=undo?.();
        check(typeof rollback?.then!=="function","compensazione asincrona");
      }
    }
    return (async()=>{try{return await advance();}finally{if(undo)await undo();}})();
  }
  return {contract,start};
}
export function compile(source, {allow}={}) {
  const bundle=Array.isArray(source)?{version:VERSION,rules:source}:source;
  check(object(bundle) && [Object.prototype,null].includes(Object.getPrototypeOf(bundle)) &&
    Reflect.ownKeys(bundle).length===2 && ["version","rules"].every(k=>{
      const field=Object.getOwnPropertyDescriptor(bundle,k);
      return field?.enumerable && own(field,"value");
    }),"catalogo non serializzabile");
  fields(bundle,["version","rules"],"catalogo");
  check(bundle.version===VERSION && Array.isArray(bundle.rules) && bundle.rules.length<=10000,"versione o catalogo non validi");
  check(Reflect.ownKeys(bundle.rules).length===bundle.rules.length+1, "elenco di regole non valido");
  if(allow!==undefined)check(Array.isArray(allow) && allow.every(x=>typeof x==="string"),"operazioni consentite");
  const allowed=allow===undefined?null:new Set(allow);
  const catalog=new Map(), byEvent=new Map(), rules=[];
  for(let i=0;i<bundle.rules.length;i++){
    const entry=Object.getOwnPropertyDescriptor(bundle.rules,i);
    check(entry?.enumerable && own(entry,"value"),"regola non serializzabile");
    const rule=data(entry.value);
    const p=program(rule,allowed);
    check(!catalog.has(rule.id),"regola duplicata · "+rule.id);
    catalog.set(rule.id,p);rules.push(rule);
    if(!byEvent.has(rule.on))byEvent.set(rule.on,[]);
    byEvent.get(rule.on).push(rule.id);
  }
  const find=id=>{check(catalog.has(id),"regola assente · "+id);return catalog.get(id);};
  const manifest=Object.freeze({version:VERSION,rules:Object.freeze(rules)});
  return Object.freeze({
    manifest,describe:id=>find(id).contract,forEvent:on=>[...(byEvent.get(on)??[])],
    runSync:(id,input={},ports={},options)=>find(id).start(input,ports,true,options),
    run:async(id,input={},ports={},options)=>find(id).start(input,ports,false,options)
  });
}
