import { publishedCovers } from "./published-covers.mjs";

const moduleId = "khuzoe-hud";
const wikiId = "cripta-wiki-sync";
const channel = `module.${moduleId}`;
const moduleFolder = `modules/${moduleId}`;
const folder = `${moduleFolder}/storage`;
const cache = new Map();
const lookups = new Map();
const verifiedBanners = new Map();
const cornerStyles = new Map();
const replacingBanners = new WeakSet();
const cornerWidth = .30;
const cornerHeight = .20;
// In an actor series only activity headings need the wiki artwork layout.
// Markers attached directly to subsequent chat messages belong to the byline.
const suppressedBanner = "[data-khhud-repeat-ability], [data-khhud-obsolete-attack], [data-khhud-roll-follow] > khhud-wiki-banner";
const waiting = [];
const noBanner = Promise.resolve(null);
let running = 0;
let preparingStorage;

// When scrolling through a page of history, only nearby banners enter this queue.
async function limited(task) {
  if (running >= 3) await new Promise(resolve => waiting.push(resolve));
  else running++;
  try { return await task(); }
  finally { if (waiting.length) waiting.shift()(); else running--; }
}

function context(actor) {
  const wiki = game.modules.get(wikiId);
  if (!wiki?.active || !wiki.api?.getActorCardUrl) return;
  const session = wiki.api.calendar.getContext();
  const id = actor?.token?.actorId || actor?.id;
  if (!session.authenticated || !id || actor.pack) return;
  const campaign = wiki.api.wikiDataService.getCampaignId();
  return { api: wiki.api, campaign, id, key: JSON.stringify([game.user.id, session.identityVersion, campaign, game.world.id, id]) };
}

function filename(ctx, url) {
  // Stable on HTTP Foundry installations too. Include the complete media URL
  // (and its revision) so replacing a wiki card never overwrites an in-use image.
  let hash = 2166136261;
  for (const char of JSON.stringify([ctx.campaign, game.world.id, ctx.id, url])) hash = Math.imul(hash ^ char.charCodeAt(0), 16777619);
  return `wiki-card-${ctx.id.replace(/[^a-zA-Z0-9_-]/g, "")}-${(hash >>> 0).toString(16)}.webp`;
}

function lookup(actor, ctx) {
  const previous = lookups.get(ctx.key);
  if (previous && previous.until > Date.now()) return previous.promise;
  const entry = { until: Infinity };
  entry.promise = ctx.api.getActorCardUrl(actor).then(url => {
    entry.until = Date.now() + (url ? 30 : 5) * 60000;
    return url;
  }).catch(() => { entry.until = Date.now() + 60000; return null; });
  lookups.set(ctx.key, entry);
  if (lookups.size > 512) lookups.delete(lookups.keys().next().value);
  return entry.promise;
}

async function ensureStorageFolder(picker) {
  // List the module's few directories, not every banner already in storage.
  const exists = async () => (await picker.browse("data", moduleFolder, { type: "folder" })).dirs.includes(folder);
  if (await exists()) return;
  try {
    await picker.createDirectory("data", folder);
  } catch (error) {
    // Another GM may have created it between the browse and the mkdir.
    if (!await exists()) throw error;
  }
}

async function saveBanner(remote, name, current) {
  const picker = CONFIG.ux.FilePicker;
  preparingStorage ??= ensureStorageFolder(picker).finally(() => { preparingStorage = undefined; });
  await preparingStorage;
  if (!game.user.isGM || !current()) return;
  const response = await fetch(remote, { credentials: "omit", signal: AbortSignal.timeout(15000) });
  if (!response.ok) return;
  const bitmap = await createImageBitmap(await response.blob());
  const canvas = document.createElement("canvas");
  try {
    const scale = Math.min(1, 1000 / Math.max(bitmap.width, bitmap.height));
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    canvas.getContext("2d").drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  } finally { bitmap.close(); }
  const blob = await new Promise(resolve => canvas.toBlob(resolve, "image/webp", .88));
  if (!blob || !game.user.isGM || !current()) return;
  const file = new File([blob], name, { type: "image/webp" });
  const result = await picker.uploadPersistent(moduleId, "", file, {}, { notify: false });
  return Boolean(result?.path);
}

