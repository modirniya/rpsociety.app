// node --test site/test_site.js
// Every page of the site, as built: its links, its facts about the game's deals, what it loads, and
// whether it fits a phone, a tablet and a desktop. Needs Playwright with Chromium.
const { describe, test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { chromium } = require("playwright");
const D = require("./js/deck.js");
const { serve, ROOT } = require("./testing.js");

const SKIP = new Set(["node_modules", "site", "assets", ".git"]);
function find(dir) {
  return fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? (SKIP.has(e.name) || e.name.startsWith(".") ? [] : find(path.join(dir, e.name)))
      : e.name === "index.html" ? ["/" + (dir ? dir.split(path.sep).join("/") + "/" : "")] : []);
}
const PAGES = find("");
const html = (url) => fs.readFileSync(path.join(ROOT, url, "index.html"), "utf8");
/** Pages that only send the reader somewhere else. */
const moved = (url) => /http-equiv="refresh"/i.test(html(url));
const REAL = PAGES.filter((u) => !moved(u));
/** The legal pages are copies of the ones on legal.neuera.app, and say so. */
const canonical = (url) => /<link rel="canonical" href="([^"]+)"/.exec(html(url))?.[1];
const OURS = REAL.filter((u) => !(canonical(u) || "").startsWith("https://legal.neuera.app/"));

test("every link inside the site leads to a page, a file or a place that exists", () => {
  const bad = [];
  for (const url of PAGES) {
    for (const [, raw] of html(url).matchAll(/(?:href|src)="([^"]+)"/g)) {
      const to = new URL(raw.replace(/&amp;/g, "&"), "https://rpsociety.app" + url);
      if (to.origin !== "https://rpsociety.app") continue;
      const p = decodeURIComponent(to.pathname), file = path.join(ROOT, p.endsWith("/") ? p + "index.html" : p);
      if (!fs.existsSync(file) || !fs.statSync(file).isFile()) { bad.push(`${url} -> ${raw}`); continue; }
      if (to.hash && file.endsWith(".html") && !fs.readFileSync(file, "utf8").includes(`id="${to.hash.slice(1)}"`)) bad.push(`${url} -> ${raw}: no such place`);
    }
  }
  assert.deepEqual(bad, []);
});

test("the sitemap lists every page meant for readers, and nothing else", () => {
  const listed = [...fs.readFileSync(path.join(ROOT, "sitemap.xml"), "utf8").matchAll(/<loc>https:\/\/rpsociety\.app([^<]*)<\/loc>/g)].map((m) => m[1]).sort();
  const meant = OURS.filter((u) => !/<meta name="robots" content="noindex/.test(html(u))).sort();
  assert.deepEqual(listed, meant);
});

test("each page has its own title and description, one heading, and its own address", () => {
  const titles = new Map();
  for (const url of OURS) {
    const h = html(url), title = /<title>([^<]+)<\/title>/.exec(h)?.[1], desc = /<meta name="description" content="([^"]+)"/.exec(h)?.[1];
    assert.ok(title && desc, `${url}: a title and a description`);
    assert.ok(!titles.has(title), `${url} and ${titles.get(title)} share a title`);
    titles.set(title, url);
    assert.equal([...h.matchAll(/<h1[\s>]/g)].length, 1, `${url}: one h1`);
    if (canonical(url)) assert.equal(canonical(url), "https://rpsociety.app" + url);
    for (const [, json] of h.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)) assert.doesNotThrow(() => JSON.parse(json), url);
  }
});

test("each setup page lists exactly the roles the game deals at that size", () => {
  const list = D.catalog(null);
  for (let n = 5; n <= 12; n++) {
    const h = html(`/setups/${n}-players/`), deal = D.STANDARD[n];
    const table = /<tbody>([\s\S]*?)<\/tbody>/.exec(h)[1].replace(/\s+/g, " ").replace(/<tr>/g, "\n").replace(/<[^>]+>/g, "|");
    const got = {};
    for (const row of table.trim().split("\n")) {
      for (const bit of row.split("|").map((s) => s.trim()).filter(Boolean)[1].split(/,\s*(?:and\s+)?|\s+and\s+/)) {
        const [, count, name] = /^(\d+)?\s*(.+)$/.exec(bit), role = list.find((r) => r.name === name || r.name + "s" === name);
        assert.ok(role, `${n} players: "${bit}" is not a role`);
        got[role.id] = (got[role.id] || 0) + Number(count || 1);
      }
    }
    assert.deepEqual(got, { ...deal }, `${n} players`);
  }
});

describe("in a browser", { concurrency: 4 }, () => {
  let site, browser;
  before(async () => { site = await serve(); browser = await chromium.launch(); });
  after(async () => { await browser.close(); site.close(); });

  for (const [width, height] of [[320, 640], [390, 844], [768, 1024], [1440, 900]]) {
    test(`every page at ${width} wide: fits, draws without a fault, and calls nobody else`, async () => {
      const ctx = await browser.newContext({ viewport: { width, height }, serviceWorkers: "block" });
      const page = await ctx.newPage(), faults = [];
      let url = "";
      page.on("pageerror", (e) => faults.push(`${url}: ${e}`));
      page.on("console", (m) => { if (m.type() === "error") faults.push(`${url}: ${m.text()}`); });
      page.on("request", (r) => { if (!r.url().startsWith(site.base) && !r.url().startsWith("data:")) faults.push(`${url} calls ${r.url()}`); });
      for (url of REAL) {
        await page.goto(site.base + url);
        const wide = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
        if (wide > 0) faults.push(`${url}: ${wide}px too wide`);
        const blank = await page.$$eval("img", (is) => is.filter((i) => i.complete && !i.naturalWidth && i.loading !== "lazy").map((i) => i.src));
        if (blank.length) faults.push(`${url}: ${blank} does not load`);
      }
      assert.deepEqual(faults, []);
    });
  }

  test("every page can be read at twice the text size, and works with scripts off", async () => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, javaScriptEnabled: false });
    const page = await ctx.newPage();
    for (const url of REAL) {
      await page.goto(site.base + url);
      assert.ok((await page.locator("main").innerText()).trim().length > 60, `${url} says something without scripts`);
    }
    const big = await (await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: "block" })).newPage();
    for (const url of REAL) {
      await big.goto(site.base + url);
      const wide = await big.evaluate(() => { document.documentElement.style.fontSize = "200%"; return document.documentElement.scrollWidth - innerWidth; });
      assert.ok(wide <= 0, `${url}: ${wide}px too wide at twice the text size`);
    }
  });
});
