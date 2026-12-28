// node --test site/test_screens.js
// The role generator's screens, in a real browser at phone size. The deck has its own tests; these
// cover what a person holding the phone can and cannot get to. Needs Playwright with Chromium
// (`npm i -g playwright && npx playwright install chromium`). The site itself needs neither.
const { describe, test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { chromium } = require("playwright");
const { serve } = require("./testing.js");

const TOOL = "/tools/role-generator/";
const WOLF = "/tools/werewolf-role-generator/";
let site, base, requests, browser;

before(async () => {
  site = await serve();
  ({ base, requests } = site);
  browser = await chromium.launch();
});
after(async () => { await browser.close(); site.close(); });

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

// Each test has its own browser context, so they can share the machine.
describe("the screens", { concurrency: 4 }, () => {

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
  assert.match(await text(page), /The sheet is covered/);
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
  assert.match(await text(page), /1 of 8 players have their card/);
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

/** A phone whose share menu is missing, so "Send a link" copies; the copy lands in page.link(). */
async function host() {
  const page = await phone();
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "share", { value: undefined });
    Object.defineProperty(navigator, "clipboard", { value: { writeText: (t) => { window.copied = t; return Promise.resolve(); } } });
  });
  page.link = async () => {
    await page.evaluate(() => { window.copied = null; });
    await page.click("#rt-send"); await page.waitForFunction(() => window.copied);
    return page.evaluate(() => window.copied);
  };
  return page;
}

test("each player's code opens their own role on their own phone, and the website never sees it", async () => {
  const page = await host();
  await open(page); await page.click("#rt-deal-codes");
  const { players } = await stored(page);
  const links = [];
  for (let i = 0; i < players.length; i++) {
    assert.equal(await page.locator(".rt-qr").count(), 1);
    assert.ok(!(await text(page)).includes(players[i].card.name), "the host's screen does not name the role");
    links.push(await page.link());
    await page.click("#rt-next");
  }
  assert.match(await text(page), /Everyone has their role/);
  assert.equal(new Set(links).size, 8);
  requests.length = 0;
  for (let i = 0; i < links.length; i++) {
    const theirs = await phone();
    await theirs.goto(links[i]);
    const card = theirs.locator("#card");
    assert.ok((await card.innerText()).includes(players[i].name));
    assert.ok(!(await card.innerText()).includes(players[i].card.name), "covered until they ask");
    await theirs.click("#rt-show");
    assert.equal(await theirs.locator(".rt-card-nm").innerText(), players[i].card.name);
    const mates = players.filter((q) => q.id !== i && q.card.side === "mafia" && players[i].card.side === "mafia").map((q) => q.name);
    assert.deepEqual(await theirs.locator(".rt-mates b").allInnerTexts(), mates);
    await theirs.click("#rt-hide"); await theirs.click("#rt-show");
    assert.equal(await theirs.locator(".rt-card").count(), 1, "they can look again");
    assert.deepEqual(theirs.errors, []);
    await theirs.context().close();
  }
  const secrets = links.map((l) => l.split("#")[1]);
  assert.ok(requests.length && requests.every((u) => secrets.every((x) => !u.includes(x))));
});

test("in a codes deal one player can still be shown their card here, and it counts as their turn", async () => {
  const page = await phone();
  await open(page); await page.click("#rt-deal-codes");
  await page.click("#rt-here"); await page.click("#rt-as-code");
  assert.equal((await stored(page)).dealIndex, 0);
  await page.click("#rt-here"); await page.click("#rt-reveal"); await page.click("#rt-hide");
  assert.match(await page.locator(".rt-code .rt-who").innerText(), /Player 2/);
  await page.click("#rt-prev");
  assert.match(await page.locator(".rt-code .rt-who").innerText(), /Player 1/);
  await page.reload(); await page.click("#rt-continue");
  assert.equal(await page.locator(".rt-qr").count(), 1, "a codes deal continues as one");
});

