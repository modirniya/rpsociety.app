// node --test site/test_hard.js
// What goes wrong at a real table: a second tab, a phone that kills the page, a bad connection,
// data saved by an older version, and people pressing anything at all. Every random run prints its
// seed when it fails; repeat it with SEED=<n>. RUNS=<n> plays more of them.
const { describe, test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { chromium } = require("playwright");
const { serve } = require("./testing.js");

const TOOL = "/tools/role-generator/";
const WOLF = "/tools/werewolf-role-generator/";
const DEAL = "rps.tool.deal.v2", GROUP = "rps.tool.group.v2";
let site, browser;

async function phone({ workers = "block" } = {}) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, serviceWorkers: workers });
  return tab(ctx);
}
async function tab(ctx) {
  const page = await ctx.newPage();
  page.errors = [];
  page.on("pageerror", (e) => page.errors.push(String(e)));
  return page;
}
async function open(page, url = TOOL) { await page.goto(site.base + url); await page.waitForSelector("#tool .rt-stage"); }
const text = (page) => page.locator("#tool").innerText();
const stored = (page) => page.evaluate((k) => JSON.parse(localStorage.getItem(k)), DEAL);
const put = (page, key, value) => page.evaluate(([k, v]) => localStorage.setItem(k, v), [key, typeof value === "string" ? value : JSON.stringify(value)]);
async function resume(page) { if (await page.locator("#rt-continue").count()) await page.click("#rt-continue"); }

