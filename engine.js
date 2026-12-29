/* Texture Cam · texture engine
   Shared by the camera (index.html) and the sandbox (lab.html), so both make textures with exactly the same code.
   Plain script, no modules: everything here is a global that the page's own script can call. */
/* ================= texture engine ================= */
const S = 512, M = S - 1;
const mod = (a, n) => ((a % n) + n) % n, lerp = (a, b, t) => a + (b - a) * t;
const clamp01 = v => v < 0 ? 0 : v > 1 ? 1 : v;
const smooth = (a, b, x) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const fade = t => t * t * t * (t * (t * 6 - 15) + 10);
function hash2(x, y, s) { let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(s, 982451653)) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); h ^= h >>> 16; return (h >>> 0) / 4294967296; }
function vnoise(x, y, s) { const ix = Math.floor(x), iy = Math.floor(y), fx = fade(x - ix), fy = fade(y - iy);
  return lerp(lerp(hash2(ix, iy, s), hash2(ix + 1, iy, s), fx), lerp(hash2(ix, iy + 1, s), hash2(ix + 1, iy + 1, s), fx), fy); }
function fbm(x, y, oct, s) { let a = .5, t = 0, sum = 0, f = 1; for (let i = 0; i < oct; i++) { sum += a * vnoise(x * f, y * f, s + i * 31); t += a; a *= .5; f *= 2; } return sum / t; }
let VF1 = 0, VF2 = 0, VID = 0;
function voronoi(x, y, s) { const cx = Math.floor(x), cy = Math.floor(y); let f1 = 9, f2 = 9, id = 0;
  for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const gx = cx + dx, gy = cy + dy, px = gx + hash2(gx, gy, s), py = gy + hash2(gx, gy, s + 7), d = Math.hypot(px - x, py - y);
    if (d < f1) { f2 = f1; f1 = d; id = gx * 977 + gy; } else if (d < f2) f2 = d; }
  VF1 = f1; VF2 = f2; VID = id; }