test("after passing one phone, the narrator can still give one player a code", async () => {
  const page = await host();
  await open(page); await startDeal(page); await passAll(page); await hold(page);
  await page.click('[data-again="4"]'); await page.click("#rt-as-code");
  assert.match(await page.link(), /\/card\/#/);
  await page.click("#rt-next");
  assert.match(await text(page), /The sheet is covered/);
});

test("a card's own time limit, clearing it, and a link with nothing in it", async () => {
  const page = await host();
  await open(page); await page.click("#rt-deal-codes");
  const link = await page.link();
  const theirs = await phone({ clock: true });
  await theirs.goto(link); await theirs.click("#rt-show"); await theirs.clock.runFor(9000);
  assert.equal(await theirs.locator(".rt-card").count(), 0);
  await theirs.click("#rt-forget");
  assert.ok(!theirs.url().includes("#"));
  await theirs.goto(base + "/card/"); assert.match(await theirs.locator("#card").innerText(), /No card here/);
  await theirs.goto(base + "/card/#nonsense"); assert.match(await theirs.locator("#card").innerText(), /can’t be read/);
});

test("with no signal, the tool still deals and a card already opened still opens", async () => {
  const page = await phone({ serviceWorkers: "allow" });
  await open(page); await page.click("#rt-deal-codes");
  const { players } = await stored(page);
  const link = await page.evaluate((ps) => "/card/#" + RPSDeck.packCard(ps, ps[0], Date.now()), players);
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => new Promise((r) => {
    if (navigator.serviceWorker.controller) r(); else navigator.serviceWorker.addEventListener("controllerchange", r);
  })));
  await page.context().setOffline(true);
  await page.goto(base + link); await page.click("#rt-show");
  assert.equal(await page.locator(".rt-card-nm").innerText(), players[0].card.name);
  await page.goto(base + TOOL); await page.click("#rt-continue");
  assert.equal(await page.locator(".rt-qr").count(), 1);
});

/** Deal, pass the phone round and open the host's sheet. */
async function sheet(page) { await startDeal(page); await passAll(page); await hold(page); await page.waitForSelector(".rt-now"); }

test("the host's sheet runs a night in order, a day, and the next night", async () => {
  const page = await phone();
  await open(page); await sheet(page);
  const { players } = await stored(page);
  const said = [], say = () => page.locator(".rt-say").innerText();
  while (await page.locator("#rt-step-next").count()) { said.push(await say()); await page.click("#rt-step-next"); }
  assert.deepEqual(said.map((l) => l.replace("“", "").split(",")[0]), ["Everyone", "Mafia", "Doctor", "Detective", "Sniper", "Everyone"]);
  assert.match(said[1], /find each other/);
  assert.match(await text(page), /Day 1/i);

  const doctor = players.findIndex((p) => p.card.id === "doctor");
  await page.click(`[data-dead="${doctor}"]`);
  assert.match(await page.locator("#rt-alive").innerText(), /7 alive · 4 town · 3 mafia/i);
  await page.click("#rt-night");
  assert.match(await text(page), /Night 2/i);
  await page.click("#rt-step-next"); assert.match(await say(), /Choose who dies/);
  await page.click("#rt-step-next"); assert.match(await say(), /Doctor/, "a dead role is still called");
  assert.match(await text(page), /Read it out anyway/);
});

test("undo takes back a death and a step, and the sheet survives a reload, covered", async () => {
  const page = await phone();
  await open(page); await sheet(page);
  await page.click("#rt-step-next"); await page.click('[data-dead="3"]');
  await page.click("#rt-undo");
  assert.match(await page.locator("#rt-alive").innerText(), /8 alive/i);
  await page.click("#rt-undo");
  assert.match(await page.locator(".rt-say").innerText(), /Everyone, close/);
  assert.ok(await page.locator("#rt-undo").isDisabled());
  await page.click('[data-dead="3"]'); await page.click("#rt-step-next");
  await page.reload(); await page.waitForSelector("#rt-showall");
  await page.waitForTimeout(700); // the page is still scrolling to the tool
  const { players } = await stored(page);
  assert.ok(!(await text(page)).includes(players[0].card.name), "covered after a reload");
  await hold(page);
  assert.equal(await page.locator('[data-dead="3"]').getAttribute("aria-pressed"), "true");
  assert.match(await page.locator(".rt-say").innerText(), /Mafia/);
});

