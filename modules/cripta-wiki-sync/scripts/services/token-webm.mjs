// Tokenizer owns the originals. The wiki media endpoint accepts WebP only.
export const isTokenVideo = src => /\.(?:webm|mp4|m4v|ogv)(?:[?#]|$)/i.test(String(src ?? "").trim());

const MAX_BYTES = 3 * 1024 * 1024;
const MAX_FRAMES = 56;
const MAX_SIDE = 320;
const u24 = n => [n & 255, (n >>> 8) & 255, (n >>> 16) & 255];
const u32 = n => new Uint8Array([...u24(n), n >>> 24]);
const chunk = (id, body) => new Blob([id, u32(body.size), body, ...(body.size % 2 ? [new Uint8Array(1)] : [])]);

// The browser already encodes VP8/VP8L. Wrap the image chunks as full,
// non-blended frames so transparent pixels do not retain the previous pose.
export async function animatedFrame(blob, width, height, duration) {
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const view = new DataView(bytes.buffer);
    const fourCC = offset => String.fromCharCode(...bytes.subarray(offset, offset + 4));
    if (fourCC(0) !== "RIFF" || fourCC(8) !== "WEBP") throw new Error("WebP non disponibile");
    const payload = [];
    let image = false;
    for (let i = 12; i + 8 <= bytes.length;) {
        const type = fourCC(i);
        const length = view.getUint32(i + 4, true);
        const next = i + 8 + length + (length % 2);
        if (next > bytes.length) throw new Error("WebP incompleto");
        if (type === "ALPH" || type === "VP8 " || type === "VP8L") {
            payload.push(bytes.subarray(i, next));
            if (type !== "ALPH") image = true;
        }
        i = next;
    }
    if (!image) throw new Error("Fotogramma mancante");
    const header = new Uint8Array([0,0,0,0,0,0, ...u24(width - 1), ...u24(height - 1), ...u24(duration), 2]);
    return chunk("ANMF", new Blob([header, ...payload]));
}

export function loopWebp(width, height, frames) {
    const dimensions = new Uint8Array([0x12,0,0,0, ...u24(width - 1), ...u24(height - 1)]);
    const body = new Blob(["WEBP", chunk("VP8X", new Blob([dimensions])),
        chunk("ANIM", new Blob([new Uint8Array(6)])), ...frames]);
    return new Blob(["RIFF", u32(body.size), body], {type:"image/webp"});
}

function waitForFrame(video, event, action, ms) {
    return new Promise((resolve, reject) => {
        const finish = error => {
            clearTimeout(timer);
            video.removeEventListener(event, ready);
            video.removeEventListener("error", fail);
            if (error) reject(error);
            else resolve();
        };
        const ready = () => finish();
        const fail = () => finish(new Error("Impossibile leggere il video del token"));
        const timer = setTimeout(fail, ms);
        video.addEventListener(event, ready);
        video.addEventListener("error", fail);
        try { action(); } catch (error) { finish(error); }
    });
}

function encode(canvas, quality) {
    return new Promise((resolve, reject) => canvas.toBlob(blob => {
        if (blob?.type === "image/webp" && blob.size) resolve(blob);
        else reject(new Error("Conversione WebP fallita"));
    }, "image/webp", quality));
}

// No playback or audio. A new preview is created only on a changed source.
// Limit decoding time, resolution and size even for a long, high-bitrate input.
export async function tokenWebp(source, limit = 1024, {square = false, animate = true} = {}) {
    const video = document.createElement("video");
    video.muted = video.defaultMuted = video.playsInline = true;
    video.preload = "auto";
    video.crossOrigin = "anonymous";
    try {
        await waitForFrame(video, "loadeddata", () => { video.src = source; }, 7000);
        const w = video.videoWidth, h = video.videoHeight;
        if (!w || !h) throw new Error("Il token non contiene una traccia video");
        const canvas = document.createElement("canvas");
        const ctx = canvas.getContext("2d", {alpha:true});
        const draw = (size, quality) => {
            const scale = square ? size / Math.min(w, h) : Math.min(1, size / Math.max(w, h));
            const width = Math.max(1, Math.round(w * scale)), height = Math.max(1, Math.round(h * scale));
            const cw = square ? size : width, ch = square ? size : height;
            if (canvas.width !== cw) canvas.width = cw;
            if (canvas.height !== ch) canvas.height = ch;
            ctx.clearRect(0, 0, cw, ch);
            ctx.drawImage(video, (cw - width) / 2, (ch - height) / 2, width, height);
            return encode(canvas, quality);
        };
        const poster = await draw(Math.min(limit, 1024), .90);
        const seconds = video.duration;
        if (!animate || !Number.isFinite(seconds) || seconds < .25 || seconds > 14) return poster;
        const count = Math.min(MAX_FRAMES, Math.ceil(seconds * 10));
        const frames = [];
        const deadline = performance.now() + 6000;
        let size = 0;
        try {
            for (let i = 0; i < count; i++) {
                const remaining = deadline - performance.now();
                if (remaining <= 0) return poster;
                if (i) await waitForFrame(video, "seeked", () => { video.currentTime = seconds * i / count; }, Math.min(remaining, 1200));
                const frame = await draw(Math.min(limit, MAX_SIDE), .78);
                const ms = Math.round(seconds * 1000 * (i + 1) / count) - Math.round(seconds * 1000 * i / count);
                const chunk = await animatedFrame(frame, canvas.width, canvas.height, ms);
                size += chunk.size;
                if (size > MAX_BYTES - 64) return poster;
                frames.push(chunk);
            }
            return loopWebp(canvas.width, canvas.height, frames);
        } catch {
            return poster;
        }
    } finally {
        video.pause();
        video.removeAttribute("src");
        video.load();
    }
}
