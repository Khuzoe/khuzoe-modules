// HOVER reveals the dossier. Only the GM's Action Bar eye requests privacy
// from Foundry, so ordinary token configuration cannot unpublish a dossier.
export const NPC_VISIBILITY_SETTING = "npcDossierVisibilitySync";
// Foundry mutates operation options (including parentUuid). Use a fresh copy
// for every write so a scene context cannot leak into the next world Actor.
const INTERNAL = Object.freeze({ criptaWikiSyncCommand: true, criptaNpcDossierVisibility: true });

// Pending jobs saved before 0.11.50 were exclusively publication requests.
const targetOf = job => job.visibility ?? "public";
const validProfile = profile => ["public", "dm"].includes(profile?.visibility?.state)
  && Number.isInteger(profile.revision) && profile.revision >= 0;

function changedValue(changes, path) {
  if (Object.hasOwn(changes, path)) return changes[path];
  let value = changes;
  for (const key of path.split(".")) {
    if (!value || !Object.hasOwn(value, key)) return undefined;
    value = value[key];
  }
  return value;
}

export class NpcDossierVisibilitySync {
  constructor({ game, campaignId, canPush, canPull, isManaged, readState, writeState, request, report, timers = globalThis }) {
    Object.assign(this, { game, campaignId, canPush, canPull, isManaged, readState, writeState, request, report, timers });
    this.queue = Promise.resolve(); this.pendingTimers = new Map(); this.failures = new Map();
    this.incoming = new Map();
  }
  get hover() { return globalThis.CONST?.TOKEN_DISPLAY_MODES?.HOVER ?? 30; }
  get ownerHover() { return globalThis.CONST?.TOKEN_DISPLAY_MODES?.OWNER_HOVER ?? 20; }
  identity(actor) {
    const campaignId = this.campaignId(), worldId = this.game.world.id, actorId = actor.id;
    return { campaignId, worldId, actorId, key: `${campaignId}:${worldId}:${actorId}` };
  }
  eligible(actor) { return actor?.type === "npc" && !actor.isToken && !actor.pack && this.game.actors.get(actor.id) === actor && this.isManaged(actor); }
  run(action) {
    const result = this.queue.then(action);
    this.queue = result.catch(error => this.report(error));
    return this.queue;
  }
  onActorUpdate(actor, changes = {}, options, userId) {
    return this.onChange(actor, changedValue(changes, "prototypeToken.displayName"), { kind: "prototype" }, options, userId);
  }
  onTokenUpdate(token, changes = {}, options, userId) {
    return this.onChange(this.game.actors.get(token.actorId), changedValue(changes, "displayName"), { kind: "token", sceneId: token.parent?.id, tokenId: token.id }, options, userId);
  }
  onChange(actor, value, source, options = {}, userId) {
    if (value === undefined || options.criptaWikiSyncCommand || options.khuzoeTokenizerSave
      || !this.game.users.get(userId)?.isGM || !this.eligible(actor) || !this.canPush(actor)) return Promise.resolve(false);
    const identity = this.identity(actor);
    const { key } = identity;
    const limitName = source.kind === "token" && options.khuzoeMonsterHud === true && Number(value) === this.ownerHover;
    const visibility = Number(value) === this.hover ? "public" : limitName ? "dm" : null;
    // Foundry already changed the token, even if an earlier HTTP request is
    // still running. Don't let its response overwrite the newer click.
    if (visibility) this.incoming.set(key, source);
    return this.run(async () => {
      if (visibility && this.incoming.get(key) !== source) return;
      if (visibility) this.incoming.delete(key);
      if (!this.canPush(actor) || !this.eligible(actor) || this.identity(actor).key !== key) return;
      const state = this.readState();
      const previous = state.pending?.[key];
      if (!visibility || this.sourceMode(actor, source) !== Number(value)) {
        if (previous && !this.matchesSource(actor, previous)) await this.clear(previous);
        return;
      }
      if (!previous || targetOf(previous) !== visibility || !this.matchesSource(actor, previous)) {
        const revision = state.applied?.[key]?.revision;
        const job = { ...identity, id: crypto.randomUUID(), source, visibility,
          ...(Number.isInteger(revision) ? { expectedRevision: revision } : {}) };
        await this.writeState({ ...state, pending: { ...state.pending, [key]: job },
          initialHoverChecked: { ...state.initialHoverChecked, [key]: true } });
        this.cancelRetry(key);
      }
      this.schedule(key, 350);
    });
  }
  matchesSource(actor, job) {
    const mode = this.sourceMode(actor, job.source);
    return targetOf(job) === "dm" ? mode === this.ownerHover : targetOf(job) === "public" && mode === this.hover;
  }
  sourceMode(actor, source) {
    if (source.kind === "prototype") return Number(actor.prototypeToken?.displayName);
    const token = this.game.scenes.get(source.sceneId)?.tokens.get(source.tokenId);
    return token?.actorId === actor.id ? Number(token.displayName) : undefined;
  }
  existingHoverSource(actor) {
    if (Number(actor.prototypeToken?.displayName) === this.hover) return { kind: "prototype" };
    for (const scene of this.game.scenes) {
      const token = Array.from(scene.tokens).find(token => token.actorId === actor.id && Number(token.displayName) === this.hover);
      if (token) return { kind: "token", sceneId: scene.id, tokenId: token.id };
    }
    return null;
  }
  hasPending(actor) {
    const { key } = this.identity(actor);
    return this.incoming.has(key) || Boolean(this.readState().pending?.[key]);
  }
  async initializeHover(actor, profile) {
    // An explicit wiki choice, including DM-only, wins over stale names at
    // startup. Only actors without a profile still need the old import.
    if (profile || !this.eligible(actor) || !this.canPull(actor) || !this.canPush(actor)) return;
    const identity = this.identity(actor), state = this.readState();
    if (state.initialHoverChecked?.[identity.key] || state.applied?.[identity.key] || this.hasPending(actor)) return;
    const source = this.existingHoverSource(actor);
    const pending = { ...state.pending };
    if (source) pending[identity.key] = { ...identity, id: crypto.randomUUID(), source, visibility: "public", expectedRevision: 0 };
    // The one-time receipt and durable job are saved together. Subsequent wiki
    // edits to DM visibility must not be undone by this startup reconciliation.
    await this.writeState({ ...state, pending, initialHoverChecked: { ...state.initialHoverChecked, [identity.key]: true } });
    if (source) this.schedule(identity.key, 500);
  }
  schedule(key, delay) {
    if (this.pendingTimers.has(key)) return;
    this.pendingTimers.set(key, this.timers.setTimeout(() => {
      this.pendingTimers.delete(key);
      return this.run(() => this.flush(key));
    }, delay));
  }
  resume() {
    for (const [key, job] of Object.entries(this.readState().pending || {})) {
      const actor = this.game.actors.get(job.actorId);
      if (job.campaignId === this.campaignId() && job.worldId === this.game.world.id && this.canPush(actor)) this.schedule(key, 500);
    }
  }
  current(job, actor) {
    return job.campaignId === this.campaignId() && job.worldId === this.game.world.id && this.eligible(actor) && this.canPush(actor)
      && this.readState().pending?.[job.key]?.id === job.id;
  }
  valid(job, actor) {
    return this.current(job, actor) && !this.incoming.has(job.key) && this.matchesSource(actor, job);
  }
  async discardCancelled(job, actor) {
    if (job.campaignId === this.campaignId() && job.worldId === this.game.world.id && this.canPush(actor)
      && (!this.eligible(actor) || !this.matchesSource(actor, job))) await this.clear(job);
  }
  cancelRetry(key) {
    this.failures.delete(key);
    this.timers.clearTimeout(this.pendingTimers.get(key));
    this.pendingTimers.delete(key);
  }
  async clear(job) {
    const state = this.readState();
    if (state.pending?.[job.key]?.id !== job.id) return;
    const pending = { ...state.pending }; delete pending[job.key];
    await this.writeState({ ...state, pending, initialHoverChecked: { ...state.initialHoverChecked, [job.key]: true } });
    this.cancelRetry(job.key);
  }
  async resolveConflict(job, actor, profile) {
    if (!this.current(job, actor)) return;
    await this.clear(job);
    this.report(Object.assign(new Error("Il dossier è cambiato sulla wiki. Verifica la visibilità prima di riprovare."), { status: 409 }));
    if (!this.canPull(actor) || this.hasPending(actor) || this.identity(actor).key !== job.key) return;
    const latest = profile ?? await this.request(job);
    // The local eye already moved. Restore the current wiki choice even if it
    // matches the last recorded visibility and only the revision changed.
    if (this.identity(actor).key === job.key) return this.applyProfile(actor, latest, { force: true });
  }
  async confirm(job, actor, profile) {
    // A second click during the POST needs the confirmed revision as its base.
    const changed = await this.applyProfile(actor, profile, { job });
    await this.clear(job);
    return changed;
  }
  async flush(key) {
    let job = this.readState().pending?.[key];
    if (!job) return;
    const actor = this.game.actors.get(job.actorId);
    if (!this.valid(job, actor)) return this.discardCancelled(job, actor);
    const visibility = targetOf(job);
    try {
      let profile = await this.request(job);
      if (!this.valid(job, actor)) return this.discardCancelled(job, actor);
      if (!validProfile(profile) || profile.revision < (job.expectedRevision ?? 0)) throw new Error("Revisione del dossier non disponibile.");
      if (profile.visibility.state !== visibility) {
        // A retry after a lost response must respect any subsequent wiki edit.
        if (job.expectedRevision !== undefined && job.expectedRevision !== profile.revision) {
          return this.resolveConflict(job, actor, profile);
        }
        if (job.expectedRevision === undefined) {
          job = { ...job, expectedRevision: profile.revision };
          const state = this.readState(); await this.writeState({ ...state, pending: { ...state.pending, [key]: job } });
        }
        if (!this.valid(job, actor)) return this.discardCancelled(job, actor);
        profile = await this.request(job, { expectedRevision: job.expectedRevision, data: { visibility: { state: visibility } } });
        if (!validProfile(profile) || profile.visibility.state !== visibility) throw new Error("Il Worker non ha confermato la visibilità del dossier.");
      }
      if (!this.current(job, actor)) return this.discardCancelled(job, actor);
      await this.confirm(job, actor, profile);
    } catch (error) {
      if (error.status === 409) return this.resolveConflict(job, actor);
      if ([400, 401, 403, 404].includes(error.status)) {
        await this.clear(job); this.report(error); return;
      }
      const attempts = this.failures.get(key) || 0; this.failures.set(key, attempts + 1);
      this.schedule(key, Math.min(300000, 60000 * 2 ** Math.min(attempts, 3)));
      if (!attempts) this.report(error);
    }
  }
  pull(actor, profile) {
    const key = this.identity(actor).key;
    return this.run(async () => {
      if (this.identity(actor).key !== key) return false;
      await this.initializeHover(actor, profile);
      if (this.identity(actor).key !== key) return false;
      // A newer live revision settles an outstanding retry immediately.
      const pending = this.readState().pending?.[key];
      if (pending && validProfile(profile) && Number.isInteger(pending.expectedRevision)
        && profile.revision > pending.expectedRevision && this.canPull(actor) && this.valid(pending, actor)) {
        return profile.visibility.state === targetOf(pending)
          ? this.confirm(pending, actor, profile)
          : this.resolveConflict(pending, actor, profile);
      }
      return this.applyProfile(actor, profile);
    });
  }
  async applyProfile(actor, profile, { job = null, force = false } = {}) {
    if (!validProfile(profile) || !this.eligible(actor) || (!job && !this.canPull(actor))) return false;
    const identity = this.identity(actor);
    if (!job) {
      const pending = this.readState().pending?.[identity.key];
      if (pending) await this.discardCancelled(pending, actor);
      if (this.hasPending(actor)) return false;
    }
    const state = this.readState(), previous = state.applied?.[identity.key];
    if (previous && profile.revision < previous.revision) return false;
    const visibility = profile.visibility.state;
    const changed = force || Boolean(job) || previous?.visibility !== visibility || !previous?.applied;
    const active = () => this.canPull(actor) && this.identity(actor).key === identity.key && !this.incoming.has(identity.key)
      && (!job || this.matchesSource(actor, job));
    if (changed) await this.applyNameDisplay(actor, visibility, active);
    const applied = active();
    if (job ? !this.current(job, actor) : !applied) return false;
    const next = { revision: profile.revision, visibility, applied };
    if (JSON.stringify(previous) !== JSON.stringify(next)) {
      const fresh = this.readState();
      await this.writeState({ ...fresh, applied: { ...fresh.applied, [identity.key]: next },
        initialHoverChecked: { ...fresh.initialHoverChecked, [identity.key]: true } });
    }
    return changed && applied;
  }
  async applyNameDisplay(actor, visibility, active) {
    const displayName = visibility === "public" ? this.hover : this.ownerHover;
    const always = globalThis.CONST?.TOKEN_DISPLAY_MODES?.ALWAYS ?? 50;
    // Keep already restricted modes (especially NONE) when making a dossier private.
    const needsUpdate = mode => visibility === "public" ? Number(mode) !== this.hover
      : Number(mode) === this.hover || Number(mode) === always;
    if (!active()) return;
    if (needsUpdate(actor.prototypeToken?.displayName)) {
      await actor.update({ "prototypeToken.displayName": displayName }, { ...INTERNAL });
      if (active() && Number(actor.prototypeToken?.displayName) !== displayName) throw new Error("Foundry non ha confermato la visibilità del nome del token predefinito.");
    }
    for (const scene of this.game.scenes) {
      if (!active()) return;
      const updates = Array.from(scene.tokens).filter(token => token.actorId === actor.id && needsUpdate(token.displayName))
        .map(token => ({ _id: token.id, displayName }));
      if (!updates.length) continue;
      await scene.updateEmbeddedDocuments("Token", updates, { ...INTERNAL });
      if (active() && updates.some(update => Number(scene.tokens.get(update._id)?.displayName) !== displayName)) throw new Error("Foundry non ha confermato la visibilità del nome di alcuni token nella scena.");
    }
  }
}
