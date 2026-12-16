import assert from "node:assert/strict";
import {bindEvents} from "../scripts/runtime/events.mjs";
import {installAreas} from "../scripts/composer/areas.mjs";
import {triggerBoomingBladeMovement} from "../scripts/spells-2014.mjs";
import {isTeleportAction} from "../scripts/movement-compat.mjs";

const hooks = new Map(), movements = [], crossings = [];
globalThis.Hooks = {on(name, fn) {
  if (!hooks.has(name)) hooks.set(name, []);
  hooks.get(name).push(fn);
}};
const emit = async (name,...args) => {
  await Promise.all(hooks.get(name).map(fn => fn(...args)));
  await new Promise(resolve => setImmediate(resolve));
};
const user = {isGM: true, id: "gm"};
globalThis.game = {user, users: {activeGM: user}, modules: new Map()};
globalThis.CONFIG = {Token: {movement: {actions: {walk: {teleport: false}, blink: {teleport: true},
  displace: {teleport: true}, customJump: {teleport: true}}}}};
globalThis.CONST = {REGION_MOVEMENT_SEGMENTS: {}};
const scene = {id: "scene", grid: {size: 100, distance: 5}, regions: [], tokens: new Map()};
globalThis.canvas = {scene};
const token = (id, x) => {
  const t = {id, uuid: id, parent: scene, actor: {uuid: "actor-" + id}, x, y: 0, width: 1, height: 1, elevation: 0};
  scene.tokens.set(id,t);
  return t;
};
const source = token("source", 500), walker = token("walker", 0), caster = token("caster", 0);
bindEvents({
  collect(group, pass, context) {
    if (group === "move" && pass === "actorMoved") movements.push([context.token.id, context.teleport]);
    return [];
  },
  run() {}
});
installAreas({
  areasOf: actor => actor === source.actor ? [{item: {uuid: "aura"}, rule: {index: 0, event: "enter", cap: 5}}] : [],
  fire: (_item, _rule, _source, target) => crossings.push(target.id)
});
await emit("canvasReady");
let reads = 0;
const options = {updates: [{_id: "walker", x: 1000}, {_id: "caster", x: 1000}],
  get teleport() {reads++; throw Error("Deprecated DatabaseUpdateOperation.teleport");}};
async function move(t, x, action) {
  const origin = {x: t.x, y: 0, elevation: 0};
  t.x = x;
  await emit("updateToken", t, {_id: t.id, x}, options, user.id);
  await emit("moveToken", t, {origin, passed: {waypoints: [{x, y: 0, elevation: 0, action}]}}, options, user);
}
await move(walker, 1000, "walk");
await move(caster, 1000, "displace");
assert.deepEqual(movements, [["walker", false], ["caster", true]]);
assert.deepEqual(crossings, ["walker"], "A teleport crossing an area never enters it");
await move(caster, 500, "blink");
assert.deepEqual(crossings, ["walker", "caster"], "A teleport into the area still enters it");
assert.equal(isTeleportAction("customJump"), true);
await emit("updateToken", caster, {disposition: -1}, options, user.id);
assert.equal(movements.length, 3);
assert.equal(movements[2][1], true);
await triggerBoomingBladeMovement({options, teleport: false});
assert.equal(reads, 0);
console.log("Movement hooks: per-token paths, area crossings, teleport destinations and no deprecated reads OK");