// separable box blur on a W×H field (3 passes ≈ gaussian)
function blur(src, W, H, r, passes = 3) {
  if (r < 1) return new Float32Array(src);
  const tmp = new Float32Array(W * H), out = new Float32Array(src), w = 2 * r + 1, MX = W - 1, MY = H - 1;
  for (let p = 0; p < passes; p++) {
    for (let y = 0; y < H; y++) { const o = y * W; let a = 0; for (let k = -r; k <= r; k++) a += out[o + Math.min(MX, Math.max(0, k))];
      for (let x = 0; x < W; x++) { tmp[o + x] = a / w; a += out[o + Math.min(MX, x + r + 1)] - out[o + Math.max(0, x - r)]; } }
    for (let x = 0; x < W; x++) { let a = 0; for (let k = -r; k <= r; k++) a += tmp[Math.min(MY, Math.max(0, k)) * W + x];
      for (let y = 0; y < H; y++) { out[y * W + x] = a / w; a += tmp[Math.min(MY, y + r + 1) * W + x] - tmp[Math.max(0, y - r) * W + x]; } }
  }
  return out;
}
// Make a C×C field tile as S×S: cross-fade only a narrow band (m = C − S) where opposite edges meet.
// The middle keeps every detail sharp; the blend keeps contrast (variance-preserving) so the seam doesn't go flat.
const MARGIN = 72, C = S + MARGIN;
function tileField(src, mean, keepVar) {
  const m = MARGIN, a = new Float32Array(S * C), out = new Float32Array(S * S);
  const mixv = (p, q, t) => { const v = t * p + (1 - t) * q; return keepVar ? mean + (v - mean) / Math.sqrt(t * t + (1 - t) * (1 - t)) : v; };
  for (let y = 0; y < C; y++) for (let x = 0; x < S; x++) { const t = x < m ? smooth(0, 1, x / m) : 1; a[y * S + x] = x < m ? mixv(src[y * C + x], src[y * C + x + S], t) : src[y * C + x]; }
  for (let y = 0; y < S; y++) { const t = y < m ? smooth(0, 1, y / m) : 1; for (let x = 0; x < S; x++) out[y * S + x] = y < m ? mixv(a[y * S + x], a[(y + S) * S + x], t) : a[y * S + x]; }
  return out;
}
// photo -> { height, albedo } that tile seamlessly.
//  1. take a square from the centre of the photo, lightly denoised
//  2. high-pass (photo minus a blurred copy) keeps surface detail and drops lighting
//  3. divide by local contrast so shadowed and bright parts read the same
//  4. colour: divide out the big-scale lighting so the surface looks evenly lit
function extractFrom(img, detail = 12, contrast = 1) {
  const iw = img.naturalWidth || img.width, ih = img.naturalHeight || img.height, side = Math.min(iw, ih) * .86;
  const cv = document.createElement('canvas'); cv.width = cv.height = C; const g = cv.getContext('2d', { willReadFrequently: true });
  g.imageSmoothingQuality = 'high'; g.drawImage(img, (iw - side) / 2, (ih - side) / 2, side, side, 0, 0, C, C);
  const d = g.getImageData(0, 0, C, C).data, N = C * C, L = new Float32Array(N), R = new Float32Array(N), G = new Float32Array(N), Bl = new Float32Array(N);
  for (let i = 0; i < N; i++) { R[i] = d[i * 4] / 255; G[i] = d[i * 4 + 1] / 255; Bl[i] = d[i * 4 + 2] / 255; L[i] = .2126 * R[i] + .7152 * G[i] + .0722 * Bl[i]; }
  const L0 = blur(L, C, C, 1, 1), low = blur(L0, C, C, detail), hp = new Float32Array(N);
  for (let i = 0; i < N; i++) hp[i] = L0[i] - low[i];
  const sq = new Float32Array(N); for (let i = 0; i < N; i++) sq[i] = hp[i] * hp[i];
  const loc = blur(sq, C, C, detail * 3, 2); let gstd = 0; for (let i = 0; i < N; i++) gstd += loc[i]; gstd = Math.sqrt(gstd / N) + 1e-5;
  const Hc = new Float32Array(N);
  for (let i = 0; i < N; i++) { const ls = Math.sqrt(loc[i]); const z = hp[i] / (.55 * ls + .45 * gstd + 1e-5); Hc[i] = .5 + Math.max(-3, Math.min(3, z)) * .12 * contrast; }
  const big = blur(L, C, C, 48, 2); let Lm = 0; for (let i = 0; i < N; i++) Lm += big[i]; Lm /= N;
  const ch = [new Float32Array(N), new Float32Array(N), new Float32Array(N)];
  for (let i = 0; i < N; i++) {            // even out lighting by 60%, scaling all channels together so hue never shifts
    const k = 1 + (Lm / Math.max(.05, big[i]) - 1) * .6; let r = R[i] * k, g = G[i] * k, b = Bl[i] * k; const mx = Math.max(r, g, b);
    if (mx > 1) { r /= mx; g /= mx; b /= mx; } ch[0][i] = r; ch[1][i] = g; ch[2][i] = b;
  }
  const H = tileField(Hc, .5, true), T = ch.map(c => tileField(c, 0, false)), A = new Uint8ClampedArray(S * S * 4);
  for (let i = 0; i < S * S; i++) { H[i] = clamp01(H[i]); A[i * 4] = T[0][i] * 255; A[i * 4 + 1] = T[1][i] * 255; A[i * 4 + 2] = T[2][i] * 255; A[i * 4 + 3] = 255; }
  return { height: H, albedo: A };
}
const hex2rgb = h => { const n = parseInt(h.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
function solid(hex) { const [r, g, b] = hex2rgb(hex), o = new Uint8ClampedArray(S * S * 4); for (let i = 0; i < S * S; i++) { o[i * 4] = r; o[i * 4 + 1] = g; o[i * 4 + 2] = b; o[i * 4 + 3] = 255; } return o; }
function relief(base, h, k = .8, D = 7, rep = 1) {
  const out = new Uint8ClampedArray(base), L = [-.48, -.6, .64];
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const j = (y * S + x) * 4, hx = (x * rep) & M, hy = (y * rep) & M, hv = h[hy * S + hx];
    const dx = h[hy * S + ((hx + 1) & M)] - h[hy * S + ((hx - 1) & M)], dy = h[((hy + 1) & M) * S + hx] - h[((hy - 1) & M) * S + hx];
    const nx = -dx * D, ny = -dy * D, len = Math.sqrt(nx * nx + ny * ny + 1), s = ((nx * L[0] + ny * L[1] + L[2]) / len - L[2]) * 2.4 * k, al = 1 + (hv - .5) * .9 * k;
    for (let c = 0; c < 3; c++) { let v = base[j + c] / 255 * al; v = s > 0 ? v + s * (1 - v) * .85 : v * (1 + s); out[j + c] = v * 255; }
  }
  return out;
}
function glass(base, h, rep = 1, opts = {}) {
  const { refr = 12, spec = .6, frost = .08, shade = .12, D = 7 } = opts, out = new Uint8ClampedArray(base.length);
  const L = [-.45, -.6, .66], ln = Math.hypot(...L); L[0] /= ln; L[1] /= ln; L[2] /= ln;
  const Hh = [L[0], L[1], L[2] + 1], hn = Math.hypot(...Hh); Hh[0] /= hn; Hh[1] /= hn; Hh[2] /= hn;
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const hx = (x * rep) & M, hy = (y * rep) & M;
    const gx = h[hy * S + ((hx + 1) & M)] - h[hy * S + ((hx - 1) & M)], gy = h[((hy + 1) & M) * S + hx] - h[((hy - 1) & M) * S + hx];
    let nx = -gx * D, ny = -gy * D, nz = 1; const l = Math.hypot(nx, ny, nz); nx /= l; ny /= l; nz /= l;
    // refraction: look through the bump at a shifted spot of the background
    const sx = Math.min(M, Math.max(0, Math.round(x - nx * refr * rep))), sy = Math.min(M, Math.max(0, Math.round(y - ny * refr * rep))), si = (sy * S + sx) * 4, j = (y * S + x) * 4;
    const nl = nx * L[0] + ny * L[1] + nz * L[2], nh = Math.max(0, nx * Hh[0] + ny * Hh[1] + nz * Hh[2]);
    const dim = 1 + Math.min(0, nl - L[2]) * shade * 2.5, glint = Math.pow(nh, 70) * spec + Math.pow(nh, 14) * .1 * spec;
    for (let c = 0; c < 3; c++) { let v = base[si + c] / 255 * dim; v = v + (1 - v) * frost; out[j + c] = Math.min(255, (v + glint) * 255); }
    out[j + 3] = 255;
  }
  return out;
}
// each texture picks its material: glass refracts and glints, everything else is relief
const finish = (it, base, h, k, D, rp = 1) => it.kind === 'glass' ? glass(base, h, 1) : relief(base, h, k, D, rp);
function toCanvas(px, w = S, h = S) { const c = document.createElement('canvas'); c.width = w; c.height = h; c.getContext('2d').putImageData(new ImageData(px, w, h), 0, 0); return c; }
function heightCanvas(h) { const p = new Uint8ClampedArray(S * S * 4); for (let i = 0; i < S * S; i++) { p[i * 4] = p[i * 4 + 1] = p[i * 4 + 2] = h[i] * 255; p[i * 4 + 3] = 255; } return toCanvas(p); }
function normalCanvas(h, D = 7) { const p = new Uint8ClampedArray(S * S * 4);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) { const dx = h[y * S + ((x + 1) & M)] - h[y * S + ((x - 1) & M)], dy = h[((y + 1) & M) * S + x] - h[((y - 1) & M) * S + x], nx = -dx * D, ny = dy * D, l = Math.hypot(nx, ny, 1), j = (y * S + x) * 4;
    p[j] = (nx / l * .5 + .5) * 255; p[j + 1] = (ny / l * .5 + .5) * 255; p[j + 2] = (1 / l * .5 + .5) * 255; p[j + 3] = 255; }
  return toCanvas(p); }

