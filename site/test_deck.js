// node --test site/test_deck.js
// The deck behind the role generator: roles (the game's own, edited, or the group's), a table's
// make-up, and a deal that is fair and tells each player only who their team is.
const test = require("node:test");
const assert = require("node:assert/strict");
const D = require("./js/deck.js");

function seq(values) { let i = 0; return () => values[i++ % values.length]; }

test("the game's own deal is the standard at every size it runs", () => {
  for (let n = 5; n <= 12; n++) {
    assert.equal(D.total(D.standard(n)), n, `size ${n}`);
    assert.ok(D.isStandard(D.suggested(n), n), `size ${n} suggests the standard`);
  }
  assert.equal(D.standard(12).dr_lecter, 1, "Lecter only at twelve");
  assert.equal(D.standard(4), null, "no standard below five");
});

test("every size from 3 to 30 has a suggested deal that fills the table", () => {
  for (let n = D.MIN; n <= D.MAX; n++) {
    const c = D.suggested(n);
    assert.equal(D.total(c), n, `size ${n}`);
    assert.ok(Object.values(c).every((v) => v >= 0), `size ${n} has no negative counts`);
    assert.ok(D.sides(c, D.catalog()).mafia >= 1, `size ${n} has mafia`);
  }
  assert.equal(D.MIN, 3);
  assert.equal(D.MAX, 30);
});

test("the only thing that blocks a deal is a count that does not match", () => {
  assert.deepEqual(D.problems({ citizen: 5 }, 5), [], "an all-town table is the group's business");
  assert.match(D.problems({ citizen: 4 }, 5)[0], /1 more role needed for 5/);
  assert.match(D.problems({ citizen: 7 }, 5)[0], /2 roles too many for 5/);
});

test("built-in roles can be edited, in any language, and reset", () => {
  const edited = D.catalog({ overrides: { citizen: { name: "شهروند", side: "town", blurb: "بدون قدرت" } } });
  const c = D.byId(edited, "citizen");
  assert.equal(c.name, "شهروند");
  assert.equal(c.blurb, "بدون قدرت");
  assert.ok(c.builtin && c.edited);
  assert.equal(D.byId(D.catalog(), "citizen").name, "Citizen", "no override, the original");
});

test("a group's own role is on a side, with a default colour, symbol and teammate setting", () => {
  const list = D.catalog({ roles: [{ id: "cjester", name: "jester", side: "independent" }] });
  const j = D.byId(list, "cjester");
  assert.equal(j.side, "independent");
  assert.equal(j.color, D.SIDE_COLOR.independent);
  assert.equal(j.icon, "J", "first letter when no symbol is given");
  assert.equal(j.knowsTeam, false, "only mafia are shown their team by default");
  assert.equal(D.byId(D.catalog({ roles: [{ id: "cx", name: "Spy", side: "mafia" }] }), "cx").knowsTeam, true);
});

test("malformed stored roles are cleaned rather than trusted", () => {
  const list = D.catalog({ roles: [
    { id: "cok", name: "x".repeat(200), side: "wizards", color: "red; background:url(x)", blurb: "b".repeat(999) },
    { id: "../../evil", name: "Bad id" },
    null,
  ] });
  const r = D.byId(list, "cok");
  assert.equal(r.name.length, D.NAME_MAX);
  assert.equal(r.side, "town", "unknown side falls back to town");
  assert.equal(r.color, D.SIDE_COLOR.town, "a colour that is not a plain hex is replaced");
  assert.equal(r.blurb.length, D.BLURB_MAX);
  assert.equal(D.byId(list, "../../evil"), null, "an id that is not ours is dropped");
});

test("a deleted role's count is dropped from the table", () => {
  const list = D.catalog();
  assert.deepEqual(D.prune({ citizen: 3, cgone: 2 }, list), { citizen: 3 });
});

test("sides are counted per seat, including independents", () => {
  const list = D.catalog({ roles: [{ id: "cj", name: "Jester", side: "independent" }] });
  assert.deepEqual(D.sides({ mafia: 2, citizen: 3, cj: 1 }, list), { town: 3, mafia: 2, independent: 1 });
});

