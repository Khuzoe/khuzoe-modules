// Only the elected GM writes the world mirror. The Item keeps its canonical img
// for editing, command conflict checks, and exports back to the site.
export const SITE_ICON_FLAG = "siteItemIcon";
const BATCH_SIZE = 80;
const RETRY_DELAY = 5_000;
const MAX_RETRY_DELAY = 300_000;

export function iconEtag(value) {
    return String(value || "").trim().replace(/^"([^"]+)"$/, "$1");
}

export function siteIconPath(value, origin, campaign) {
    const raw = String(value || "").trim();
    if (!raw) return "";
    let path;
    try {
        const url = new URL(raw, origin + "/");
        if (url.origin !== origin || url.username || url.password) return "";
        path = url.pathname.slice(1);
    } catch { return ""; }
    if (!/^media\/(?:[a-z0-9_-]+\/)+[a-z0-9_-]+\.webp$/i.test(path)) return "";
    return !path.startsWith("media/campaigns/") || path.startsWith("media/campaigns/" + campaign + "/") ? path : "";
}

export function createSiteIconSync({ canSync, items, pathOf, readState, metadata, localPath, exists, download, save,
    warn = console.warn, now = Date.now, later = setTimeout, cancel = clearTimeout }) {
    const pending = new Map();
    const copies = new Map();
    const transfers = new Map();
    let timer, running = false;

    // Both an incoming override and a background check can request the same file.
    // A later check re-reads metadata after an older transfer has finished.
    async function prepare(path, entry, documents = []) {
        if (!canSync()) throw new Error("Sincronizzazione icone non attiva.");
        const active = transfers.get(path);
        if (active) {
            if (!entry || active.etag === iconEtag(entry.etag)) return active.promise;
            await active.promise.catch(() => {});
            return prepare(path, null, documents);
        }
        const transfer = { etag: iconEtag(entry?.etag) };
        transfer.promise = (async () => {
            const info = entry || (await metadata([path])).get(path);
            const etag = iconEtag(info?.etag);
            if (!info?.exists || !etag) throw new Error("Icona o ETag non disponibile.");
            transfer.etag = etag;
            const local = localPath(path);
            const valid = state => state?.remote === path && state.etag === etag && state.local === local;
            const known = copies.has(path) ? valid(copies.get(path)) : documents.some(item => valid(readState(item)));
            if (!(known && await exists(local))) {
                if (!canSync()) throw new Error("Il GM attivo è cambiato.");
                if (await download(path, local, etag) !== local) throw new Error("Copia locale dell’icona non confermata.");
            }
            const state = { remote: path, local, etag };
            copies.set(path, state);
            return state;
        })().finally(() => transfers.delete(path));
        transfers.set(path, transfer);
        return transfer.promise;
    }

    function schedule() {
        cancel(timer);
        if (running || !pending.size || !canSync()) return;
        const next = Math.min(...Array.from(pending.values(), job => job.at));
        timer = later(flush, Math.max(0, next - now()));
    }

    function queue(documents = items(), wake = false) {
        if (!canSync()) return;
        for (const item of documents) {
            const path = pathOf(item.img);
            if (!path) continue;
            const job = pending.get(path);
            if (!job) pending.set(path, { at: now() + 200, failures: 0 });
            else if (wake) job.at = Math.min(job.at, now() + 200);
        }
        schedule();
    }

    function retry(path, job, error) {
        const failures = job.failures + 1;
        pending.set(path, { failures, at: now() + Math.min(MAX_RETRY_DELAY, RETRY_DELAY * 2 ** (failures - 1)) });
        if (failures === 1) warn("cripta-wiki-sync | Ritenterò il download dell’icona.", path, error);
    }

    async function flush() {
        if (running || !canSync()) return;
        running = true;
        const due = [...pending].filter(([, job]) => job.at <= now()).slice(0, BATCH_SIZE);
        const groups = new Map(due.map(([path]) => [path, []]));
        for (const [path] of due) pending.delete(path);
        try {
            for (const item of items()) groups.get(pathOf(item.img))?.push(item);
            const keys = [...groups.keys()].filter(path => groups.get(path).length);
            if (!keys.length) return;
            const info = await metadata(keys);
            // Bound concurrent file transfers and updates even on the first startup.
            let index = 0;
            const worker = async () => {
                while (index < due.length && canSync()) {
                    const [path, job] = due[index++];
                    const documents = groups.get(path);
                    if (!documents.length) continue;
                    try {
                        const state = await prepare(path, info.get(path) || { exists: false }, documents);
                        let writeError;
                        for (const item of documents) {
                            if (!canSync() || pathOf(item.img) !== path) continue;
                            const old = readState(item);
                            if (old?.remote === path && old.etag === state.etag && old.local === state.local) continue;
                            try { await save(item, state); } catch (error) { writeError ??= error; }
                        }
                        if (writeError) throw writeError;
                    } catch (error) { retry(path, job, error); }
                }
            };
            await Promise.all(Array.from({ length: Math.min(3, keys.length) }, worker));
        } catch (error) {
            for (const [path, job] of due) retry(path, job, error);
        } finally {
            running = false;
            schedule();
        }
    }
    return { queue, prepare };
}

