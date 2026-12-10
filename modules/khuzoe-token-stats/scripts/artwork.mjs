import {analyzeAlpha, defaultBase} from "./geometry.mjs";

const byResource = new WeakMap(), pending = new Map(), pendingFits = new Map();
let worker, sequence=0, dbPromise;
const pause = () => new Promise(resolve => {
  if (globalThis.requestIdleCallback) requestIdleCallback(resolve, {timeout: 200});
  else setTimeout(resolve, 0);
});

function database() {
  return dbPromise ??= new Promise(resolve => {
    try {
      const req = indexedDB.open("khuzoe-token-stats-artwork", 1);
      req.onupgradeneeded = () => req.result.createObjectStore("profiles");
      req.onsuccess = () => resolve(req.result);
      req.onerror = req.onblocked = () => resolve(null);
    } catch { resolve(null); }
  });
}

async function cached(key, value) {
  const db = await database();
  if (!db) return;
  return new Promise(resolve => {
    try {
      const transaction=db.transaction("profiles", value ? "readwrite" : "readonly");
      const store=transaction.objectStore("profiles"), req=value ? store.put(value,key) : store.get(key);
      transaction.oncomplete=()=>resolve(req.result);
      transaction.onabort=transaction.onerror=()=>resolve();
    } catch { resolve(); }
  });
}

async function fit(alpha, width, height) {
  if (worker === undefined) {
    try {
      worker = new Worker(new URL("./artwork-worker.mjs", import.meta.url), {type:"module"});
      worker.onmessage = ({data}) => { pending.get(data.id)?.(data.profile); pending.delete(data.id); };
      worker.onerror = () => {
        worker.terminate(); worker=null;
        for (const resolve of pending.values()) resolve(null);
        pending.clear();
      };
    } catch { worker = null; }
  }
  if (worker) {
    const id=++sequence;
    const result=await new Promise(resolve => {
      pending.set(id,resolve);
      try { worker.postMessage({id,alpha,width,height}); }
      catch { pending.delete(id); resolve(null); }
    });
    if (result) return result;
  }
  await pause();
  return analyzeAlpha(alpha,width,height);
}

async function analyzeTexture(texture, source) {
  await pause();
  const frame=texture.frame, scale=Math.min(1,320/Math.max(frame.width,frame.height));
  const w=Math.max(1,Math.round(frame.width*scale)), h=Math.max(1,Math.round(frame.height*scale));
  const canvas=document.createElement("canvas");
  canvas.width=w; canvas.height=h;
  const ctx=canvas.getContext("2d",{willReadFrequently:true}), res=texture.baseTexture.resolution || 1;
  ctx.imageSmoothingQuality="high";
  ctx.drawImage(source,frame.x*res,frame.y*res,frame.width*res,frame.height*res,0,0,w,h);
  const rgba=ctx.getImageData(0,0,w,h).data, alpha=new Uint8Array(w*h);
  let hash=2166136261;
  for (let i=0;i<alpha.length;i++) {
    alpha[i]=rgba[4*i+3];
    hash=Math.imul(hash^(alpha[i]>=128?1:0),16777619)>>>0;
  }
  // The fit uses the thresholded alpha only. Replaced artwork at the same URL is validated automatically.
  const key=`2:${w}:${h}:${hash}`;
  if (!pendingFits.has(key)) {
    const task=(async()=>{
      const saved=await cached(key);
      if (saved && ["ring","base"].includes(saved.kind) && Number.isFinite(saved.x) && Number.isFinite(saved.y)
        && (saved.kind!=="ring" || saved.r>0)) return saved;
      const profile=await fit(alpha,w,h);
      await cached(key,profile);
      return profile;
    })().finally(()=>pendingFits.delete(key));
    pendingFits.set(key,task);
  }
  return pendingFits.get(key);
}

export function artworkProfile(texture) {
  const source=texture?.baseTexture?.resource?.source;
  if (!source || !texture.valid || source.tagName==="VIDEO" || texture.rotate || texture.trim) return Promise.resolve(defaultBase);
  const f=texture.frame, signature=[source.currentSrc || source.src || "",f.x,f.y,f.width,f.height,texture.baseTexture.resolution].join("|");
  const old=byResource.get(texture);
  if (old?.signature===signature) return old.task;
  const task=analyzeTexture(texture,source).catch(()=>defaultBase);
  byResource.set(texture,{signature,task});
  return task;
}