test("a deal keeps seat order and names, and shuffles only the cards", () => {
  const names = ["Ava", "Ben", "Chen", "Dee", "Eli"];
  const list = D.catalog();
  const ps = D.deal(names, D.standard(5), list, seq([0.9, 0.1, 0.5, 0.3, 0.7]));
  assert.deepEqual(ps.map((p) => p.name), names);
  assert.deepEqual(ps.map((p) => p.card.id).sort(), ["citizen", "citizen", "citizen", "doctor", "godfather"]);
  assert.throws(() => D.deal(names, { citizen: 4 }, list), /do not match/);
});

test("each card is a copy, so editing a role later cannot change a card already dealt", () => {
  const custom = { roles: [{ id: "cj", name: "Jester", side: "independent" }] };
  const ps = D.deal(["A", "B", "C"], { cj: 1, citizen: 2 }, D.catalog(custom), seq([0]));
  custom.roles[0].name = "Changed";
  assert.ok(ps.some((p) => p.card.name === "Jester"));
});

test("teammates: the mafia see each other, lovers see each other, a loner sees nobody", () => {
  const custom = { roles: [
    { id: "clover", name: "Lover", side: "independent", knowsTeam: true },
    { id: "ckiller", name: "Serial killer", side: "independent", knowsTeam: false },
  ] };
  const ps = D.deal(["Ava", "Ben", "Chen", "Dee", "Eli", "Fay", "Gus"],
    { godfather: 1, mafia: 1, clover: 2, ckiller: 1, citizen: 2 }, D.catalog(custom), seq([0.5]));
  const find = (id) => ps.filter((p) => p.card.id === id);
  const names = (list) => list.map((p) => p.name).sort();

  const gf = find("godfather")[0];
  assert.deepEqual(names(D.teammates(ps, gf)), names(find("mafia")));

  const [l1, l2] = find("clover");
  assert.deepEqual(names(D.teammates(ps, l1)), [l2.name], "lovers see only each other, not the killer");

  const killer = find("ckiller")[0];
  assert.deepEqual(D.teammates(ps, killer), [], "a role that does not know its team sees nobody");
  assert.deepEqual(D.teammates(ps, find("citizen")[0]), [], "town are not shown each other");
});

test("new ids never collide with a role already in use", () => {
  const list = D.catalog({ roles: [{ id: "c1", name: "A" }] });
  const id = D.newId(list, seq([1 / 2176782336, 0.5]));
  assert.notEqual(id, "c1");
  assert.match(id, /^c[0-9a-z]+$/);
});

test("resizing a custom table adds or removes Citizens and nothing else", () => {
  const comp = { mafia: 2, cj: 1, citizen: 2 };
  assert.deepEqual(D.fitWithCitizens(comp, 30), { mafia: 2, cj: 1, citizen: 27 });
  assert.deepEqual(D.fitWithCitizens(comp, 3), { mafia: 2, cj: 1 }, "Citizens go first");
  assert.equal(D.total(D.fitWithCitizens(comp, 2)), 3, "never removes a role the group chose");
  assert.deepEqual(comp, { mafia: 2, cj: 1, citizen: 2 }, "the original is not changed");
});

test("a card survives its link, in any language, and the usual one is short", () => {
  const custom = { roles: [{ id: "cl", name: "عاشق", side: "independent", knowsTeam: true, icon: "💘", blurb: "با هم برنده می‌شوید" }],
    overrides: { doctor: { name: "Medic", side: "town", blurb: "Ours" } } };
  const at = Date.UTC(2026, 11, 27, 20, 15);
  const ps = D.deal(["Ava", "بهار", "Chen", "Dee", "Eli"], { cl: 2, doctor: 1, detective: 1, citizen: 1 }, D.catalog(custom), seq([0.4]));
  for (const p of ps) {
    const link = D.packCard(ps, p, at);
    assert.match(link, /^[A-Za-z0-9_-]+$/);
    const got = D.unpackCard(link);
    assert.equal(got.name, p.name);
    assert.equal(got.at, at);
    for (const k of ["name", "side", "color", "icon", "blurb"]) assert.equal(got.card[k], p.card[k], `${p.card.name} ${k}`);
    assert.deepEqual(got.mates, D.teammates(ps, p).map((q) => q.name));
  }
});

