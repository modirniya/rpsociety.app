// node --test site/test_scan.js
// A table of phones without the phones: every code is drawn on a phone-sized screen, photographed
// by a simulated camera (site/camera.js), read by a separate decoder, and the address it reads is
// opened on another phone. Needs Playwright with Chromium, and `npm i --no-save zxing-wasm jsqr`.
const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { chromium } = require("playwright");
const { serve } = require("./testing.js");
const D = require("./js/deck.js");
const { photograph, pixels, read } = require("./camera.js");

const TOOL = "/tools/role-generator/";
let site, browser;
before(async () => { site = await serve(); browser = await chromium.launch(); });
after(async () => { await browser.close(); site.close(); });

/** How people hold a phone up to another one. `size` is the code's width in the camera's picture;
 *  a phone's preview is at least 1080 wide, so 220 is a code that fills a fifth of it. */
const POSES = {
  "close up": { size: 600 },
  "at arm's length": { size: 300 },
  "across a table": { size: 220 },
  "leaning back": { tilt: 40, size: 500 },
  "turned a third of the way round": { turn: 33 },
  "upside down": { turn: 180 },
  "out of focus": { soft: 1.4 },
  "a dim screen in a dark room": { white: 70, noise: 6 },
  "a lamp reflected in the glass": { glare: 0.5 },
  "a bit of everything": { size: 480, tilt: 20, turn: 12, soft: 1, white: 110, noise: 6, glare: 0.25 },
};

async function phone({ width = 390, scale = 3, ...opts } = {}) {
  const ctx = await browser.newContext({ viewport: { width, height: 844 }, deviceScaleFactor: scale, isMobile: true, hasTouch: true, serviceWorkers: "block", ...opts });
  const page = await ctx.newPage();
  page.errors = [];
  page.on("pageerror", (e) => page.errors.push(String(e)));
  return page;
}
const stored = (page) => page.evaluate(() => JSON.parse(localStorage.getItem("rps.tool.deal.v2")));
const code = async (page) => pixels(page, (await page.locator(".rt-qr").screenshot()).toString("base64"));
/** The current player's link. Its padding is random each time, so compare what is on the card. */
const link = (page) => page.evaluate(() => {
  const d = JSON.parse(localStorage.getItem("rps.tool.deal.v2"));
  return location.origin + "/card/#" + RPSDeck.packCard(d.players, d.players[d.dealIndex], d.dealtAt);
});

function same(got, want, why) {
  assert.ok(got, `${why}: nothing read`);
  assert.equal(got.length, want.length, why);
  assert.equal(got.split("#")[0], want.split("#")[0], why);
  assert.deepEqual(D.unpackCard(got.split("#")[1]), D.unpackCard(want.split("#")[1]), why);
}

/** Open what the camera read on a phone of its own, and check whose card it is. */
async function opens(url, player, players, opts) {
  const theirs = await phone(opts);
  await theirs.goto(url);
  assert.ok((await theirs.locator("#card").innerText()).includes(player.name));
  await theirs.tap("#rt-show");
  assert.equal(await theirs.locator(".rt-card-nm").innerText(), player.card.name);
  const mates = players.filter((q) => q.id !== player.id && q.card.side === "mafia" && player.card.side === "mafia").map((q) => q.name);
  assert.deepEqual(await theirs.locator(".rt-mates b").allInnerTexts(), mates);
  assert.deepEqual(theirs.errors, []);
  await theirs.context().close();
}

/** Put a table with our own card text on screen, `blurb` characters of it. */
async function table(page, blurb) {
  await page.evaluate((n) => {
    const card = { id: "cx", name: "رئیس بزرگ مافیا", side: "mafia", color: "#C62828", icon: "👑", knowsTeam: true,
      blurb: "شما هر شب یک نفر را انتخاب می‌کنید. ".repeat(9).slice(0, n) };
    const players = [0, 1, 2, 3, 4, 5, 6, 7].map((id) => ({ id, name: "محمدرضا کریمی " + (id + 1), card }));
    localStorage.setItem("rps.tool.deal.v2", JSON.stringify({ players, dealIndex: 0, mode: "codes", dealtAt: 1766880000000 }));
  }, blurb);
  await page.reload();
  await page.click("#rt-continue");
}

test("a whole table scans its codes, and each phone opens its own role", async () => {
  const host = await phone();
  await host.goto(site.base + TOOL);
  await host.tap("#rt-deal-codes");
  const { players } = await stored(host), poses = Object.values(POSES);
  for (const [i, player] of players.entries()) {
    const screen = await code(host);
    const seen = await read(photograph(screen, { ...poses[i % poses.length], seed: i + 1 }));
    same(seen, await link(host), player.name);
    await opens(seen, player, players);
    await host.tap("#rt-next");
  }
  assert.match(await host.locator("#tool").innerText(), /Everyone has their role/);
});

test("the finest code the page will draw still scans, however the phone is held", async () => {
  const host = await phone();
  await host.goto(site.base + TOOL);
  // The longest card text that still gets a code: one more character and the page offers a link instead.
  let lo = 0, hi = 240;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    await table(host, mid);
    if (await host.locator(".rt-qr").count()) lo = mid; else hi = mid;
  }
  await table(host, hi);
  assert.match(await host.locator(".rt-code").innerText(), /too much text for a code/);
  await table(host, lo);
  const want = await link(host), screen = await code(host);
  assert.ok(want.length > 890, `${want.length} characters, close to the page's limit`);
  // This one needs two camera pixels to a dot, so it must fill a quarter of the picture, not a fifth.
  const poses = { ...POSES, "across a table": { size: 250 } };
  for (const [name, pose] of Object.entries(poses)) same(await read(photograph(screen, pose)), want, name);
  assert.equal(await read(photograph(screen, { soft: 8 })), null, "and a hopeless picture reads as nothing");
  const { players } = await stored(host);
  await opens(want, players[0], players);
});

test("codes scan off small, old and dark-themed screens, with a second decoder agreeing", async () => {
  for (const opts of [{ width: 320, scale: 2 }, { width: 360, scale: 2, colorScheme: "dark" }, { width: 430, scale: 3, colorScheme: "light" }]) {
    const host = await phone(opts);
    await host.goto(site.base + TOOL);
    await host.tap("#rt-deal-codes");
    const { players } = await stored(host), want = await link(host), screen = await code(host);
    for (const pose of [{ size: 420 }, { size: 420, tilt: 25 }, { size: 420, glare: 0.3 }]) {
      const photo = photograph(screen, pose), why = JSON.stringify({ ...opts, ...pose });
      const first = await read(photo);
      same(first, want, why);
      // The second decoder is a simple one that often misses a tilted code, so it is asked for the rest.
      if (!pose.tilt) assert.equal(await read(photo, { second: true }), first, why);
    }
    await opens(want, players[0], players, opts);
    await host.context().close();
  }
});
