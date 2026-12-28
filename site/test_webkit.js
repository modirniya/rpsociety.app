// node --test site/test_webkit.js
// The dealer and the players' cards in WebKit, the engine every iPhone browser uses, on a
// phone-sized screen. Skipped, and says so, where WebKit isn't installed (see site/webkit.js).
// Needs Playwright with Chromium for the other phone, and `npm i --no-save zxing-wasm jsqr`.
const { describe, test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { chromium } = require("playwright");
const { serve } = require("./testing.js");
const { photograph, pixels, read } = require("./camera.js");
const webkit = require("./webkit.js");

const TOOL = "/tools/role-generator/";
const missing = webkit.missing();
describe("in WebKit", { skip: missing ? `WebKit was NOT tested: install ${missing}` : false }, () => {
  let site, iphone, browser;
  before(async () => {
    site = await serve();
    [iphone, browser] = await Promise.all([webkit.launch(), chromium.launch()]);
  });
  after(async () => { await iphone?.close(); await browser?.close(); site?.close(); });

  const stored = () => iphone.run('return JSON.parse(localStorage.getItem("rps.tool.deal.v2"));');
  const fresh = async () => {
    await iphone.goto(site.base + TOOL);
    await iphone.run("localStorage.clear();");
    await iphone.reload();
  };

  test("the screen is a phone's, and no page is wider than it", async () => {
    await fresh();
    assert.deepEqual(await iphone.run("return [innerWidth, innerHeight, devicePixelRatio];"), [390, 844, 3]);
    for (const url of ["/", TOOL, "/card/", "/setups/", "/tools/werewolf-role-generator/", "/narrator-script/", "/printable-cards/"]) {
      await iphone.goto(site.base + url);
      assert.ok(await iphone.run("return document.documentElement.scrollWidth <= innerWidth;"), url);
    }
  });

  test("an iPhone deals by passing it round, resumes after a reload, and shows the narrator the deal", async () => {
    await fresh();
    await iphone.click("#rt-deal");
    const { players } = await stored();
    for (const [i, player] of players.entries()) {
      if (i === 3) { await iphone.reload(); await iphone.click("#rt-continue"); }
      await iphone.click("#rt-reveal");
      assert.equal(await iphone.text(".rt-card-nm"), player.card.name);
      await iphone.click("#rt-hide");
      assert.equal(await iphone.count(".rt-card"), 0);
    }
    await iphone.click("#rt-showall");
    assert.equal(await iphone.count(".rt-list"), 0, "a tap is not enough");
    await iphone.hold("#rt-showall", 1200);
    assert.equal(await iphone.count(".rt-list li"), 8);
  });

  test("an iPhone hosts, and the others scan its screen", async () => {
    await fresh();
    await iphone.click("#rt-deal-codes");
    const { players } = await stored();
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: "block" });
    const theirs = await ctx.newPage();
    for (const player of players) {
      const photo = photograph(await pixels(theirs, await iphone.shot(".rt-qr")), { size: 420, tilt: 15, turn: 8, soft: 1, noise: 5 });
      const url = await read(photo);
      assert.ok(url?.startsWith(site.base + "/card/#"), `${player.name}: the camera reads the code`);
      await theirs.goto(url);
      await theirs.tap("#rt-show");
      assert.equal(await theirs.locator(".rt-card-nm").innerText(), player.card.name);
      await iphone.click("#rt-next");
    }
  });

  test("an iPhone scans another phone's screen and opens its own role", async () => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true, serviceWorkers: "block" });
    const host = await ctx.newPage();
    await host.goto(site.base + TOOL);
    await host.tap("#rt-deal-codes");
    const { players } = await host.evaluate(() => JSON.parse(localStorage.getItem("rps.tool.deal.v2")));
    for (const player of players) {
      const shot = await pixels(host, (await host.locator(".rt-qr").screenshot()).toString("base64"));
      const url = await read(photograph(shot, { size: 420, tilt: 15, turn: -8, soft: 1, noise: 5 }));
      await iphone.goto(url);
      assert.ok((await iphone.text("#card")).includes(player.name));
      assert.ok(!(await iphone.text("#card")).includes(player.card.name), "covered until they ask");
      await iphone.click("#rt-show");
      assert.equal(await iphone.text(".rt-card-nm"), player.card.name);
      const mates = players.filter((q) => q.id !== player.id && q.card.side === "mafia" && player.card.side === "mafia").map((q) => q.name);
      assert.deepEqual(await iphone.run('return [...document.querySelectorAll(".rt-mates b")].map((b) => b.innerText);'), mates);
      await iphone.click("#rt-hide");
      assert.equal(await iphone.count(".rt-card"), 0);
      await host.tap("#rt-next");
    }
  });
});