async function decode(url) {
  const image = new Image();
  image.decoding = "async";
  image.src = url;
  // Foundry disk routes are root-relative. Bound their probe so a stalled
  // local server cannot prevent the existing remote fallback from running.
  const timer = url.startsWith("/") ? setTimeout(() => image.removeAttribute("src"), 15000) : undefined;
  try {
    await image.decode();
    return image;
  } finally { clearTimeout(timer); }
}

// The actor lookup authorizes the URL. Both the actor card and a published
// cover can then reuse the same successful image check (including one in flight).
function verifyBanner(url) {
  const cached = verifiedBanners.get(url);
  if (cached && cached.until > Date.now()) return cached.request;
  const entry = { until: Date.now() + 30 * 60000 };
  const request = decode(url).then(image => {
    if (image.naturalHeight) entry.ratio = String(image.naturalWidth / image.naturalHeight);
    return url;
  }).catch(error => {
    if (verifiedBanners.get(url)?.request === request) verifiedBanners.delete(url);
    throw error;
  });
  if (!cached && verifiedBanners.size >= 256) verifiedBanners.delete(verifiedBanners.keys().next().value);
  entry.request = request;
  verifiedBanners.set(url, entry);
  return request;
}

export function wikiBanner(actor) {
  const ctx = context(actor);
  if (!ctx) return noBanner;
  const cached = cache.get(ctx.key);
  if (cached && cached.until > Date.now()) return cached.promise;
  const entry = { until: Infinity };
  const current = () => context(actor)?.key === ctx.key;
  entry.promise = limited(async () => {
    if (!current()) return null;
    // Always check the current player's wiki access before trying the disk copy.
    const remote = await lookup(actor, ctx);
    if (!remote || !current()) return null;
    const name = filename(ctx, remote);
    const local = foundry.utils.getRoute(`${folder}/${name}`);
    const localImage = await verifyBanner(local).catch(() => null);
    if (localImage) return current() ? localImage : null;
    if (!current()) return null;
    if (game.user.isGM) {
      if (await saveBanner(remote, name, current).catch(() => false)) {
        const ready = await verifyBanner(local).catch(() => null);
        if (ready) return current() ? ready : null;
      }
    } else if (game.users.activeGM) {
      game.socket.emit(channel, { action: "cacheWikiBanner", actorId: ctx.id, campaign: ctx.campaign, name });
    }
    const ready = await verifyBanner(remote);
    entry.remote = true;
    return current() ? ready : null;
  }).then(url => {
    entry.until = Date.now() + (url && !entry.remote ? 30 * 60000 : 5 * 60000);
    return url;
  }).catch(() => { entry.until = Date.now() + 60000; return null; });
  cache.set(ctx.key, entry);
  if (cache.size > 512) for (const [key, value] of cache) {
    if (value.until !== Infinity && key !== ctx.key) { cache.delete(key); break; }
  }
  return entry.promise;
}

// The GM shares the cover image with the public chat card. Prefer the Foundry
// copy. The only remote fallback is Wiki Sync's plain media route with a revision.
const coverFile = /^wiki-card-[a-zA-Z0-9_-]+-[a-f0-9]{1,8}\.webp$/;
function sharedCoverUrl(ref) {
  if (typeof ref !== "string") return;
  if (coverFile.test(ref)) return foundry.utils.getRoute(`${folder}/${ref}`);
  const url = URL.parse(ref);
  if (url?.origin === "https://sigillo-api.khuzoe.workers.dev" && url.pathname.startsWith("/media/campaigns/")
    && !url.username && !url.password && !url.hash && [...url.searchParams.keys()].every(key => key === "rev")) return url.href;
}