const loadImg = src => new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = src; });
const lumOf = d => { const L = new Float32Array(d.length / 4); for (let i = 0; i < L.length; i++) L[i] = (.2126 * d[i * 4] + .7152 * d[i * 4 + 1] + .0722 * d[i * 4 + 2]) / 255; return L; };
function coverDraw(img, w, h) {                                     // photo scaled to fill w×h, centred, nothing tiled
  const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d', { willReadFrequently: true });
  const iw = img.naturalWidth || img.width, ih = img.naturalHeight || img.height, sc = Math.max(w / iw, h / ih);
  g.imageSmoothingQuality = 'high'; g.drawImage(img, (w - iw * sc) / 2, (h - ih * sc) / 2, iw * sc, ih * sc); return g.getImageData(0, 0, w, h).data;
}
// every pixel keeps exactly how much lighter or darker it was than the photo's average; that difference is applied to the colour
function toneOnto(L, base, strength = 1) {
  let m = 0; for (let i = 0; i < L.length; i++) m += L[i]; m /= L.length; m = Math.min(.9, Math.max(.1, m));
  const out = new Uint8ClampedArray(base.length);
  for (let i = 0; i < L.length; i++) { const d = (L[i] - m) * strength, j = i * 4;
    for (let c = 0; c < 3; c++) { const b = base[j + c]; out[j + c] = d < 0 ? b * (1 + d / m) : b + (255 - b) * (d / (1 - m)); }
    out[j + 3] = 255; }
  return out;
}

