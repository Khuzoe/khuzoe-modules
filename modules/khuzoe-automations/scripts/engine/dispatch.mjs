// Host-independent execution. Providers supply values, no CAT/Midi models
// or Foundry globals are required to run an event.
export function createDispatcher({enabled, resolve, report, historyLimit = 96}) {
  const local = new WeakMap(), history = new WeakMap();
  const stats = {started:0, duplicate:0, partial:0, failed:0, completed:0};
  function dispatch(input) {
    if (!input?.instance || !enabled() || input.cancelled()) return;
    const plan = resolve(input);
    if (!plan) return;
    const identity=keyFor(input);
    const key = identity+"/"+input.card;
    const previous = local.get(input.instance);
    // A card can become available after the first callback.
    if (previous && previous.identity === identity && (!input.card || !previous.card || previous.card === input.card)) {
      if (input.card && !previous.card) {
        previous.card = input.card;
        remember(input.owner,key,previous.task);
      }
      stats.duplicate++;
      return previous.task;
    }
    const existing = input.card && history.get(input.owner)?.get(key);
    if (existing) { stats.duplicate++; return existing; }
    const task = Promise.resolve().then(async () => {
      if (input.cancelled()) return;
      stats.started++;
      const result = await plan(input);
      if (result?.errors?.length) {
        stats.partial++;
        report(input,result.errors);
      } else stats.completed++;
      return result;
    }).catch(error => {
      stats.failed++;
      report(input,[error]);
      // A failure in a supplemental effect must never cancel a user's roll.
      // Do not retry an uncertain payment or write.
    });
    local.set(input.instance,{identity,card:input.card,task});
    if (input.card) remember(input.owner,key,task);
    return task;
  }
  function keyFor({phase,key,activityId}) { return [phase,key,activityId].join("/"); }
  function remember(owner,key,task) {
    if (!owner || typeof owner!=="object") return;
    let cache = history.get(owner);
    if (!cache) history.set(owner,cache=new Map());
    if (cache.size>=historyLimit) cache.delete(cache.keys().next().value);
    cache.set(key,task);
  }
  return {dispatch, status:()=>({...stats})};
}

export function recipients(tokens) {
  const result = new Map();
  for (const token of tokens?.values?.() ?? tokens ?? []) {
    const doc = token?.document ?? token;
    const actor = doc?.actor;
    if (actor) result.set(actor.uuid ?? actor, doc);
  }
  return [...result.values()];
}

export async function perRecipient(input, action, queue) {
  const errors = [];
  const targets = recipients(input.targets);
  await queue(targets, async (token, index) => {
    if (input.cancelled()) return;
    try { await action(token, index); }
    catch (error) { errors.push(error); }
  });
  return {count:targets.length,errors};
}