export async function sharedWikiCover(actor) {
  const image = await wikiBanner(actor);
  if (!image) return;
  const file = image.split("/").at(-1);
  if (coverFile.test(file) && sharedCoverUrl(file) === image) return file;
  return sharedCoverUrl(image);
}

const borrowers = new Map();
const published = publishedCovers(() => game.messages.values(), sharedCoverUrl, actor => {
  for (const marker of Array.from(borrowers.get(actor) ?? [])) {
    marker.reset();
    if (marker.isConnected && marker.nearChat) marker.refresh();
  }
});

let nearby, compactNearby;
class HistoryChevron extends HTMLElement {
  connectedCallback() { compactNearby.observe(this); }
  disconnectedCallback() { compactNearby.unobserve(this); this.nearChat = false; }
}
function updateNearbyBanners(entries) {
  for (const { target, isIntersecting } of entries) {
    if (target.localName === "khhud-history-chevron") {
      // An activity's original artwork host is inside the folded body.
      target.nearChat = isIntersecting;
      if (isIntersecting) target.closest(".chat-message")?.querySelector("khhud-wiki-banner")?.refresh();
      continue;
    }
    const marker = target.querySelector(":scope > khhud-wiki-banner");
    if (!marker) continue;
    marker.nearHost = isIntersecting;
    if (isIntersecting && !marker.closest("[data-khhud-folded]")) marker.refresh();
  }
}

function needsLightInk(r, g, b) {
  function linearChannel(channel) {
    const srgb = channel / 255;
    return srgb <= .04045 ? srgb / 12.92 : ((srgb + .055) / 1.055) ** 2.4;
  }
  return .2126 * linearChannel(r) + .7152 * linearChannel(g) + .0722 * linearChannel(b) < .20;
}

// Read only the source rectangle used by the CSS crop, once per banner.
function sampleCornerStyle(image) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 12;
  const ctx = canvas.getContext("2d");
  // Transparent regions are displayed over the banner's dark binding.
  ctx.fillStyle = "#191a24";
  ctx.fillRect(0, 0, 12, 12);
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(image, 0, 0, image.naturalWidth * cornerWidth, image.naturalHeight * cornerHeight, 0, 0, 12, 12);
  const pixels = ctx.getImageData(0, 0, 12, 12).data;
  let dark = 0;
  for (let i = 0; i < pixels.length; i += 4) {
    if (needsLightInk(pixels[i], pixels[i + 1], pixels[i + 2])) dark++;
  }
  const fraction = dark / (pixels.length / 4);
  const edge = [0, 1, 2].map(channel => {
    let sum = 0;
    for (let i = pixels.length - canvas.width * 4 + channel; i < pixels.length; i += 4) sum += pixels[i];
    return Math.round(sum / canvas.width);
  });
  return { lightBody: fraction >= .5, outline: fraction > .10 && fraction < .90,
    foot: `rgb(${edge.join(" ")})` };
}

function styleCorner(texture, image) {
  const src = image.currentSrc || image.src;
  let style = cornerStyles.get(src);
  if (!style) {
    try {
      style = sampleCornerStyle(image);
    } catch {
      // The image can still be displayed. Outline the text when its pixels cannot be read.
      style = { lightBody: true, outline: true, foot: "#191a24" };
    }
    if (cornerStyles.size >= 256) cornerStyles.delete(cornerStyles.keys().next().value);
    cornerStyles.set(src, style);
  }
  texture.toggleAttribute("data-khhud-light-body", style.lightBody);
  texture.toggleAttribute("data-khhud-outline-body", style.outline);
  texture.firstElementChild.style.objectViewBox = `inset(0 ${(1 - cornerWidth) * 100}% ${(1 - cornerHeight) * 100}% 0)`;
  if (texture.firstElementChild.getAttribute("src") !== src || texture.dataset.khhudFoot !== style.foot) {
    texture.firstElementChild.src = src;
    texture.dataset.khhudFoot = style.foot;
    texture.parentElement.style.setProperty("--khhud-art-foot", style.foot);
    texture.dispatchEvent(new Event("khhud-roll-surface-changed", { bubbles: true }));
  }
}