/** A small seeded generator, so any failure can be played again. */
function random(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe("a real table", { concurrency: 4 }, () => {
before(async () => { site = await serve(); browser = await chromium.launch(); });
after(async () => { await browser.close(); site.close(); });

test("a second tab left in setup cannot erase a deal", async () => {
  const one = await phone(); await open(one);
  const two = await tab(one.context()); await open(two);
  await two.click("#rt-deal");
  const dealt = await stored(two);
  await one.bringToFront();
  const plus = one.locator("#rt-plus");
  if (await plus.count()) await plus.click();
  assert.deepEqual((await stored(one))?.players, dealt.players, "still there");
  assert.match(await text(one), /This deal is not finished/, "and the first tab shows it");
  assert.deepEqual([...one.errors, ...two.errors], []);
});

test("a second tab cannot show a card that was closed in the first", async () => {
  const one = await phone(); await open(one); await one.click("#rt-deal");
  const two = await tab(one.context()); await open(two); await resume(two);
  assert.match(await text(two), /Hand the phone to\s+Player 1/);
  await one.bringToFront(); await resume(one);
  for (let i = 0; i < 3; i++) { await one.click("#rt-reveal"); await one.click("#rt-hide"); }
  await two.bringToFront(); await resume(two);
  assert.match(await text(two), /Hand the phone to\s+Player 4/);
  await one.bringToFront(); await resume(one);
  assert.match(await text(one), /Hand the phone to\s+Player 4/);
});

test("a deal ended in one tab does not come back from the other", async () => {
  const one = await phone(); await open(one); await one.click("#rt-deal");
  const two = await tab(one.context()); await open(two); await resume(two);
  await one.click('[data-ask="stop"]').catch(async () => { await resume(one); await one.click('[data-ask="stop"]'); });
  await one.click("#rt-ask-yes");
  assert.equal(await stored(one), null);
  assert.equal(await two.locator("#rt-deal").count(), 1, "the other tab is back in setup too");
});

test("a phone that kills the page while a card is open does not offer that card to the next person", async () => {
  const page = await phone(); await open(page); await page.click("#rt-deal");
  const { players } = await stored(page);
  await page.click("#rt-reveal");
  // Killed: nothing on the page gets to run, and all that is left is what was saved.
  const saved = await page.evaluate(() => JSON.stringify(localStorage));
  const next = await phone(); await open(next);
  await next.evaluate((s) => Object.entries(JSON.parse(s)).forEach(([k, v]) => localStorage.setItem(k, v)), saved);
  await next.reload(); await resume(next);
  assert.match(await text(next), /Hand the phone to\s+Player 2/);
  await next.click("#rt-reveal");
  assert.ok((await text(next)).includes(players[1].card.name));
});

test("leaving the page and coming back does not show what was open", async () => {
  const page = await phone(); await open(page); await page.click("#rt-deal");
  await page.click("#rt-reveal");
  await page.goto(site.base + "/roles/"); await page.goBack();
  await page.waitForSelector("#tool .rt-stage");
  assert.equal(await page.locator(".rt-card").count(), 0);
  await resume(page);
  assert.match(await text(page), /Player 2/);
});

test("whatever an older version or a fault left behind, the tool opens and can deal", async () => {
  const card = { id: "citizen", name: "Citizen", side: "town", color: "#78909C", icon: "👤", blurb: "", knowsTeam: false };
  const p = (id, name = "P" + id, c = card) => ({ id, name, card: c });
  const cases = {
    "names that are not text": [GROUP, { n: 5, names: [1, null, {}, ["x"], "Ava"] }],
    "a size that is not whole": [GROUP, { n: 7.5, names: [] }],
    "a size as text": [GROUP, { n: "8", names: [] }],
    "roles that are not a list": [GROUP, { n: 6, names: [], custom: { overrides: [], roles: "x" }, comp: { nope: 3 } }],
    "a table of nonsense counts": [GROUP, { n: 6, names: [], comp: { citizen: -4, mafia: "two", doctor: 1e9 } }],
    "an override that is empty": [GROUP, { n: 6, names: [], custom: { overrides: { mafia: null, citizen: 7 }, roles: [null, 3, { id: "c1" }] } }],
    "another game's table that is broken": [GROUP, { n: 6, names: [], game: "werewolf", comp: null, shelf: { mafia: 5, werewolf: "x" } }],
    "half a file": [GROUP, '{"n":8,"names":["Av'],
    "a bare number": [GROUP, "42"],
    "a deal with no names": [DEAL, { players: [{ id: 0, card }, { id: 1, card }, { id: 2, card }], dealIndex: 0 }],
    "a deal with empty cards": [DEAL, { players: [p(0, "A", {}), p(1), p(2)], dealIndex: 0 }],
    "a place before the first player": [DEAL, { players: [p(0), p(1), p(2)], dealIndex: -3 }],
    "a place past the last player": [DEAL, { players: [p(0), p(1), p(2)], dealIndex: 99 }],
    "a deal from the first version": [DEAL, { players: [p(0), p(1), p(2)], dealIndex: 1 }],
  };
  const page = await phone(); await open(page);
  for (const [what, [key, value]] of Object.entries(cases)) {
    await page.evaluate(() => localStorage.clear());
    await put(page, key, value);
    page.errors.length = 0;
    await page.reload();
    assert.deepEqual(page.errors, [], what);
    assert.equal(await page.locator("#tool .rt-stage").count() > 0, true, `${what}: the tool draws`);
    assert.ok(!/undefined|NaN|\[object/.test(await text(page)), `${what}: ${await text(page)}`);
    if (await page.locator('[data-ask="stop"],[data-ask="setup"]').count()) {
      await page.locator('[data-ask="stop"],[data-ask="setup"]').first().click(); await page.click("#rt-ask-yes");
    }
    await page.click("#rt-deal", { timeout: 3000 }).catch(async () => assert.fail(`${what}: cannot deal. ${await text(page)}`));
    await page.click("#rt-reveal", { timeout: 3000 }).catch(async () => assert.fail(`${what}: ${await text(page)}`));
    assert.equal(await page.locator(".rt-card").count(), 1, what);
    assert.deepEqual(page.errors, [], what);
  }
});

test("a game dealt before the host's sheet existed still wakes its roles, and a spoiled sheet still opens", async () => {
  const D = require("./js/deck.js"), page = await phone(); await open(page);
  const players = D.deal(["A", "B", "C", "D", "E", "F", "G"], D.STANDARD[7], D.catalog(null)).map((p) => {
    const { wakes, order, sideName, ...card } = p.card;
    return { ...p, card };
  });
  const sheets = [undefined, { n: 2, step: -4, dead: [99, "x"], timer: {} }, { n: 1e9, phase: "day", step: 0, dead: [], timer: { total: "x", endsAt: -1 } }, { n: "two" }];
  for (const [i, sheet] of sheets.entries()) {
    await put(page, DEAL, { players, dealIndex: 7, sheet });
    await page.reload();
    await page.locator("#rt-showall").dispatchEvent("pointerdown"); await page.waitForSelector(".rt-list");
    await page.dispatchEvent("body", "pointerup");
    assert.deepEqual(page.errors, []);
    assert.ok(!/undefined|NaN/.test(await text(page)), await text(page));
    if (i) continue;
    const called = [];
    while (await page.locator("#rt-step-next").count()) { called.push(await page.locator(".rt-say").innerText()); await page.click("#rt-step-next"); }
    for (const role of ["Doctor", "Detective", "Sniper"]) assert.ok(called.some((c) => c.includes(role)), `${role} is called: ${called}`);
  }
});

test("a link to another size, opened during a game, does not change what Deal again deals", async () => {
  const page = await phone(); await open(page);
  await page.click("#rt-roles"); await page.click('[data-bump="mayor:1"]'); await page.click('[data-bump="citizen:-1"]');
  await page.click("#rt-deal");
  const roles = async () => (await stored(page)).players.map((p) => p.card.id).sort();
  const table = await roles();
  assert.ok(table.includes("mayor"));
  await page.goto(site.base + TOOL + "?players=12"); await resume(page);
  while (await page.locator("#rt-reveal").count()) { await page.click("#rt-reveal"); await page.click("#rt-hide"); }
  await page.click('[data-ask="redeal"]'); await page.click("#rt-ask-yes");
  assert.deepEqual(await roles(), table, "the same table again");
  await page.click('[data-ask="stop"]'); await page.click("#rt-ask-yes");
  assert.equal(await page.locator("[data-name]").count(), 12, "the link's size waits in setup");
  await page.click("#rt-before");
  assert.equal(await page.locator("[data-name]").count(), 8);
});

test("opening the Werewolf page during a Mafia game does not turn Deal again into Werewolf", async () => {
  const page = await phone(); await open(page); await page.click("#rt-deal");
  await page.goto(site.base + WOLF); await resume(page);
  while (await page.locator("#rt-reveal").count()) { await page.click("#rt-reveal"); await page.click("#rt-hide"); }
  await page.click('[data-ask="redeal"]'); await page.click("#rt-ask-yes");
  assert.ok((await stored(page)).players.some((p) => p.card.id === "godfather"));
  await page.click('[data-ask="stop"]'); await page.click("#rt-ask-yes");
  assert.equal(await page.locator('button[data-game="werewolf"]').getAttribute("aria-pressed"), "true", "Werewolf waits in setup");
});

test("an error page or a dead connection never replaces the tool", async () => {
  const mine = await serve();
  try {
    const page = await phone({ workers: "allow" });
    await page.goto(mine.base + TOOL);
    await page.evaluate(() => navigator.serviceWorker.ready);
    await page.reload(); await page.waitForSelector("#rt-deal");
    for (const fault of [503, 404, "hang"]) {
      mine.broken = () => fault;
      await page.goto(mine.base + TOOL, { timeout: 15000, waitUntil: "commit" });
      await page.waitForSelector("#rt-deal", { timeout: 5000 }).catch(() => assert.fail(`${fault}: no tool`));
      await page.context().setOffline(true);
      await page.goto(mine.base + TOOL); await page.waitForSelector("#rt-deal", { timeout: 5000 }).catch(() => assert.fail(`offline after ${fault}: no tool`));
      await page.context().setOffline(false);
    }
  } finally { mine.close(); }
});

test("names in any script, very long, or made of code are shown as they are", async () => {
  const names = ["محمدرضا", "דָּוִד", "山田太郎", "👩‍👩‍👧‍👦👩‍👩‍👧‍👦", "<img src=x onerror=x()>", "\"'&amp;", "WWWWWWWWWWWWWWWWWWWWWWWW", "Ava\u202Egnp"];
  const page = await phone(); await open(page);
  await page.setViewportSize({ width: 320, height: 700 });
  for (const [i, n] of names.entries()) await page.fill(`[data-name="${i}"]`, n);
  await page.click("#rt-deal");
  for (const [i, n] of names.entries()) {
    const shown = await page.locator(".rt-who").textContent();
    assert.equal(shown, n, `player ${i + 1}`);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${n} fits`);
    await page.click("#rt-reveal"); await page.click("#rt-hide");
  }
  await page.locator("#rt-showall").dispatchEvent("pointerdown"); await page.waitForSelector(".rt-list");
  const wide = await page.$$eval("#tool *", (els) => els.filter((el) => el.getBoundingClientRect().right > innerWidth + 1).length);
  assert.equal(wide, 0, "the narrator's list fits");
  assert.equal(await page.locator("#tool img").count(), 0);
  assert.deepEqual(page.errors, []);
});

test("a player's own link: covered until asked, covered again after a reload, a lock or the way back, and nothing is kept", async () => {
  const D = require("./js/deck.js"), page = await phone(), url = (d) => `${site.base}/card/#${d}`;
  const ps = D.deal(["Ava", "Ben", "Chen", "Dee", "Eli"], D.STANDARD[5], D.catalog(null));
  const links = ps.map((p) => D.packCard(ps, p, Date.now()));
  const covered = async (why) => {
    const t = await page.locator("#card").innerText();
    assert.equal(await page.locator(".rt-card").count(), 0, why);
    assert.ok(ps.every((p) => !t.includes(p.card.blurb)) && !/Town|Mafia/.test(t), `${why}: ${t}`);
  };
  const show = async (i) => { await page.click("#rt-show"); assert.equal(await page.locator(".rt-card-nm").innerText(), ps[i].card.name); };
  await page.goto(url(links[0])); await covered("on opening"); await show(0);
  await page.reload(); await covered("after a reload"); await show(0);
  await page.goto(site.base + "/roles/"); await page.goBack(); await covered("after coming back"); await show(0);
  await page.evaluate(() => { Object.defineProperty(document, "hidden", { value: true, configurable: true }); document.dispatchEvent(new Event("visibilitychange")); });
  await covered("after a lock");
  await page.goto(url(links[1])); await covered("a second code in the same tab");
  assert.match(await page.locator("#card").innerText(), /Ben/); await show(1);
  assert.equal(await page.evaluate(() => localStorage.length + sessionStorage.length + document.cookie.length), 0, "nothing kept");
  assert.ok(!(await page.title()).includes("Ben"), "the tab's name says nothing");
  assert.ok(site.requests.every((u) => links.every((l) => !u.includes(l))), "and the website was not told");
  for (const bad of ["", "x", links[0].slice(0, 40)]) { await page.goto("about:blank"); await page.goto(url(bad)); assert.match(await page.locator("#card").innerText(), /No card here|can’t be read/); }
  assert.deepEqual(page.errors, []);
});

// ── anybody, pressing anything ──────────────────────────────────────────────────────────────

const RUNS = Number(process.env.RUNS || 6), FIRST = Number(process.env.SEED || Date.now() % 1e6);
for (let r = 0; r < RUNS; r++) {
  const seed = FIRST + r;
  test(`pressing anything at all, seed ${seed}`, async () => {
    const rnd = random(seed), pick = (a) => a[Math.floor(rnd() * a.length)], log = [];
    const page = await phone();
    await page.context().addInitScript((s) => {
      // The deal draws from crypto; make that repeatable too.
      crypto.getRandomValues = (a) => { for (let i = 0; i < a.length; i++) { s = (Math.imul(s ^ (s >>> 15), 0x2c1b3c6d) + 0x9e3779b9) | 0; a[i] = s >>> 0; } return a; };
    }, seed);
    await open(page, seed % 2 ? WOLF : TOOL);
    let deal = null, furthest = 0;
    const steps = Number(process.env.STEPS || 120);
    try {
      for (let k = 0; k < steps; k++) {
        const x = rnd();
        if (x < 0.04) { log.push("reload"); await page.reload(); }
        else if (x < 0.08) {
          log.push("lock");
          await page.evaluate(() => {
            Object.defineProperty(document, "hidden", { value: true, configurable: true });
            document.dispatchEvent(new Event("visibilitychange"));
            delete document.hidden;
          });
        } else {
          const ids = await page.$$eval("#tool button:not([disabled])", (bs) => bs.map((b) => b.id ? "#" + b.id
            : [...b.attributes].filter((a) => a.name.startsWith("data-")).map((a) => `[${a.name}="${a.value}"]`)[0]));
          // Get past setup more often than not, or the walk never leaves it.
          const css = ids.includes("#rt-deal") && rnd() < 0.3 ? "#rt-deal" : pick(ids.filter((i) => i && i !== "#rt-showall" && i !== "#rt-send"));
          if (ids.includes("#rt-showall") && rnd() < 0.5) {
            log.push("hold");
            await page.dispatchEvent("#rt-showall", "pointerdown"); await page.waitForTimeout(950); await page.dispatchEvent("body", "pointerup");
          } else { log.push(css); await page.locator(css).first().dispatchEvent("click"); }
        }
        const last = log[log.length - 1];
        const now = await stored(page);
        assert.deepEqual(page.errors, []);
        assert.ok(await page.locator("#tool .rt-stage, #tool [role=alertdialog]").count(), "something is drawn");
        if (last !== "#rt-ask-yes") {
          if (deal) assert.deepEqual(now?.players, deal.players, "a deal is never lost or changed without a yes");
          if (deal && now.mode !== "codes") assert.ok(now.dealIndex >= furthest, "the deal never goes back to a player who is done");
        }
        if (last === "#rt-ask-yes" || !deal) furthest = 0;
        deal = now; furthest = now ? Math.max(furthest, now.dealIndex) : 0;
        if (now) {
          const seen = await page.locator(".rt-card-nm").allInnerTexts();
          const list = await page.locator(".rt-list li").count();
          assert.ok(seen.length <= 1, "one card at a time");
          if (now.dealIndex < now.players.length) assert.equal(list, 0, "the whole deal waits for the last card");
          if (seen.length && list) assert.fail("a card and the whole deal together");
          if (!seen.length && !list) {
            const t = await text(page), blurbs = now.players.map((p) => p.card.blurb).filter((b) => b.length > 20);
            assert.ok(blurbs.every((b) => !t.includes(b)), "a covered screen shows no card");
          }
        }
      }
    } catch (e) {
      e.message = `seed ${seed}, after: ${log.slice(-12).join(" > ")}\n${e.message}`;
      throw e;
    }
  });
}
});
