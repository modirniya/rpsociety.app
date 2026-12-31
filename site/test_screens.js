// node --test site/test_screens.js
// The role generator's screens, in a real browser at phone size. The deck has its own tests; these
// cover what a person holding the phone can and cannot get to. Needs Playwright with Chromium
// (`npm i -g playwright && npx playwright install chromium`). The site itself needs neither.
const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const { chromium } = require("playwright");

const ROOT = path.resolve(__dirname, "..");
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".woff2": "font/woff2",
  ".png": "image/png", ".webmanifest": "application/manifest+json" };
const TOOL = "/tools/role-generator/";
const requests = [];
let server, base, browser;

before(async () => {
  server = http.createServer((req, res) => {
    requests.push(req.url);
    let p = path.normalize(decodeURIComponent(req.url.split("?")[0]));
    if (p.endsWith("/")) p += "index.html";
    fs.readFile(path.join(ROOT, p), (err, data) => {
      res.writeHead(err ? 404 : 200, { "content-type": TYPES[path.extname(p)] || "text/plain" });
      res.end(err ? "not found" : data);
    });
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${server.address().port}`;
  browser = await chromium.launch();
});
after(async () => { await browser.close(); server.close(); });

/** A fresh phone. `clock` lets a test move time by hand. */
async function phone({ clock = false, width = 390, ...opts } = {}) {
  const ctx = await browser.newContext({ viewport: { width, height: 844 }, hasTouch: true, serviceWorkers: "block", ...opts });
  const page = await ctx.newPage();
  page.errors = [];
  page.on("pageerror", (e) => page.errors.push(String(e)));
  if (clock) await page.clock.install();
  return page;
}
async function open(page, url = TOOL) { await page.goto(base + url); await page.waitForSelector("#tool .rt-stage"); }
const text = (page) => page.locator("#tool").innerText();
const stored = (page) => page.evaluate(() => JSON.parse(localStorage.getItem("rps.tool.deal.v2")));
async function startDeal(page) { await page.click("#rt-deal"); await page.waitForSelector("#rt-reveal"); }
async function passAll(page) {
  while (await page.locator("#rt-reveal").count()) { await page.click("#rt-reveal"); await page.click("#rt-hide"); }
}
async function hold(page, ms = 1100) {
  await page.locator("#rt-showall").hover();
  await page.mouse.down();
  await page.waitForTimeout(ms);
  await page.mouse.up();
}

test("while the phone goes round, nothing leads back to a closed card or to the whole deal", async () => {
  const page = await phone();
  await open(page); await startDeal(page);
  const { players } = await stored(page);
  await page.click("#rt-reveal");
  assert.ok((await text(page)).includes(players[0].card.name), "the first player sees their card");
  await page.click("#rt-hide");
  assert.equal(await page.locator("#rt-showall").count(), 0, "no narrator button mid-deal");
  assert.equal(await page.locator("#rt-back").count(), 0, "no way back");
  assert.match(await text(page), /Player 2/);
  assert.ok(!(await text(page)).includes(players[0].card.blurb));
  assert.deepEqual(page.errors, []);
});

test("a card whose time runs out closes for good, and can be kept open longer", async () => {
  const page = await phone({ clock: true });
  await open(page); await startDeal(page);
  await page.click("#rt-reveal");
  await page.click("#rt-more");
  await page.clock.runFor(9000);
  assert.equal(await page.locator(".rt-card").count(), 1, "still open after the first eight seconds");
  await page.clock.runFor(8000);
  assert.equal(await page.locator(".rt-card").count(), 0);
  assert.match(await page.locator(".rt-cover .rt-who").innerText(), /Player 2/);
});

test("locking the phone closes an open card and the whole deal", async () => {
  const page = await phone();
  await open(page); await startDeal(page);
  const lock = () => page.evaluate(() => {
    Object.defineProperty(document, "hidden", { value: true, configurable: true });
    document.dispatchEvent(new Event("visibilitychange"));
    delete document.hidden;
  });
  await page.click("#rt-reveal"); await lock();
  assert.equal(await page.locator(".rt-card").count(), 0);
  assert.equal((await stored(page)).dealIndex, 1);
  await passAll(page); await hold(page);
  assert.equal(await page.locator(".rt-list").count(), 1);
  await lock();
  assert.equal(await page.locator(".rt-list").count(), 0);
});

test("the whole deal needs a full press after the last card, by touch or by keyboard", async () => {
  const page = await phone();
  await open(page); await startDeal(page); await passAll(page);
  await page.click("#rt-showall");
  assert.equal(await page.locator(".rt-list").count(), 0, "a tap is not enough");
  await hold(page);
  assert.equal(await page.locator(".rt-list li").count(), 8);
  await page.click("#rt-hideall");
  await page.focus("#rt-showall");
  await page.keyboard.down("Enter"); await page.waitForTimeout(1100); await page.keyboard.up("Enter");
  assert.equal(await page.locator(".rt-list li").count(), 8);
});

test("the narrator can show one player their own card again, and the list is covered first", async () => {
  const page = await phone();
  await open(page); await startDeal(page); await passAll(page); await hold(page);
  const { players } = await stored(page);
  await page.click('[data-again="2"]');
  assert.equal(await page.locator(".rt-list").count(), 0);
  assert.match(await text(page), /Hand the phone to\s+Player 3/);
  await page.click("#rt-reveal");
  assert.equal(await page.locator(".rt-card-nm").innerText(), players[2].card.name);
  await page.click("#rt-hide");
  assert.match(await text(page), /Everyone has their role/);
});

test("nothing erases a deal without asking", async () => {
  const page = await phone();
  await open(page); await startDeal(page);
  const first = await stored(page);
  await page.click('[data-ask="stop"]'); await page.click("#rt-ask-no");
  assert.deepEqual(await stored(page), first);
  await passAll(page);
  for (const what of ["redeal", "setup"]) {
    await page.click(`[data-ask="${what}"]`);
    assert.match(await text(page), /erases the roles/);
    await page.click("#rt-ask-no");
    assert.deepEqual((await stored(page)).players, first.players, `${what}: kept`);
  }
  await page.click('[data-ask="redeal"]'); await page.click("#rt-ask-yes");
  assert.equal((await stored(page)).dealIndex, 0);
  await page.click('[data-ask="stop"]'); await page.click("#rt-ask-yes");
  assert.equal(await stored(page), null);
  assert.equal(await page.locator("#rt-deal").count(), 1);
});

test("an unfinished deal offers to continue or start over", async () => {
  const page = await phone();
  await open(page); await startDeal(page);
  await page.click("#rt-reveal"); await page.click("#rt-hide");
  await page.reload(); await page.waitForSelector("#rt-continue");
  assert.match(await text(page), /1 of 8 players have seen/);
  await page.click("#rt-continue");
  assert.match(await text(page), /Player 2/);
});

test("Enter moves to the next name, and no text box makes an iPhone zoom", async () => {
  const page = await phone();
  await open(page);
  await page.click('[data-name="0"]');
  await page.keyboard.type("Ava"); await page.keyboard.press("Enter"); await page.keyboard.type("Ben");
  assert.equal(await page.inputValue('[data-name="1"]'), "Ben");
  await page.click("#rt-roles"); await page.click("#rt-add");
  const small = await page.$$eval("#tool input:not([type=checkbox]),#tool textarea", (els) =>
    els.filter((el) => parseFloat(getComputedStyle(el).fontSize) < 16).length);
  assert.equal(small, 0);
});

test("from the home page to a dealt game without the menu", async () => {
  const page = await phone();
  await page.goto(base + "/");
  await page.click('main a:text-is("Deal roles")');
  await page.waitForSelector("#rt-deal"); await startDeal(page); await passAll(page);
  assert.match(await text(page), /Everyone has their role/);
});

test("every setup page opens the dealer at its own size, with exactly the roles it lists", async () => {
  const page = await phone();
  for (let n = 5; n <= 12; n++) {
    await page.goto(`${base}/setups/${n}-players/`);
    const listed = await page.$$eval(".card li", (els) => els.map((el) => el.textContent));
    await page.click('main a:text-is("Deal these roles")');
    await page.waitForSelector("#rt-deal");
    assert.equal(await page.locator(".rt-stepper b").innerText(), String(n));
    const pills = (await page.locator(".rt-comp").innerText()).replace(/ ×\d+/g, "").split(/\s*\n\s*/);
    assert.deepEqual(new Set(pills), new Set([...listed, "Citizen"]), `${n} players`);
    assert.ok(!page.url().includes("?"), "a reload does not set the size again");
  }
});

test("a link to a size keeps the group's own table one tap away, and never touches a deal", async () => {
  const page = await phone();
  await open(page);
  await page.fill('[data-name="0"]', "Ava");
  await page.click("#rt-roles"); await page.click('[data-bump="mayor:1"]'); await page.click('[data-bump="citizen:-1"]');
  await page.click("#rt-plus");
  await open(page, TOOL + "?players=6");
  assert.equal(await page.locator(".rt-stepper b").innerText(), "6");
  assert.equal(await page.inputValue('[data-name="0"]'), "Ava");
  await page.click("#rt-before");
  assert.equal(await page.locator(".rt-stepper b").innerText(), "9");
  assert.match(await page.locator(".rt-comp").innerText(), /Mayor/);
  await startDeal(page);
  const before = await stored(page);
  await open(page, TOOL + "?players=6");
  assert.deepEqual(await stored(page), before);
  await open(page, TOOL + "?players=99");
  assert.deepEqual(await stored(page), before);
});

test("no page is wider than a phone, and no table scrolls sideways on one", async () => {
  const page = await phone({ width: 360 });
  for (const url of ["/", "/setups/", "/setups/8-players/", "/setups/12-players/", "/how-to-play/", "/game-nights/", TOOL]) {
    await page.goto(base + url);
    const over = await page.evaluate(() => [
      document.documentElement.scrollWidth - innerWidth,
      ...[...document.querySelectorAll(".scroller")].map((s) => s.scrollWidth - s.clientWidth),
    ]);
    assert.ok(over.every((x) => x <= 0), `${url}: ${over}`);
  }
});