// Cached URLs for a screenful of messages can settle in the same turn. Check
// their original, published portraits before any cover writes invalidate layout.
const readyBanners = new Map();
function flushReadyBanners() {
  const batch = Array.from(readyBanners);
  readyBanners.clear();
  const writes = [];
  for (const [marker, { request, url }] of batch) {
    if (marker.request !== request || !marker.isConnected) continue;
    if (!marker.nearChat || marker.closest(suppressedBanner)) {
      marker.request = null;
      continue;
    }
    const permitted = !!url && marker.allowed();
    writes.push(() => {
      if (marker.request !== request || !marker.isConnected) return;
      if (permitted) marker.show(url);
      else if (!url && marker.borrowedActor) marker.clearArtwork();
      else marker.reset();
    });
  }
  for (const write of writes) write();
}

class WikiBanner extends HTMLElement {
  get nearChat() {
    const folded = this.host?.closest("[data-khhud-folded]");
    return folded ? !!folded.querySelector(":scope > .khhud-history-toggle > khhud-history-chevron")?.nearChat : this.nearHost;
  }
  connectedCallback() {
    this.host = this.parentElement;
    nearby.observe(this.host);
    this.nearHost = replacingBanners.has(this.message);
    if (this.nearChat) this.refresh();
  }
  disconnectedCallback() {
    nearby.unobserve(this.host);
    // Foundry replaces the old ChatMessage element and connects the new one in
    // the same turn. Restore its authorized banner before the next paint.
    if (this.nearChat && this.cover) {
      replacingBanners.add(this.message);
      queueMicrotask(() => replacingBanners.delete(this.message));
    }
    this.reset();
  }
  reset() {
    readyBanners.delete(this);
    this.stopBorrowing();
    this.wikiRequest = this.playerRequest = null;
    this.request = null;
    this.sharedRequest = null;
    this.clearArtwork();
  }
  stopBorrowing() {
    if (this.borrowedActor) {
      const markers = borrowers.get(this.borrowedActor);
      markers.delete(this);
      if (!markers.size) borrowers.delete(this.borrowedActor);
      this.borrowedActor = null;
    }
  }
  clearArtwork() {
    this.host.removeAttribute("data-khhud-wiki");
    this.cover?.remove();
    this.cover = null;
    this.applyImage = null;
    const message = this.texture?.closest(".chat-message");
    this.texture?.parentElement?.style.removeProperty("--khhud-art-foot");
    this.texture?.remove();
    this.texture = null;
    message?.dispatchEvent(new Event("khhud-roll-surface-changed", { bubbles: true }));
  }
  actorCover() {
    const wiki = wikiBanner(this.actor);
    const actor = this.actor?.token?.actorId || this.actor?.id;
    if (!actor || game.user.isGM) return wiki;
    if (this.wikiRequest === wiki) return this.playerRequest;
    this.stopBorrowing();
    this.wikiRequest = wiki;
    const request = wiki.then(async url => {
      if (url || this.playerRequest !== request || !this.isConnected) return url;
      if (!borrowers.has(actor)) borrowers.set(actor, new Set());
      borrowers.get(actor).add(this);
      this.borrowedActor = actor;
      for (const image of published.forActor(actor)) {
        if (this.playerRequest !== request) break;
        const ready = await verifyBanner(image).catch(() => null);
        if (ready) return ready;
      }
      return null;
    });
    this.playerRequest = request;
    return request;
  }
  async refresh() {
    if (!this.isConnected) return;
    const eligible = this.nearChat && !this.closest(suppressedBanner);
    if ((this.cover || eligible) && !this.allowed()) return this.reset();
    if (!eligible) return;
    const request = this.sharedCover
      ? (this.sharedRequest ??= verifyBanner(this.sharedCover).catch(() => this.actor && this.actorCover()))
      : this.actorCover();
    if (this.request === request) {
      const image = this.cover?.firstElementChild;
      if (image?.naturalHeight && !this.hasTexture(image)) this.paintTexture(image);
      return;
    }
    this.request = request;
    const url = await request;
    if (this.request !== request || !this.isConnected) return;
    if (!readyBanners.size) queueMicrotask(flushReadyBanners);
    readyBanners.set(this, { request, url });
  }
  show(url) {
    const message = this.host.closest(".chat-message");
    const header = message?.querySelector(":scope > .message-header");
    if (!header || (this.host === message && message.querySelector(".khhud-banner"))) return this.reset();
    const ratio = verifiedBanners.get(url)?.ratio;
    if (ratio && message.style.getPropertyValue("--khhud-cover-ratio") !== ratio)
      message.style.setProperty("--khhud-cover-ratio", ratio);
    if (message.hasAttribute("data-khhud-roll-follow") && !this.cover) {
      // Followers keep their activity art. Their actor cover and body texture
      // belong to the group head. Recheck the cached URL if this row is promoted.
      this.host.setAttribute("data-khhud-wiki", "");
      this.request = null;
      return;
    }
    if (!this.cover?.isConnected) {
      header.querySelector(":scope > .khhud-wiki-cover")?.remove();
      this.cover = document.createElement("span");
      this.cover.className = "khhud-wiki-cover";
      const image = new Image();
      image.alt = "";
      image.decoding = "async";
      const applyImage = () => {
        if (image !== this.cover?.firstElementChild || !image.naturalHeight || message.hasAttribute("data-khhud-folded")
          || !this.nearHost || this.closest(suppressedBanner)) return;
        if (!this.allowed()) return this.reset();
        this.paintTexture(image);
      };
      this.applyImage = applyImage;
      image.addEventListener("load", () => {
        // Memory-cached images can already have been painted below. A no-op
        // load publishes nothing and needs no second layout visibility read.
        if (!this.hasTexture(image)) applyImage();
      });
      this.cover.append(image);
      if (this.authorName) {
        const author = document.createElement("span");
        author.textContent = this.authorName;
        this.cover.append(author);
      }
      header.prepend(this.cover);
      image.src = url;
      if (image.naturalHeight) this.paintTexture(image);
    } else if (this.cover.firstElementChild.getAttribute("src") !== url) {
      this.cover.firstElementChild.src = url;
    }
    this.host.setAttribute("data-khhud-wiki", "");
  }
  hasTexture(image) {
    return this.texture?.firstElementChild.getAttribute("src") === (image.currentSrc || image.src);
  }
  paintTexture(image) {
    const message = this.host.closest(".chat-message");
    if (!this.nearHost || !message || message.hasAttribute("data-khhud-folded")) return;
    const ratio = String(image.naturalWidth / image.naturalHeight);
    if (message.style.getPropertyValue("--khhud-cover-ratio") !== ratio) message.style.setProperty("--khhud-cover-ratio", ratio);
    const surface = this.host === message ? message : this.host.closest(".message-content");
    if (!surface || (surface !== message && !this.host.querySelector(":scope > .khhud-ability-image"))) return;
    if (!this.texture) {
      this.texture = document.createElement("span");
      this.texture.className = "khhud-banner-texture";
      this.texture.setAttribute("aria-hidden", "true");
      const crop = new Image();
      crop.alt = "";
      crop.decoding = "async";
      this.texture.append(crop);
      surface.append(this.texture);
    }
    if (!this.hasTexture(image)) styleCorner(this.texture, image);
  }
}

