// Per-post share images (1200x630 PNG) drawn with no dependencies:
// a minimal TrueType reader, an anti-aliased scanline rasterizer and a PNG encoder (node:zlib).
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { ROOT } from './lib.mjs';

const W = 1200;
const H = 630;
const BG = [31, 111, 235]; // same blue as static/og-image.png and --accent
const WHITE = [255, 255, 255];
export const FONT_FILE = path.join(ROOT, 'assets/fonts/NanumGothicBold.ttf');

// ---------- TrueType (glyf outlines) ----------
function loadFont(file) {
  const buf = fs.readFileSync(file);
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const u16 = (o) => dv.getUint16(o);
  const i16 = (o) => dv.getInt16(o);
  const u32 = (o) => dv.getUint32(o);
  const tables = {};
  for (let i = 0, n = u16(4); i < n; i++) {
    const r = 12 + i * 16;
    tables[buf.toString('latin1', r, r + 4)] = u32(r + 8);
  }
  for (const t of ['head', 'hhea', 'hmtx', 'maxp', 'cmap', 'loca', 'glyf']) {
    if (tables[t] === undefined) throw new Error(`font has no ${t} table (need a TrueType-outline .ttf)`);
  }
  const unitsPerEm = u16(tables.head + 18);
  const longLoca = i16(tables.head + 50) === 1;
  const numGlyphs = u16(tables.maxp + 4);
  const numHMetrics = u16(tables.hhea + 34);
  const ascender = i16(tables.hhea + 4);
  const loca = (g) => (longLoca ? u32(tables.loca + g * 4) : u16(tables.loca + g * 2) * 2);
  const advance = (g) => u16(tables.hmtx + Math.min(g, numHMetrics - 1) * 4);

  // cmap: prefer format 12 (full Unicode), else format 4 (BMP).
  let fmt4 = null;
  let fmt12 = null;
  for (let i = 0, n = u16(tables.cmap + 2); i < n; i++) {
    const r = tables.cmap + 4 + i * 8;
    const pid = u16(r);
    const eid = u16(r + 2);
    const off = tables.cmap + u32(r + 4);
    const format = u16(off);
    if (format === 12 && (pid === 0 || (pid === 3 && eid === 10))) fmt12 = off;
    if (format === 4 && (pid === 0 || (pid === 3 && (eid === 1 || eid === 0)))) fmt4 = fmt4 ?? off;
  }
  const cache = new Map();
  function glyphIndex(cp) {
    if (cache.has(cp)) return cache.get(cp);
    let g = 0;
    if (fmt12 !== null) {
      for (let i = 0, n = u32(fmt12 + 12); i < n; i++) {
        const r = fmt12 + 16 + i * 12;
        if (cp >= u32(r) && cp <= u32(r + 4)) { g = u32(r + 8) + (cp - u32(r)); break; }
      }
    } else if (fmt4 !== null && cp <= 0xffff) {
      const segX2 = u16(fmt4 + 6);
      const ends = fmt4 + 14;
      const starts = ends + segX2 + 2;
      const deltas = starts + segX2;
      const ranges = deltas + segX2;
      for (let s = 0; s < segX2; s += 2) {
        if (cp > u16(ends + s)) continue;
        const start = u16(starts + s);
        if (cp < start) break;
        const ro = u16(ranges + s);
        if (ro === 0) g = (cp + i16(deltas + s)) & 0xffff;
        else {
          const gi = u16(ranges + s + ro + (cp - start) * 2);
          g = gi === 0 ? 0 : (gi + i16(deltas + s)) & 0xffff;
        }
        break;
      }
    }
    if (g >= numGlyphs) g = 0;
    cache.set(cp, g);
    return g;
  }

  // Returns contours as arrays of {x, y, on} in font units.
  function contours(g, depth = 0) {
    const start = loca(g);
    if (loca(g + 1) === start || depth > 8) return [];
    const o = tables.glyf + start;
    const n = i16(o);
    if (n >= 0) {
      const endPts = [];
      for (let i = 0; i < n; i++) endPts.push(u16(o + 10 + i * 2));
      const count = n ? endPts[n - 1] + 1 : 0;
      let p = o + 10 + n * 2;
      p += 2 + u16(p); // skip instructions
      const flags = [];
      while (flags.length < count) {
        const f = buf[p++];
        flags.push(f);
        if (f & 8) for (let r = buf[p++]; r > 0; r--) flags.push(f);
      }
      const xs = [];
      const ys = [];
      for (const [arr, short, same] of [[xs, 2, 16], [ys, 4, 32]]) {
        let v = 0;
        for (const f of flags) {
          if (f & short) { const d = buf[p++]; v += f & same ? d : -d; }
          else if (!(f & same)) { v += i16(p); p += 2; }
          arr.push(v);
        }
      }
      const out = [];
      let s = 0;
      for (const e of endPts) {
        const c = [];
        for (let i = s; i <= e; i++) c.push({ x: xs[i], y: ys[i], on: (flags[i] & 1) === 1 });
        out.push(c);
        s = e + 1;
      }
      return out;
    }
    // Composite glyph: components placed with an offset and optional scale.
    const out = [];
    let p = o + 10;
    for (;;) {
      const f = u16(p);
      const sub = u16(p + 2);
      p += 4;
      let dx;
      let dy;
      if (f & 1) { dx = i16(p); dy = i16(p + 2); p += 4; } else { dx = dv.getInt8(p); dy = dv.getInt8(p + 1); p += 2; }
      if (!(f & 2)) { dx = 0; dy = 0; } // point-matching placement is not used by common fonts
      let a = 1; let b = 0; let c = 0; let d = 1;
      const f2 = (q) => i16(q) / 16384;
      if (f & 8) { a = d = f2(p); p += 2; }
      else if (f & 0x40) { a = f2(p); d = f2(p + 2); p += 4; }
      else if (f & 0x80) { a = f2(p); b = f2(p + 2); c = f2(p + 4); d = f2(p + 6); p += 8; }
      for (const ct of contours(sub, depth + 1)) {
        out.push(ct.map((pt) => ({ x: a * pt.x + c * pt.y + dx, y: b * pt.x + d * pt.y + dy, on: pt.on })));
      }
      if (!(f & 0x20)) break;
    }
    return out;
  }

  return { unitsPerEm, ascender, glyphIndex, advance, contours };
}