test("no code gives a role away by its size: every link in a deal is as long as the longest", () => {
  const ps = D.deal(["Ava", "Benjamin", "Chen", "بهار", "Eli", "Fay", "Gus", "Hal"], D.standard(8), D.catalog());
  const sizes = ps.map((p) => D.packCard(ps, p, 0).length);
  assert.equal(new Set(sizes).size, 1, String(sizes));
  assert.ok(sizes[0] < 150, "and an ordinary table's is short");
});

test("a link that is not one of ours opens nothing, and a hostile one is cleaned", () => {
  const pack = (v) => Buffer.from(JSON.stringify(v)).toString("base64url");
  for (const bad of ["", "%%%", "abc", pack({}), pack([2, 1, "A", "citizen", []]), pack([1, 1, "A", "constructor", []]),
    pack([1, "x", "A", "citizen", []]), pack([1, 1, "A", null, []])]) assert.equal(D.unpackCard(bad), null, bad);
  const got = D.unpackCard(pack([1, 1, "n".repeat(99), ["r".repeat(99), 7, "red;x:url(y)", "abcdefgh", "b".repeat(999)], Array(99).fill("m".repeat(99))]));
  assert.equal(got.name.length, 24);
  assert.equal(got.card.name.length, D.NAME_MAX);
  assert.equal(got.card.side, "town");
  assert.equal(got.card.color, D.SIDE_COLOR.town);
  assert.equal(got.card.blurb.length, D.BLURB_MAX);
  assert.equal(got.mates.length, D.MAX);
  assert.equal(got.mates[0].length, 24);
});

test("the night wakes first-night roles, the mafia together, then the rest, and never skips the dead", () => {
  const custom = { roles: [
    { id: "ccupid", name: "Cupid", side: "town", wakes: "first" },
    { id: "cwitch", name: "Witch", side: "independent", wakes: "night" },
    { id: "cjester", name: "Jester", side: "independent" },
  ], overrides: { detective: { name: "کارآگاه", side: "town" } } };
  const ps = D.deal(["A", "B", "C", "D", "E", "F", "G", "H", "I"],
    { godfather: 1, mafia: 1, dr_lecter: 1, doctor: 1, detective: 1, ccupid: 1, cwitch: 1, cjester: 1, citizen: 1 }, D.catalog(custom));
  const keys = (n, dead = []) => D.nightSteps(ps, n, dead).map((s) => s.key);
  assert.deepEqual(keys(1), ["close", "ccupid", "team", "dr_lecter", "doctor", "detective", "cwitch", "open"]);
  assert.deepEqual(keys(2), ["close", "team", "dr_lecter", "doctor", "detective", "cwitch", "open"]);
  const doc = ps.find((p) => p.card.id === "doctor").id;
  const step = D.nightSteps(ps, 2, [doc]).find((s) => s.key === "doctor");
  assert.ok(step.dead);
  assert.deepEqual(step.players, [doc]);
  const det = D.nightSteps(ps, 2, []).find((s) => s.key === "detective");
  assert.equal(det.line, "کارآگاه, open your eyes. Make your choice. کارآگاه, close your eyes.", "a renamed role keeps its new name");
  assert.equal(D.nightSteps(ps, 2, []).find((s) => s.key === "team").players.length, 3);
});

test("a role edited before this setting existed keeps the game's own answer", () => {
  assert.equal(D.byId(D.catalog({ overrides: { doctor: { name: "Medic", side: "town" } } }), "doctor").wakes, "night");
  assert.equal(D.byId(D.catalog(), "citizen").wakes, "never");
});