function loadSiteIconImage(url, attempts) {
    return new Promise((resolve, reject) => {
        const image = new Image();
        const src = new URL(url, document.baseURI);
        if (attempts) src.searchParams.set("retry", String(attempts));
        const timeout = setTimeout(() => {
            image.onload = image.onerror = null;
            image.removeAttribute("src");
            reject(new Error("Tempo di caricamento icona scaduto."));
        }, 30_000);
        image.onload = () => { clearTimeout(timeout); resolve(src.href); };
        image.onerror = () => { clearTimeout(timeout); reject(new Error("Icona locale non disponibile.")); };
        image.src = src.href;
    });
}

// Patch only picture attributes. Re-rendering an entire open sheet can discard
// unsubmitted form fields. Some dnd5e sheets use a CSS background for the icon.
export function createSiteIconViews({ pathOf, stateOf, localUrl, openSheets, load = loadSiteIconImage,
    later = setTimeout, now = Date.now }) {
    const images = new Map();
    const replaced = new WeakMap();
    let refreshTimer;

    function refresh() {
        if (refreshTimer != null) return;
        refreshTimer = later(() => {
            refreshTimer = null;
            for (const app of openSheets()) if (app.rendered) render(app);
        }, 0);
    }

    function ready(url) {
        const state = images.get(url);
        if (state?.loaded) return true;
        if (state?.loading || state?.at > now()) return false;
        const attempts = state?.attempts || 0;
        images.set(url, { loading: true });
        Promise.resolve().then(() => load(url, attempts)).then(display => {
            images.set(url, { loaded: true, display });
            refresh();
        }).catch(() => {
            const delay = Math.min(MAX_RETRY_DELAY, RETRY_DELAY * 2 ** attempts);
            images.set(url, { attempts: attempts + 1, at: now() + delay });
            later(refresh, delay);
        });
        return false;
    }

    function render(app, element = app?.element) {
        const doc = app?.document || app?.object;
        const root = element?.[0] || element;
        if (!root?.querySelectorAll || !["Item", "Actor"].includes(doc?.documentName)) return;
        const icons = new Map();
        for (const item of doc.documentName === "Actor" ? (doc.items || []) : [doc]) {
            const path = pathOf(item.img);
            const state = stateOf(item);
            if (path && ((state?.etag && state.local) || state?.previous)) icons.set(path, localUrl(state));
        }
        if (!icons.size) return;
        for (const node of root.querySelectorAll('img[src], [style*="url("]')) {
            const img = node.tagName === "IMG";
            const property = node.style.backgroundImage ? "background-image" : "--underlay";
            const source = img ? node.getAttribute("src") : /^url\(["']?(.*?)["']?\)$/.exec(node.style.getPropertyValue(property).trim())?.[1];
            if (!source) continue;
            const previous = replaced.get(node);
            const path = previous?.display === source ? previous.path : pathOf(source);
            const url = icons.get(path);
            if (!url || !ready(url)) continue;
            const display = images.get(url).display;
            if (source === display) continue;
            replaced.set(node, { path, display });
            if (img) node.setAttribute("src", display);
            else node.style.setProperty(property, 'url("' + display + '")');
        }
    }
    return { render, refresh };
}