export function attachWikiBanner(host, actor, message, allowed, cover) {
  const sharedCover = sharedCoverUrl(cover);
  if ((!sharedCover && (!["character", "npc"].includes(actor?.type) || (game.user.isGM && !game.modules.get(wikiId)?.active)))
    || host.querySelector(":scope > khhud-wiki-banner")) return;
  const marker = document.createElement("khhud-wiki-banner");
  marker.setAttribute("aria-hidden", "true");
  marker.actor = actor;
  marker.message = message;
  marker.sharedCover = sharedCover;
  marker.authorName = message.author?.name;
  marker.allowed = () => message.isContentVisible && (!allowed || allowed());
  host.append(marker);
}

export function wikiActorForSummary(speaker) {
  if (!speaker) return;
  if (speaker.wikiActorId) return game.actors.get(speaker.wikiActorId)
    ?? { id: speaker.wikiActorId, type: speaker.wikiActorType ?? "npc" };
  // Old public summaries carry only a display name and a published token image.
  // Match the Actor ID embedded in that token, including when its revision changed.
  if (typeof speaker.name !== "string" || typeof speaker.img !== "string") return;
  if (!game.modules.get(wikiId)?.active) return;
  const actor = game.actors.getName(speaker.name);
  const token = URL.parse(speaker.img, document.baseURI);
  const prototype = URL.parse(actor?.prototypeToken?.texture?.src ?? "", document.baseURI);
  const match = token?.pathname.match(/\/managed-actors\/([^/]+)\/([^/]+)\/base\/[^/]+$/);
  if (match?.[1] !== game.world.id.toLowerCase()) return;
  if (actor && token.origin === prototype?.origin && match[2] === actor.id.toLowerCase()) return actor;
  // Wiki Sync accepts an actor identity and checks it with the viewer's own login.
  if (sharedCoverUrl(speaker.img) && /^[a-z0-9]{16}$/.test(match[2])) return { id: match[2], type: "npc" };
}