test("Werewolf has its own roles, side names and suggested table at every size", () => {
  for (let n = D.MIN; n <= D.MAX; n++) {
    const c = D.suggested(n, "werewolf");
    assert.equal(D.total(c), n, `size ${n}`);
    assert.ok(Object.values(c).every((v) => v >= 0));
    const sd = D.sides(c, D.catalog(null, "werewolf"));
    assert.ok(sd.mafia >= 1 && sd.mafia < sd.town, `size ${n}: ${JSON.stringify(sd)}`);
  }
  const list = D.catalog({ roles: [{ id: "cx", name: "Alpha", side: "mafia" }] }, "werewolf");
  assert.equal(D.byId(list, "w_werewolf").sideName, "Werewolves");
  assert.equal(D.byId(list, "cx").sideName, "Werewolves");
  assert.equal(D.byId(list, "godfather"), null, "the two games do not mix");
  assert.equal(D.byId(D.catalog(), "w_seer"), null);
  assert.deepEqual(D.fitWithCitizens({ w_werewolf: 2, w_villager: 1 }, 6, "werewolf"), { w_werewolf: 2, w_villager: 4 });

  const ps = D.deal(["A", "B", "C", "D", "E", "F"], { w_werewolf: 2, cx: 1, w_mason: 2, w_cupid: 1 }, list);
  for (const p of ps) assert.equal(D.unpackCard(D.packCard(ps, p, 0)).card.sideName, p.card.sideName, p.card.name);
  assert.deepEqual(D.nightSteps(ps, 1, []).map((s) => s.key), ["close", "w_cupid", "w_mason", "team", "open"]);
  assert.match(D.nightSteps(ps, 2, [])[1].line, /^Werewolves, open your eyes/);
  const mason = ps.find((p) => p.card.id === "w_mason");
  assert.deepEqual(D.teammates(ps, mason).map((q) => q.card.id), ["w_mason"]);
});

// ── random tables ──────────────────────────────────────────────────────────────────────────

