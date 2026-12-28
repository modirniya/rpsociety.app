// A stand-in for a second phone's camera: it photographs a code on a screen, then reads the photo
// with decoders that share nothing with the code's maker. Needs `npm i --no-save zxing-wasm jsqr`.
const fs = require("node:fs");
const path = require("node:path");

// What a phone's camera makes of a code on another phone's screen: tilted, turned, small, soft,
// dim, unevenly lit and noisy. Greyscale in, greyscale out, and the same picture every time.
function random(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function blur(src, w, h, sigma) {
  if (!sigma) return src;
  const r = Math.ceil(sigma * 3), k = [];
  for (let i = -r; i <= r; i++) k.push(Math.exp((-i * i) / (2 * sigma * sigma)));
  const sum = k.reduce((a, b) => a + b);
  const pass = (a, dx, dy) => {
    const out = new Float32Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      let v = 0;
      for (let i = -r; i <= r; i++) {
        const xx = Math.min(w - 1, Math.max(0, x + i * dx)), yy = Math.min(h - 1, Math.max(0, y + i * dy));
        v += a[yy * w + xx] * k[i + r];
      }
      out[y * w + x] = v / sum;
    }
    return out;
  };
  return pass(pass(src, 1, 0), 0, 1);
}

/**
 * @param {{data: Uint8Array, width: number, height: number}} shot the code as the screen shows it
 * @param size   how wide the code is in the camera's picture, in pixels
 * @param tilt   degrees the screen leans away from the camera
 * @param turn   degrees it is rotated
 * @param soft   blur, in camera pixels
 * @param white  brightness of the screen's white, 0-255 (black is a fifth of it, as in a lit room)
 * @param glare  a bright patch over one corner, 0-1
 * @param noise  sensor noise
 */
function photograph(shot, { size = 420, tilt = 0, turn = 0, soft = 0.7, white = 220, glare = 0, noise = 4, seed = 1 } = {}) {
  const W = Math.round(size * 1.6), H = W, out = new Float32Array(W * H), rnd = random(seed);
  const a = (turn * Math.PI) / 180, t = (tilt * Math.PI) / 180, far = 3 * size; // seen from three code-widths away
  const cos = Math.cos(a), sin = Math.sin(a), sub = 3;
  const black = white * 0.2, bg = white * 0.35;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    let sum = 0;
    for (let j = 0; j < sub; j++) for (let i = 0; i < sub; i++) {
      // From a camera pixel back to the tilted screen.
      const px = x + (i + 0.5) / sub - W / 2, py = y + (j + 0.5) / sub - H / 2;
      const v = (py * far) / (far * Math.cos(t) - py * Math.sin(t)), u = (px * (far + v * Math.sin(t))) / far;
      const sx = ((u * cos + v * sin) / size + 0.5) * shot.width, sy = ((v * cos - u * sin) / size + 0.5) * shot.height;
      const inside = sx >= 0 && sy >= 0 && sx < shot.width && sy < shot.height;
      sum += inside ? black + (shot.data[(sy | 0) * shot.width + (sx | 0)] / 255) * (white - black) : bg;
    }
    out[y * W + x] = sum / (sub * sub);
  }
  const lens = blur(out, W, H, soft), data = new Uint8ClampedArray(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const d = Math.hypot(x - W * 0.7, y - H * 0.3) / (W * 0.35);
    const g = glare * 255 * Math.exp(-d * d);
    const n = noise * Math.sqrt(-2 * Math.log(1 - rnd())) * Math.cos(2 * Math.PI * rnd());
    data[y * W + x] = lens[y * W + x] * (1 - glare * 0.3) + g * 0.5 + n;
  }
  return { data, width: W, height: H };
}

/** Any browser page can unpack a PNG for us. Returns its grey levels. */
async function pixels(page, png) {
  const shot = await page.evaluate(async (src) => {
    const img = new Image();
    img.src = "data:image/png;base64," + src;
    await img.decode();
    const c = document.createElement("canvas");
    c.width = img.width; c.height = img.height;
    const g = c.getContext("2d");
    g.drawImage(img, 0, 0);
    const rgba = g.getImageData(0, 0, c.width, c.height).data;
    let grey = "";
    for (let i = 0; i < rgba.length; i += 4) grey += String.fromCharCode(Math.round((rgba[i] + rgba[i + 1] + rgba[i + 2]) / 3));
    return { grey: btoa(grey), width: c.width, height: c.height };
  }, png);
  return { data: Buffer.from(shot.grey, "base64"), width: shot.width, height: shot.height };
}

let ready;
/** What the photo says, or null. `second` asks a second, unrelated decoder instead. */
async function read(photo, { second = false } = {}) {
  const zxing = require("zxing-wasm/reader"), jsQR = require("jsqr");
  ready ||= (async () => {
    const wasm = path.join(path.dirname(require.resolve("zxing-wasm/reader")), "../../reader/zxing_reader.wasm");
    await zxing.prepareZXingModule({ overrides: { wasmBinary: new Uint8Array(fs.readFileSync(wasm)).buffer }, fireImmediately: true });
  })();
  await ready;
  const { width, height } = photo, data = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < photo.data.length; i++) { data.fill(photo.data[i], 4 * i, 4 * i + 3); data[4 * i + 3] = 255; }
  if (second) return jsQR(data, width, height)?.data ?? null;
  const found = await zxing.readBarcodes({ data, width, height }, { formats: ["QRCode"], tryHarder: true });
  return found.length ? found[0].text : null;
}

module.exports = { photograph, pixels, read };