function refreshSession() {
  cache.clear();
  lookups.clear();
  verifiedBanners.clear();
  published.clear();
  for (const marker of document.querySelectorAll("khhud-wiki-banner")) {
    marker.reset();
    nearby.unobserve(marker.host);
    nearby.observe(marker.host);
  }
  for (const chevron of document.querySelectorAll("khhud-history-chevron")) {
    compactNearby.unobserve(chevron);
    compactNearby.observe(chevron);
  }
}

async function cacheRequestedBanner(packet) {
  if (game.user.id !== game.users.activeGM?.id || packet?.action !== "cacheWikiBanner" || typeof packet.actorId !== "string" || typeof packet.name !== "string") return;
  const actor = game.actors.get(packet.actorId);
  const ctx = actor && context(actor);
  if (!ctx || ctx.campaign !== packet.campaign) return;
  const remote = await limited(() => lookup(actor, ctx));
  if (remote && context(actor)?.key === ctx.key && filename(ctx, remote) === packet.name) await wikiBanner(actor);
}

export function registerWikiBanners() {
  // Give tall open cards more lead time. The same distance in 58px banners
  // would start a whole screenful of extra covers during a single gesture.
  compactNearby = new IntersectionObserver(updateNearbyBanners, { rootMargin: "140px", scrollMargin: "140px" });
  nearby = new IntersectionObserver(updateNearbyBanners, { rootMargin: "1800px 140px 140px", scrollMargin: "1800px 140px 140px" });
  customElements.define("khhud-wiki-banner", WikiBanner);
  customElements.define("khhud-history-chevron", HistoryChevron);
  Hooks.on("khuzoeWikiSync.authChanged", refreshSession);
  Hooks.on("updateSetting", setting => { if (setting.key === `${wikiId}.campaignId`) refreshSession(); });
  Hooks.on("createChatMessage", doc => published.update(doc));
  Hooks.on("updateChatMessage", doc => published.update(doc));
  Hooks.on("deleteChatMessage", doc => published.update(doc, true));
  // Wiki Sync registers its API on ready. History can already be in view at that point.
  Hooks.once("ready", () => {
    queueMicrotask(refreshSession);
    game.socket.on(channel, cacheRequestedBanner);
  });
}