// ---------- Rasterizer (signed-area accumulation, non-zero coverage) ----------
class Layer {
  constructor() { this.acc = new Float32Array(W * H + 4); }

  line(x0, y0, x1, y1) {
    if (y0 === y1) return;
    let dir = 1;
    if (y0 > y1) { dir = -1; [x0, y0, x1, y1] = [x1, y1, x0, y0]; }
    const acc = this.acc;
    const dxdy = (x1 - x0) / (y1 - y0);
    let x = x0;
    if (y0 < 0) x -= y0 * dxdy;
    for (let y = Math.max(0, Math.floor(y0)); y < Math.min(H, Math.ceil(y1)); y++) {
      const row = y * W;
      const dy = Math.min(y + 1, y1) - Math.max(y, y0);
      const xn = x + dxdy * dy;
      const d = dy * dir;
      const xa = Math.max(0, Math.min(x, xn));
      const xb = Math.min(W - 1, Math.max(x, xn));
      const fa = Math.floor(xa);
      const ia = fa;
      const ib = Math.ceil(xb);
      if (ib <= ia + 1) {
        const xm = 0.5 * (xa + xb) - fa;
        acc[row + ia] += d - d * xm;
        acc[row + ia + 1] += d * xm;
      } else {
        const s = 1 / (xb - xa);
        const xf0 = xa - fa;
        const a0 = 0.5 * s * (1 - xf0) * (1 - xf0);
        const xf1 = xb - ib + 1;
        const am = 0.5 * s * xf1 * xf1;
        acc[row + ia] += d * a0;
        if (ib === ia + 2) acc[row + ia + 1] += d * (1 - a0 - am);
        else {
          const a1 = s * (1.5 - xf0);
          acc[row + ia + 1] += d * (a1 - a0);
          for (let i = ia + 2; i < ib - 1; i++) acc[row + i] += d * s;
          const a2 = a1 + (ib - ia - 3) * s;
          acc[row + ib - 1] += d * (1 - a2 - am);
        }
        acc[row + ib] += d * am;
      }
      x = xn;
    }
  }