test("the timer keeps time while the sheet is covered, can be paused, and stops at zero", async () => {
  const page = await phone({ clock: true });
  await open(page); await startDeal(page); await passAll(page);
  await page.locator("#rt-showall").hover(); await page.mouse.down(); await page.clock.runFor(1000); await page.mouse.up();
  while (await page.locator("#rt-step-next").count()) await page.click("#rt-step-next");
  const clock = () => page.locator("#rt-clock").innerText();
  await page.click('[data-mins="2"]'); await page.clock.runFor(30000);
  assert.match(await clock(), /^1:(30|29)$/);
  await page.click("#rt-timer"); const paused = await clock(); await page.clock.runFor(20000);
  assert.equal(await clock(), paused);
  await page.click("#rt-timer"); await page.click("#rt-hideall"); await page.clock.runFor(30000);
  assert.match(await clock(), /^(1:00|0:59)$/);
  await page.clock.runFor(70000);
  assert.equal(await clock(), "Time’s up");
  assert.deepEqual(page.errors, []);
});

test("time's up is heard and felt, and the screen stays on only while the sheet is open", async () => {
  const page = await phone({ clock: true });
  await page.addInitScript(() => {
    // Listen in on whatever is sent to the speaker, and note what the phone is asked to do.
    window.asked = { buzz: [], awake: 0 };
    const connect = AudioNode.prototype.connect;
    AudioNode.prototype.connect = function (to, ...rest) {
      if (to instanceof AudioDestinationNode) {
        window.ear ||= new AnalyserNode(this.context, { fftSize: 32768 });
        connect.call(this, window.ear);
      }
      return connect.call(this, to, ...rest);
    };
    navigator.vibrate = (p) => { window.asked.buzz.push(p); return true; };
    Object.defineProperty(navigator, "wakeLock", { value: { request: async () => { window.asked.awake++; return { release: async () => { window.asked.awake--; } }; } } });
  });
  await open(page); await startDeal(page); await passAll(page);
  await page.locator("#rt-showall").hover(); await page.mouse.down(); await page.clock.runFor(1000); await page.mouse.up();
  assert.equal(await page.evaluate(() => window.asked.awake), 1, "kept on while the sheet is open");
  while (await page.locator("#rt-step-next").count()) await page.click("#rt-step-next");
  await page.click('[data-mins="1"]'); await page.clock.runFor(59000);
  assert.deepEqual(await page.evaluate(() => [!!window.ear, window.asked.buzz.length]), [false, 0], "silent until time is up");
  await page.clock.runFor(2000);
  await page.waitForTimeout(500);
  const heard = await page.evaluate(() => {
    const wave = new Float32Array(window.ear.fftSize), notes = new Float32Array(window.ear.frequencyBinCount);
    window.ear.getFloatTimeDomainData(wave); window.ear.getFloatFrequencyData(notes);
    return { loud: Math.max(...wave), pitch: notes.indexOf(Math.max(...notes)) * window.ear.context.sampleRate / window.ear.fftSize };
  });
  assert.ok(heard.loud > 0.1, `loud enough to hear: ${heard.loud}`);
  assert.ok(Math.abs(heard.pitch - 880) < 20, `the note it should be: ${heard.pitch} Hz`);
  assert.equal(await page.evaluate(() => window.asked.buzz.length), 1, "one buzz");
  await page.click("#rt-hideall");
  assert.equal(await page.evaluate(() => window.asked.awake), 0, "the screen may sleep once it is covered");
  assert.deepEqual(page.errors, []);
});

test("a group's own role is woken when the group said so, by its own name", async () => {
  const page = await phone();
  await open(page); await page.click("#rt-roles"); await page.click("#rt-add");
  await page.fill("#rt-e-name", "Cupid"); await page.click('[data-wakes="first"]'); await page.click("#rt-e-save");
  await sheet(page); await page.click("#rt-step-next");
  assert.match(await page.locator(".rt-say").innerText(), /Cupid, open your eyes/);
});

