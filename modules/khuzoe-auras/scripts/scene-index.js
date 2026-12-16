// Index document IDs only. Reading token.actor would materialize synthetic
// actors in scenes the user has not visited. Keep one entry per token so
// replacing/removing one copy never loses another in the same scene.
export class SceneIndex {
  #byActor = new Map();
  #byScene = new Map();

  rebuild(scenes) {
    this.#byActor.clear();
    this.#byScene.clear();
    for (const scene of scenes ?? []) this.index(scene);
  }

  index(scene) {
    if (!scene?.id) return;
    this.drop(scene);
    for (const token of scene.tokens ?? []) this.upsert(token, scene);
  }

  drop(scene) {
    const ids = this.#byScene.get(scene?.id);
    if (!ids) return;
    for (const [id, actorId] of ids) this.#remove(scene.id, id, actorId);
    this.#byScene.delete(scene.id);
  }

  #remove(sceneId, tokenId, actorId) {
    const group = this.#byActor.get(actorId);
    const tokens = group?.get(sceneId);
    if (!tokens) return;
    tokens.delete(tokenId);
    if (!tokens.size) group.delete(sceneId);
    if (!group.size) this.#byActor.delete(actorId);
  }

  remove(token, scene = token?.parent) {
    const ids = this.#byScene.get(scene?.id);
    if (!ids?.has(token.id)) return;
    this.#remove(scene.id, token.id, ids.get(token.id));
    ids.delete(token.id);
    if (!ids.size) this.#byScene.delete(scene.id);
  }

  upsert(token, scene = token?.parent) {
    if (!scene?.id || !token?.id) return;
    const actorId = token.actorId;
    let ids = this.#byScene.get(scene.id);
    if (ids?.get(token.id) === actorId) return;
    if (ids?.has(token.id)) this.#remove(scene.id, token.id, ids.get(token.id));
    if (!actorId) {
      ids?.delete(token.id);
      if (!ids?.size) this.#byScene.delete(scene.id);
      return;
    }
    if (!ids) this.#byScene.set(scene.id, ids = new Map());
    ids.set(token.id, actorId);
    let scenes = this.#byActor.get(actorId);
    if (!scenes) this.#byActor.set(actorId, scenes = new Map());
    let tokens = scenes.get(scene.id);
    if (!tokens) scenes.set(scene.id, tokens = new Set());
    tokens.add(token.id);
  }

  *scenesFor(actor, scenes) {
    const matches = this.#byActor.get(actor?.id);
    if (!matches) return;
    for (const id of matches.keys()) {
      const scene = scenes.get(id);
      if (scene) yield scene;
    }
  }
}