  quad(x0, y0, cx, cy, x1, y1) {
    const dd = Math.hypot(x0 - 2 * cx + x1, y0 - 2 * cy + y1);
    const n = Math.max(1, Math.min(24, Math.ceil(Math.sqrt(dd * 2))));
    let px = x0;
    let py = y0;
    for (let i = 1; i <= n; i++) {
      const t = i / n;
      const mt = 1 - t;
      const qx = mt * mt * x0 + 2 * mt * t * cx + t * t * x1;
      const qy = mt * mt * y0 + 2 * mt * t * cy + t * t * y1;
      this.line(px, py, qx, qy);
      px = qx; py = qy;
    }
  }

  // Draws one TrueType contour (on/off-curve points, already in pixel space).
  contour(pts) {
    const n = pts.length;
    if (n < 2) return;
    let first = pts.findIndex((p) => p.on);
    let start;
    if (first < 0) { start = { x: (pts[0].x + pts[1].x) / 2, y: (pts[0].y + pts[1].y) / 2 }; first = 0; } else start = pts[first];
    let cur = start;
    let ctrl = null;
    for (let k = 1; k <= n; k++) {
      const p = pts[(first + k) % n];
      if (p.on) {
        if (ctrl) this.quad(cur.x, cur.y, ctrl.x, ctrl.y, p.x, p.y); else this.line(cur.x, cur.y, p.x, p.y);
        cur = p; ctrl = null;
      } else if (ctrl) {
        const mid = { x: (ctrl.x + p.x) / 2, y: (ctrl.y + p.y) / 2 };
        this.quad(cur.x, cur.y, ctrl.x, ctrl.y, mid.x, mid.y);
        cur = mid; ctrl = p;
      } else ctrl = p;
    }
    if (ctrl) this.quad(cur.x, cur.y, ctrl.x, ctrl.y, start.x, start.y);
    else if (cur !== start) this.line(cur.x, cur.y, start.x, start.y);
  }

  // Blends the layer onto the RGB canvas.
  paint(img, color, alpha = 1) {
    let s = 0;
    for (let i = 0; i < W * H; i++) {
      s += this.acc[i];
      const a = Math.min(1, Math.abs(s)) * alpha;
      if (a <= 0) continue;
      const o = i * 3;
      img[o] += (color[0] - img[o]) * a;
      img[o + 1] += (color[1] - img[o + 1]) * a;
      img[o + 2] += (color[2] - img[o + 2]) * a;
    }
  }
}

// ---------- Text ----------
let font = null;
const getFont = () => (font ??= loadFont(FONT_FILE));
const textWidth = (text, size) => [...text].reduce((w, ch) => w + getFont().advance(getFont().glyphIndex(ch.codePointAt(0))), 0) * size / getFont().unitsPerEm;

function drawText(layer, text, x, baseline, size) {
  const f = getFont();
  const k = size / f.unitsPerEm;
  for (const ch of text) {
    const g = f.glyphIndex(ch.codePointAt(0));
    for (const c of f.contours(g)) layer.contour(c.map((p) => ({ x: x + p.x * k, y: baseline - p.y * k, on: p.on })));
    x += f.advance(g) * k;
  }
  return x;
}

// Breaks at spaces (keep-all, like the site's CSS); a word wider than a line is split by character.
function wrap(text, size, maxWidth) {
  const lines = [];
  let line = '';
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const tryLine = line ? `${line} ${word}` : word;
    if (textWidth(tryLine, size) <= maxWidth) { line = tryLine; continue; }
    if (line) lines.push(line);
    line = '';
    let chunk = '';
    for (const ch of word) {
      if (textWidth(chunk + ch, size) > maxWidth && chunk) { lines.push(chunk); chunk = ''; }
      chunk += ch;
    }
    line = chunk;
  }
  if (line) lines.push(line);
  return lines;
}