test("marking a death far down the sheet does not throw the narrator back to the top", async () => {
  const page = await phone();
  await open(page, TOOL + "?players=12"); await sheet(page);
  await page.waitForTimeout(700);
  await page.locator('[data-dead="11"]').scrollIntoViewIfNeeded();
  const y = await page.evaluate(() => scrollY);
  await page.click('[data-dead="11"]'); await page.waitForTimeout(500);
  assert.ok(Math.abs((await page.evaluate(() => scrollY)) - y) < 60);
});

test("Werewolf deals its own roles, and each game keeps its own table", async () => {
  const page = await phone();
  await open(page); await page.fill('[data-name="0"]', "Ava");
  await page.click("#rt-roles"); await page.click('[data-bump="mayor:1"]'); await page.click('[data-bump="citizen:-1"]');
  await open(page, WOLF);
  const pills = () => page.locator(".rt-comp").innerText();
  assert.match(await pills(), /Werewolf/); assert.doesNotMatch(await pills(), /Mafia|Mayor/);
  assert.equal(await page.inputValue('[data-name="0"]'), "Ava");
  assert.match(await text(page), /6 village · 2 werewolves/);
  await page.click('button[data-game="mafia"]'); assert.match(await pills(), /Mayor/);
  await page.click('button[data-game="werewolf"]'); await page.click("#rt-deal-codes");
  const { players } = await stored(page);
  const i = players.findIndex((p) => p.card.id === "w_werewolf");
  const link = await page.evaluate(([ps, i]) => "/card/#" + RPSDeck.packCard(ps, ps[i], Date.now()), [players, i]);
  await page.goto(base + link); await page.click("#rt-show");
  assert.match(await page.locator("#card").innerText(), /WEREWOLVES/i);
  await page.goto(base + TOOL + "?players=7");
  await page.waitForSelector("#rt-continue");
  await page.click('[data-ask="stop"]'); await page.click("#rt-ask-yes");
  assert.match(await pills(), /Godfather/, "a Mafia setup page opens Mafia");
});

test("printed cards match the table, and fit nine to a page on A4 and Letter", async () => {
  const page = await phone({ width: 900 });
  await page.goto(base + "/printable-cards/");
  assert.equal(await page.locator(".pc").count(), 8);
  await page.click("#pc-plus"); await page.click("#pc-plus"); await page.click("#pc-plus"); await page.click("#pc-plus");
  assert.equal(await page.locator(".pc").count(), 12);
  assert.match(await page.locator(".pc-sheet").innerText(), /Dr\. Lecter/);
  const pages = async (format) => ((await page.pdf({ format })).toString("latin1").match(/\/Type \/Page\b/g) || []).length;
  for (const format of ["A4", "Letter"]) assert.equal(await pages(format), 2, `${format}: 12 cards`);
  for (let i = 0; i < 3; i++) await page.click("#pc-minus");
  for (const format of ["A4", "Letter"]) assert.equal(await pages(format), 1, `${format}: 9 cards`);
  await open(page); await page.click("#rt-roles"); await page.click("#rt-add");
  await page.fill("#rt-e-name", "Jester"); await page.click("#rt-e-save");
  await page.goto(base + "/printable-cards/");
  assert.match(await page.locator(".pc-sheet").innerText(), /Jester/);
});

test("no page is wider than a phone, and no table scrolls sideways on one", async () => {
  const page = await phone({ width: 360 });
  for (const url of ["/", "/setups/", "/setups/8-players/", "/setups/12-players/", "/how-to-play/", "/game-nights/", "/card/", "/narrator-script/", "/printable-cards/", WOLF, TOOL]) {
    await page.goto(base + url);
    const over = await page.evaluate(() => [
      document.documentElement.scrollWidth - innerWidth,
      ...[...document.querySelectorAll(".scroller")].map((s) => s.scrollWidth - s.clientWidth),
    ]);
    assert.ok(over.every((x) => x <= 0), `${url}: ${over}`);
  }
});

});