/** A seeded generator. A failure names its seed; play it again with SEED=<n>. */
function seeded(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const FIRST = Number(process.env.SEED || Date.now() % 1e6), DEALS = Number(process.env.DEALS || 400);
const WORDS = ["Jester", "رئیس", "狼人", "דוד", "👩‍👩‍👧‍👦", "<b>x</b>", "\"'&", "a\u202Eb", "W".repeat(40), " ", "é́́", "\ud83d"];

/** Any table a group could make: any size, any of the game's roles, and a few of their own. */
function anyTable(rnd) {
  const pick = (a) => a[Math.floor(rnd() * a.length)], n = 3 + Math.floor(rnd() * 28);
  const roles = Array.from({ length: Math.floor(rnd() * 5) }, (_, i) => ({ id: "c" + i, name: pick(WORDS) + pick(WORDS), side: pick([...D.SIDES, "nobody"]),
    color: pick([...D.COLORS, "red", null]), icon: pick([...WORDS, ""]), wakes: pick([...D.WAKES, undefined]), blurb: pick(WORDS).repeat(1 + Math.floor(rnd() * 30)), knowsTeam: pick([true, false, undefined]) }));
  const list = D.catalog({ roles }, pick(D.GAME_IDS)), comp = {};
  for (let i = 0; i < n; i++) { const id = pick(list).id; comp[id] = (comp[id] || 0) + 1; }
  const names = Array.from({ length: n }, (_, i) => (pick(WORDS) + i).slice(0, 24));
  return { n, list, comp, names };
}
function eachTable(fn) {
  for (let i = 0; i < DEALS; i++) {
    const seed = FIRST + i, rnd = seeded(seed);
    try { fn(anyTable(rnd), rnd); } catch (e) { e.message = `seed ${seed}: ${e.message}`; throw e; }
  }
}

test("any table deals every card once, to every seat, and shows a team only to itself", () => {
  eachTable(({ n, list, comp, names }, rnd) => {
    const ps = D.deal(names, comp, list, rnd);
    assert.deepEqual(ps.map((p) => p.name), names);
    const got = {};
    ps.forEach((p) => { got[p.card.id] = (got[p.card.id] || 0) + 1; });
    assert.deepEqual(got, comp);
    assert.deepEqual(D.goodPlayers(JSON.parse(JSON.stringify(ps))), JSON.parse(JSON.stringify(ps)), "a saved deal comes back as it was");
    for (const p of ps) for (const q of D.teammates(ps, p)) {
      assert.ok(q !== p && p.card.knowsTeam && q.card.knowsTeam && q.card.side === p.card.side);
      assert.ok(D.teammates(ps, q).includes(p), "and always both ways");
    }
    const bigger = D.fitWithCitizens(comp, Math.min(30, n + 3));
    assert.equal(D.total(bigger), Math.min(30, n + 3));
  });
});

test("any player's link opens their own card and no more, and every link in a deal looks alike", () => {
  eachTable(({ list, comp, names }, rnd) => {
    const ps = D.deal(names, comp, list, rnd), at = Math.floor(rnd() * 1e8) * 60000;
    const links = ps.map((p) => D.packCard(ps, p, at));
    assert.equal(new Set(links.map((l) => l.length)).size, 1, "one length");
    ps.forEach((p, i) => {
      const got = D.unpackCard(links[i]);
      assert.equal(got.name, p.name);
      assert.equal(got.at, at);
      for (const k of ["name", "side", "color", "icon", "blurb"]) assert.equal(got.card[k], p.card[k], k);
      const team = D.teammates(ps, p).map((q) => q.name);
      assert.deepEqual(got.mates, team);
      const others = names.filter((n) => n !== p.name && !team.includes(n));
      assert.ok(others.every((n) => !JSON.parse(Buffer.from(links[i], "base64url")).flat().includes(n)), "nobody else is in it");
    });
  });
});

test("a damaged link opens nothing or something clean, and never fails", () => {
  eachTable(({ list, comp, names }, rnd) => {
    const ps = D.deal(names, comp, list, rnd);
    let link = D.packCard(ps, ps[0], 0);
    for (let k = 0; k < 5; k++) {
      const i = Math.floor(rnd() * link.length);
      const bad = rnd() < 0.5 ? link.slice(0, i) : link.slice(0, i) + "Az09-_%"[Math.floor(rnd() * 7)] + link.slice(i + 1);
      const got = D.unpackCard(bad);
      if (got) assert.ok(D.SIDES.includes(got.card.side) && /^#[0-9a-f]{6}$/i.test(got.card.color) && got.name.length <= 24);
    }
  });
});

test("any night, at any table, wakes everyone who should wake once and names nobody else", () => {
  eachTable(({ list, comp, names }, rnd) => {
    const ps = D.deal(names, comp, list, rnd), dead = ps.filter(() => rnd() < 0.3).map((p) => p.id);
    for (const n of [1, 2]) {
      const steps = D.nightSteps(ps, n, dead);
      assert.equal(steps[0].key, "close"); assert.equal(steps.at(-1).key, "open");
      const woken = (keys) => steps.filter((s) => keys(s.key)).flatMap((s) => s.players).sort((a, b) => a - b);
      const should = (f) => ps.filter(f).map((p) => p.id);
      assert.deepEqual(woken((k) => k === "team"), should((p) => p.card.side === "mafia" && p.card.knowsTeam));
      assert.deepEqual(woken((k) => k !== "team"), should((p) => p.card.wakes === "night" || (n === 1 && p.card.wakes === "first")));
      for (const s of steps.slice(1, -1)) assert.equal(s.dead, s.players.every((id) => dead.includes(id)));
    }
  });
});

test("the shuffle is fair: over many deals every seat is as likely to get the Godfather", () => {
  const rnd = seeded(FIRST), seats = Array(8).fill(0), rounds = 40000;
  for (let i = 0; i < rounds; i++) seats[D.deal([..."ABCDEFGH"], D.STANDARD[8], D.catalog(null), rnd).findIndex((p) => p.card.id === "godfather")] += 1;
  const chi = seats.reduce((a, c) => a + (c - rounds / 8) ** 2 / (rounds / 8), 0);
  assert.ok(chi < 40, `seed ${FIRST}: ${seats} (chi-squared ${chi.toFixed(1)})`);
});