// ---------- Shapes ----------
function circle(img, cx, cy, r, color, alpha) {
  for (let y = Math.max(0, Math.floor(cy - r - 1)); y < Math.min(H, Math.ceil(cy + r + 1)); y++) {
    for (let x = Math.max(0, Math.floor(cx - r - 1)); x < Math.min(W, Math.ceil(cx + r + 1)); x++) {
      const a = Math.max(0, Math.min(1, r - Math.hypot(x + 0.5 - cx, y + 0.5 - cy) + 0.5)) * alpha;
      if (!a) continue;
      const o = (y * W + x) * 3;
      for (let c = 0; c < 3; c++) img[o + c] += (color[c] - img[o + c]) * a;
    }
  }
}

function roundRect(img, x0, y0, w, h, r, color, alpha) {
  for (let y = Math.floor(y0); y < Math.ceil(y0 + h); y++) {
    for (let x = Math.floor(x0); x < Math.ceil(x0 + w); x++) {
      const qx = Math.max(x0 + r - (x + 0.5), 0, x + 0.5 - (x0 + w - r));
      const qy = Math.max(y0 + r - (y + 0.5), 0, y + 0.5 - (y0 + h - r));
      const a = Math.max(0, Math.min(1, r - Math.hypot(qx, qy) + 0.5)) * alpha;
      if (!a) continue;
      const o = (y * W + x) * 3;
      for (let c = 0; c < 3; c++) img[o + c] += (color[c] - img[o + c]) * a;
    }
  }
}

// ---------- PNG ----------
const CRC = new Int32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c; });
function crc32(b) { let c = -1; for (const x of b) c = CRC[(c ^ x) & 255] ^ (c >>> 8); return (c ^ -1) >>> 0; }
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}
function encodePng(img) {
  const raw = Buffer.alloc((W * 3 + 1) * H);
  for (let y = 0; y < H; y++) {
    raw[y * (W * 3 + 1)] = 0;
    for (let i = 0; i < W * 3; i++) raw[y * (W * 3 + 1) + 1 + i] = Math.round(Math.max(0, Math.min(255, img[y * W * 3 + i])));
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(W, 0); ihdr.writeUInt32BE(H, 4); ihdr[8] = 8; ihdr[9] = 2;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0)),
  ]);
}

// ---------- Card ----------
const LEFT = 96;
const MAX_W = W - LEFT * 2;

// Returns a PNG Buffer: category pill, the title (up to 3 lines) and the site name, on the site's blue.
export function renderOgImage({ title, category, siteName, siteHost }) {
  const img = new Float32Array(W * H * 3);
  for (let i = 0; i < W * H; i++) img.set(BG, i * 3);
  circle(img, 1100, 120, 280, WHITE, 0.16);
  circle(img, 1200, 620, 240, WHITE, 0.16);

  // Category pill
  const catSize = 28;
  const catW = textWidth(category, catSize);
  roundRect(img, LEFT, 92, catW + 40, 50, 25, WHITE, 0.2);
  const cat = new Layer();
  drawText(cat, category, LEFT + 20, 92 + 35, catSize);
  cat.paint(img, WHITE);

  // Title: largest size that fits in 3 lines
  let size = 72;
  let lines = wrap(title, size, MAX_W);
  for (const s of [66, 60, 54, 48]) {
    if (lines.length <= 3) break;
    size = s; lines = wrap(title, size, MAX_W);
  }
  if (lines.length > 3) { lines = lines.slice(0, 3); lines[2] = `${lines[2].replace(/.$/, '')}…`; }
  const lh = Math.round(size * 1.32);
  const top = 190 + Math.round((3 - lines.length) * lh * 0.35);
  const t = new Layer();
  lines.forEach((ln, i) => drawText(t, ln, LEFT, top + size + i * lh, size));
  t.paint(img, WHITE);

  // Footer: site name and address
  const foot = new Layer();
  const x = drawText(foot, siteName, LEFT, 548, 34);
  foot.paint(img, WHITE);
  const host = new Layer();
  drawText(host, siteHost, x + 20, 548, 26);
  host.paint(img, WHITE, 0.75);

  return encodePng(img);
}