// Build a seamless T×T tile from many overlapping patches taken at random from the whole photo.
// Patches are feathered and blended with variance-preserving weights, so contrast stays crisp and there's no single repeating block.
async function organicTile(it, T = 1024, o = {}) {   // o.patch: patch size as a share of the photo's short side; o.step: patch spacing as a share of the patch
  const img = await loadImg(it.url), iw = img.naturalWidth || img.width, ih = img.naturalHeight || img.height;
  const sc = Math.min(1, 1100 / Math.min(iw, ih)), sw = Math.round(iw * sc), shh = Math.round(ih * sc);
  const sv = document.createElement('canvas'); sv.width = sw; sv.height = shh; const sg = sv.getContext('2d', { willReadFrequently: true });
  sg.imageSmoothingQuality = 'high'; sg.drawImage(img, 0, 0, sw, shh); const src = lumOf(sg.getImageData(0, 0, sw, shh).data);
  let mean = 0; for (const v of src) mean += v; mean /= src.length;
  const P = Math.min(o.maxPatch ?? 320, Math.floor(Math.min(sw, shh) * (o.patch ?? .6))), wgt = new Float32Array(P * P);
  for (let y = 0; y < P; y++) for (let x = 0; x < P; x++) { const a = Math.sin(Math.PI * (x + .5) / P), b = Math.sin(Math.PI * (y + .5) / P); wgt[y * P + x] = a * b; }
  const acc = new Float32Array(T * T), w2 = new Float32Array(T * T), rnd = mulberry(it.id.length * 9973 + 7);
  const step = P * (o.step ?? .3);                                                     // dense jittered grid of patch centres → every pixel covered several times
  for (let gy = 0; gy < T; gy += step) for (let gx = 0; gx < T; gx += step) {
    const ox = Math.round(gx + (rnd() - .5) * step), oy = Math.round(gy + (rnd() - .5) * step), sx = Math.floor(rnd() * (sw - P)), sy = Math.floor(rnd() * (shh - P));
    let pm = 0, pw = 0; for (let y = 0; y < P; y += 2) for (let x = 0; x < P; x += 2) { const w = wgt[y * P + x]; pm += w * src[(sy + y) * sw + sx + x]; pw += w; } pm /= pw;   // patch's own average brightness
    for (let y = 0; y < P; y++) { const ty = ((oy + y) % T + T) % T, so = (sy + y) * sw + sx, to = ty * T;
      for (let x = 0; x < P; x++) { const w = wgt[y * P + x], tx = ((ox + x) % T + T) % T; acc[to + tx] += w * (src[so + x] - pm); w2[to + tx] += w * w; } }
    await new Promise(r => setTimeout(r, 0));
  }
  const L = new Float32Array(T * T); for (let i = 0; i < T * T; i++) L[i] = clamp01(mean + acc[i] / Math.sqrt(w2[i] + 1e-6));
  return L;
}
const mulberry = a => () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
const greyCanvas = (L, w, h) => { const p = new Uint8ClampedArray(w * h * 4); for (let i = 0; i < w * h; i++) { p[i * 4] = p[i * 4 + 1] = p[i * 4 + 2] = L[i] * 255; p[i * 4 + 3] = 255; } return toCanvas(p, w, h); };
