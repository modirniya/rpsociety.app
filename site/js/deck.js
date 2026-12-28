/* RPS Mafia — the deck: roles, a table's make-up, and a fair shuffle.
 *
 * The role generator replaces a deck of paper cards and nothing more. A person runs the game, so
 * nothing here knows what a role does — only what its card says, which side it is on, whether it is
 * shown its teammates, and whether the narrator wakes it at night. That is also why a table may hold roles the game has never heard of,
 * written in any language: the deck only has to deal them.
 *
 * No DOM in this file, so it can be tested in node. Nothing talks to a server; a deal is made from
 * crypto randomness in the browser and never leaves it.
 */
(function (root, factory) {
  var api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  root.RPSDeck = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  var SIDES = ["town", "mafia", "independent"];
  var SIDE_NAMES = { town: "Town", mafia: "Mafia", independent: "Independent" };

  // The colours a role can take. The first of each side is its default.
  var COLORS = [
    "#1E88E5", "#43A047", "#00897B", "#78909C", "#5E35B1", "#FFB300",
    "#C62828", "#E53935", "#EF5350", "#F57C00", "#8E24AA", "#6D4C41",
  ];
  var SIDE_COLOR = { town: "#1E88E5", mafia: "#C62828", independent: "#F57C00" };

  // RPS Mafia's own roles. They are a starting point, not a rulebook: each one can be renamed,
  // re-described or moved, and reset back to this.
  var BUILTIN = {
    godfather: { name: "Godfather", side: "mafia", color: "#C62828", icon: "👑",
      blurb: "Lead the mafia. You choose who dies at night. The Detective reads you as town, and the Sniper's bullet does nothing to you." },
    mafia: { name: "Mafia", side: "mafia", color: "#E53935", icon: "🗡",
      blurb: "Kill one player each night — when the trigger is yours. Blend in during the day. No immunities." },
    dr_lecter: { name: "Dr. Lecter", side: "mafia", color: "#D32F2F", icon: "🩹",
      blurb: "Mafia medic. Each night shield one of your team from the Sniper. You may shield yourself only once in the whole game." },
    negotiator: { name: "Negotiator", side: "mafia", color: "#EF5350", icon: "🤝",
      blurb: "Once, after a mafioso has died, convert one Citizen to your side. They become plain Mafia." },
    doctor: { name: "Doctor", side: "town", color: "#43A047", icon: "🩺",
      blurb: "Each night protect one player from the mafia's kill — two while ten or more are alive. You may not protect yourself two nights running." },
    detective: { name: "Detective", side: "town", color: "#1E88E5", icon: "🔍",
      blurb: "Each night learn one player's side. The answer is never a lie, but the Godfather reads as town." },
    sniper: { name: "Sniper", side: "town", color: "#8E24AA", icon: "🎯",
      blurb: "Shoot one player at night. A mafioso dies. A townsperson lives — and you die instead. The Godfather is bulletproof." },
    die_hard: { name: "Die-hard", side: "town", color: "#00897B", icon: "🛡",
      blurb: "You survive your first elimination — a night kill or a lynch — once. After that you are an ordinary player." },
    mayor: { name: "Mayor", side: "town", color: "#FFB300", icon: "🏛",
      blurb: "Once in the game, cancel a lynch or break a voting tie. Even if you are muted." },
    psychiatrist: { name: "Psychiatrist", side: "town", color: "#5E35B1", icon: "🧠",
      blurb: "Each night mute one player for the following day. They may still vote. Never the same player twice running." },
    citizen: { name: "Citizen", side: "town", color: "#78909C", icon: "👤",
      blurb: "No powers, no private information. Only what people said and how they said it — which is the game." },
  };
  var BUILTIN_ORDER = [
    "godfather", "mafia", "dr_lecter", "negotiator",
    "doctor", "detective", "sniper", "die_hard", "mayor", "psychiatrist", "citizen",
  ];

  // Werewolf is the same game in other clothes: the werewolves sit where the mafia do, and the
  // village where the town does. Classic roles, as most groups play them.
  var WEREWOLF = {
    w_werewolf: { name: "Werewolf", side: "mafia", color: "#C62828", icon: "🐺",
      blurb: "Each night, choose one villager together with the other werewolves. By day, pass for a villager." },
    w_seer: { name: "Seer", side: "town", color: "#5E35B1", icon: "🔮", wakes: "night",
      blurb: "Each night, point at one player and learn whether they are a werewolf." },
    w_doctor: { name: "Doctor", side: "town", color: "#43A047", icon: "🩺", wakes: "night",
      blurb: "Each night, protect one player from the werewolves." },
    w_witch: { name: "Witch", side: "town", color: "#00897B", icon: "🧪", wakes: "night",
      blurb: "You have two potions, each used once in the game: one saves tonight's victim, one kills any player." },
    w_hunter: { name: "Hunter", side: "town", color: "#6D4C41", icon: "🏹",
      blurb: "When you die, by night or by vote, take one other player with you." },
    w_cupid: { name: "Cupid", side: "town", color: "#EF5350", icon: "💘", wakes: "first",
      blurb: "On the first night, choose two lovers. If one of them dies, the other dies too." },
    w_mason: { name: "Mason", side: "town", color: "#1E88E5", icon: "🤝", wakes: "first", knowsTeam: true,
      blurb: "You know the other Masons, and you know they are not werewolves. Deal at least two." },
    w_tanner: { name: "Tanner", side: "independent", color: "#F57C00", icon: "🎭",
      blurb: "You win only if the village votes you out." },
    w_villager: { name: "Villager", side: "town", color: "#78909C", icon: "🏡",
      blurb: "No powers. Listen, argue, and vote out the werewolves." },
  };
  Object.keys(WEREWOLF).forEach(function (id) { BUILTIN[id] = WEREWOLF[id]; });

  // `filler` is the role that takes up the slack when a table grows or shrinks.
  var GAMES = {
    mafia: { name: "Mafia", sides: SIDE_NAMES, order: BUILTIN_ORDER, filler: "citizen" },
    werewolf: { name: "Werewolf", sides: { town: "Village", mafia: "Werewolves", independent: "Independent" },
      order: Object.keys(WEREWOLF), filler: "w_villager" },
  };
  var GAME_IDS = ["mafia", "werewolf"];
  function game(id) { return GAMES[id] || GAMES.mafia; }

  // The game's own distribution at every size it runs. Outside five to twelve there is no
  // standard, only a suggestion (see suggested()).
  var STANDARD = {
    5: { godfather: 1, doctor: 1, citizen: 3 },
    6: { godfather: 1, mafia: 1, doctor: 1, detective: 1, die_hard: 1, citizen: 1 },
    7: { godfather: 1, mafia: 1, doctor: 1, detective: 1, sniper: 1, citizen: 2 },
    8: { godfather: 1, mafia: 2, doctor: 1, detective: 1, sniper: 1, citizen: 2 },
    9: { godfather: 1, mafia: 2, doctor: 1, detective: 1, sniper: 1, die_hard: 1, citizen: 2 },
    10: { godfather: 1, mafia: 2, doctor: 1, detective: 1, sniper: 1, die_hard: 1, citizen: 3 },
    11: { godfather: 1, mafia: 2, doctor: 1, detective: 1, sniper: 1, die_hard: 1, citizen: 4 },
    12: { godfather: 1, mafia: 2, dr_lecter: 1, doctor: 1, detective: 1, sniper: 1, die_hard: 1, citizen: 4 },
  };

  // When the narrator wakes a role. The mafia wake together as a team on top of this.
  var WAKES = ["never", "night", "first"];
  var WAKE_NAMES = { never: "No", night: "Every night", first: "First night" };
  ["dr_lecter", "negotiator", "doctor", "detective", "sniper", "psychiatrist"].forEach(function (id) { BUILTIN[id].wakes = "night"; });

  // What the narrator reads out. {name} is a role or a side.
  // Strict JSON between the braces: site/build.py reads it for the narrator script page.
  var LINES = {
    "close": "Everyone, close your eyes.",
    "open": "Everyone, open your eyes.",
    "meet": "{name}, open your eyes and find each other. {name}, close your eyes.",
    "team": "{name}, open your eyes. Choose who dies tonight. {name}, close your eyes.",
    "role": "{name}, open your eyes. Make your choice. {name}, close your eyes.",
    "dr_lecter": "Dr. Lecter, open your eyes. Choose who to shield from the Sniper tonight. Close your eyes.",
    "negotiator": "Negotiator, open your eyes. Choose the Citizen who joins you. Close your eyes.",
    "doctor": "Doctor, open your eyes. Choose who to protect tonight. Close your eyes.",
    "detective": "Detective, open your eyes. Point at the player you want to investigate. Close your eyes.",
    "sniper": "Sniper, open your eyes. Choose whether to shoot, and whom. Close your eyes.",
    "psychiatrist": "Psychiatrist, open your eyes. Choose who is silenced tomorrow. Close your eyes.",
    "w_seer": "Seer, open your eyes. Point at the player you want to know about. Close your eyes.",
    "w_doctor": "Doctor, open your eyes. Choose who to protect tonight. Close your eyes.",
    "w_witch": "Witch, open your eyes. This is tonight's victim. Will you save them? Will you use your poison? Close your eyes.",
    "w_cupid": "Cupid, open your eyes. Point at the two players who fall in love. Close your eyes.",
    "w_mason": "Masons, open your eyes and find each other. Masons, close your eyes."
  };

  var MIN = 3, MAX = 30;
  var NAME_MAX = 32, BLURB_MAX = 240, ICON_MAX = 4;

  // ── roles ────────────────────────────────────────────────────────────────────────────────

  function clamp(n, lo, hi) { return Math.max(lo, Math.min(hi, n)); }
  function str(v, max) { return String(v == null ? "" : v).slice(0, max); }

  /** A role as it can be stored, cleaned of anything malformed. `id` is kept as given. */
  function normalize(id, r) {
    r = r || {};
    var side = SIDES.indexOf(r.side) !== -1 ? r.side : "town";
    var name = str(r.name, NAME_MAX).trim();
    return {
      id: id,
      name: name || "Unnamed role",
      side: side,
      color: /^#[0-9a-fA-F]{6}$/.test(r.color || "") ? r.color : SIDE_COLOR[side],
      icon: str(r.icon, ICON_MAX).trim() || Array.from(name || "?")[0].toUpperCase(),
      blurb: str(r.blurb, BLURB_MAX).trim(),
      // Mafia are shown each other by default, as in the game; everyone else is not.
      knowsTeam: typeof r.knowsTeam === "boolean" ? r.knowsTeam : side === "mafia",
      wakes: WAKES.indexOf(r.wakes) !== -1 ? r.wakes : (BUILTIN[id] && BUILTIN[id].wakes) || "never",
    };
  }

  /**
   * Every role on offer: the built-ins (with any edits the group made to them) and the group's own.
   * `custom` is {overrides: {builtinId: fields}, roles: [{id, ...fields}]}. Returns an ordered
   * list; each entry says whether it is built in and whether it has been changed from the original.
   * `g` is the game, "mafia" unless said otherwise.
   */
  function catalog(custom, g) {
    custom = custom || {};
    var over = custom.overrides || {};
    var out = game(g).order.map(function (id) {
      var edited = !!over[id] && typeof over[id].name === "string";
      var r = normalize(id, edited ? over[id] : BUILTIN[id]);
      r.builtin = true;
      r.edited = edited;
      r.sideName = game(g).sides[r.side];
      return r;
    });
    (Array.isArray(custom.roles) ? custom.roles : []).forEach(function (c) {
      if (!c || typeof c.id !== "string" || !/^c[0-9a-z]{1,16}$/.test(c.id)) return;
      var r = normalize(c.id, c);
      r.builtin = false;
      r.edited = false;
      r.sideName = game(g).sides[r.side];
      out.push(r);
    });
    return out;
  }

  function byId(list, id) {
    for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i];
    return null;
  }

  /** A fresh id for a group-made role, unlike any id already in use. */
  function newId(list, rng) {
    rng = rng || cryptoRandom;
    for (;;) {
      var id = "c" + Math.floor(rng() * 2176782336).toString(36);
      if (!byId(list || [], id)) return id;
    }
  }

  // ── a table's make-up ────────────────────────────────────────────────────────────────────

  function standard(n) {
    var s = STANDARD[n];
    if (!s) return null;
    var out = {};
    Object.keys(s).forEach(function (k) { out[k] = s[k]; });
    return out;
  }

  /** The game's own deal where it has one; otherwise about a quarter mafia, a Doctor and a
   *  Detective once there is room for them, and Citizens for the rest. */
  function suggested(n, g) {
    n = clamp(n | 0, MIN, MAX);
    if (g === "werewolf") return suggestedWerewolf(n);
    var s = standard(n);
    if (s) return s;
    if (n < 5) return { mafia: 1, citizen: n - 1 };
    var killers = Math.max(2, Math.round(n / 4));
    return { godfather: 1, mafia: killers - 1, doctor: 1, detective: 1, citizen: n - killers - 2 };
  }

  /** There is no standard Werewolf table. This is the usual shape: roughly one werewolf to four or
   *  five players, a Seer, and more village powers as there is room for them. */
  function suggestedWerewolf(n) {
    var out = { w_werewolf: n < 7 ? 1 : n < 12 ? 2 : n < 16 ? 3 : Math.round(n / 4.5) };
    if (n >= 4) out.w_seer = 1;
    if (n >= 6) out.w_doctor = 1;
    if (n >= 8) out.w_hunter = 1;
    if (n >= 10) out.w_witch = 1;
    out.w_villager = n - total(out);
    return out;
  }

  function total(comp) {
    return Object.keys(comp || {}).reduce(function (a, k) { return a + (comp[k] | 0); }, 0);
  }

  function isStandard(comp, n) {
    var c = STANDARD[n];
    if (!c) return false;
    var keys = {};
    Object.keys(c).forEach(function (k) { keys[k] = 1; });
    Object.keys(comp || {}).forEach(function (k) { if (comp[k] | 0) keys[k] = 1; });
    return Object.keys(keys).every(function (k) { return (c[k] | 0) === (comp[k] | 0); });
  }

  /** A custom table resized to `n`: Citizens (or Villagers) are added or taken away to match, and nothing else
   *  is touched. If there are not enough Citizens to remove, the count is left short of matching
   *  and problems() says so. */
  function fitWithCitizens(comp, n, g) {
    var out = {}, f = game(g).filler;
    Object.keys(comp || {}).forEach(function (k) { if (comp[k] | 0) out[k] = comp[k] | 0; });
    var diff = n - total(out);
    var citizens = (out[f] | 0) + Math.max(diff, -(out[f] | 0));
    if (citizens > 0) out[f] = citizens; else delete out[f];
    return out;
  }

  /** Drop counts for roles that no longer exist (a deleted custom role). */
  function prune(comp, list) {
    var out = {};
    Object.keys(comp || {}).forEach(function (k) { if ((comp[k] | 0) > 0 && byId(list, k)) out[k] = comp[k] | 0; });
    return out;
  }

  /** How many seats each side holds. */
  function sides(comp, list) {
    var out = { town: 0, mafia: 0, independent: 0 };
    Object.keys(comp || {}).forEach(function (k) {
      var r = byId(list, k);
      if (r) out[r.side] += comp[k] | 0;
    });
    return out;
  }

  /** The only thing that can stop a deal is a count that does not match the table. Anything else
   *  is the group's business — the person running the game decides what is fair. */
  function problems(comp, n) {
    var t = total(comp);
    if (t === n) return [];
    return [t < n
      ? (n - t) + (n - t === 1 ? " more role" : " more roles") + " needed for " + n + " players."
      : (t - n) + (t - n === 1 ? " role" : " roles") + " too many for " + n + " players."];
  }

  // ── the deal ─────────────────────────────────────────────────────────────────────────────

  function cryptoRandom() {
    var g = typeof globalThis !== "undefined" ? globalThis : this;
    if (g.crypto && g.crypto.getRandomValues) {
      return g.crypto.getRandomValues(new Uint32Array(1))[0] / 4294967296;
    }
    return Math.random();
  }

  function shuffle(a, rng) {
    rng = rng || cryptoRandom;
    for (var i = a.length - 1; i > 0; i--) {
      var j = Math.floor(rng() * (i + 1));
      var t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  }

  /**
   * Deal `comp` to `names`. Seat order is the order the names were given; only the cards are
   * shuffled. Each player carries a copy of their card, so editing a role mid-deal cannot change
   * a card somebody has already seen.
   */
  function deal(names, comp, list, rng) {
    var cards = [];
    list.forEach(function (r, order) {
      r = Object.assign({ order: order }, r);
      for (var i = 0; i < (comp[r.id] | 0); i++) cards.push(r);
    });
    if (cards.length !== names.length) throw new Error("the roles do not match the number of players");
    shuffle(cards, rng);
    return names.map(function (name, i) {
      var r = cards[i];
      return {
        id: i, name: name,
        card: { id: r.id, name: r.name, side: r.side, color: r.color, icon: r.icon, blurb: r.blurb, knowsTeam: r.knowsTeam,
          wakes: r.wakes, order: r.order, sideName: r.sideName },
      };
    });
  }

  /** The players of a stored deal, or null if it is not one this page can show. */
  function goodPlayers(players) {
    if (!Array.isArray(players) || !players.length || players.length > MAX) return null;
    var good = players.every(function (p) {
      var c = p && p.card;
      return c && typeof c.name === "string" && SIDES.indexOf(c.side) !== -1 && /^#[0-9a-fA-F]{6}$/.test(c.color || "");
    });
    return good ? players.map(function (p, i) {
      // A deal from before the host's sheet doesn't say who wakes at night; the game's roles still do.
      var was = BUILTIN_ORDER.indexOf(p.card.id), wakes = was !== -1 && BUILTIN[p.card.id].wakes || "never";
      var card = Object.assign({}, p.card);
      if (WAKES.indexOf(card.wakes) === -1) card.wakes = wakes;
      if (typeof card.order !== "number") card.order = was === -1 ? BUILTIN_ORDER.length : was;
      return Object.assign({}, p, { id: i, name: typeof p.name === "string" && p.name ? p.name : "Player " + (i + 1), card: card });
    }) : null;
  }

  /** Who this player is shown as their team: everyone else on the same side whose card also knows
   *  its team. A Mafia sees the other Mafia; two custom Lovers on the Independent side see each
   *  other; a lone Serial Killer, whose card does not know its team, sees nobody and is seen by
   *  nobody. */
  function teammates(players, p) {
    if (!p.card.knowsTeam) return [];
    return players.filter(function (q) {
      return q.id !== p.id && q.card.side === p.card.side && q.card.knowsTeam;
    });
  }

  // ── the narrator's night ────────────────────────────────────────────────────────────────

  /**
   * Who to wake on night `n`, in reading order: first-night roles, the mafia together, then every
   * other role that wakes, in the order the roles are listed. A dead player's role is still
   * called — skipping it would tell the table which role just died — so each step says who is dead
   * and leaves the reading to the narrator. Nothing here decides an outcome.
   */
  function nightSteps(players, n, dead) {
    var steps = [{ key: "close", name: null, line: LINES.close, players: [], dead: false }];
    function add(key, name, line, ps) {
      steps.push({ key: key, name: name, line: line.split("{name}").join(name), players: ps.map(function (p) { return p.id; }),
        dead: ps.every(function (p) { return dead.indexOf(p.id) !== -1; }), blurb: key === "team" ? "" : ps[0].card.blurb });
    }
    function roles(when) {
      var seen = {}, out = [];
      players.forEach(function (p) {
        if (p.card.wakes !== when) return;
        if (!seen[p.card.id]) { seen[p.card.id] = []; out.push(seen[p.card.id]); }
        seen[p.card.id].push(p);
      });
      out.sort(function (a, b) { return a[0].card.order - b[0].card.order; }).forEach(function (ps) {
        var c = ps[0].card, own = BUILTIN[c.id];
        // A renamed role, perhaps in another language, gets the plain line with its own name.
        add(c.id, c.name, own && own.name === c.name && LINES[c.id] || LINES.role, ps);
      });
    }
    if (n === 1) roles("first");
    var team = players.filter(function (p) { return p.card.side === "mafia" && p.card.knowsTeam; });
    if (team.length) add("team", team[0].card.sideName || SIDE_NAMES.mafia, n === 1 && team.length > 1 ? LINES.meet : LINES.team, team);
    roles("night");
    steps.push({ key: "open", name: null, line: LINES.open, players: [], dead: false });
    return steps;
  }

  // ── one player's card, in a link ─────────────────────────────────────────────────────────

  // The link's payload: [version, minute it was dealt, player, card, teammates' names, filler], as
  // JSON in base64url. One of the game's own unedited roles is just its id, which keeps the usual
  // code small and quick to scan. It is encoded, not encrypted: whoever has the link can read it.
  var CARD_VERSION = 1;
  var PLAYER_MAX = 24;

  function toBase64url(text) {
    var bin = "";
    new TextEncoder().encode(text).forEach(function (b) { bin += String.fromCharCode(b); });
    return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  }
  function fromBase64url(data) {
    var bin = atob(data.replace(/-/g, "+").replace(/_/g, "/"));
    return new TextDecoder("utf-8", { fatal: true }).decode(Uint8Array.from(bin, function (c) { return c.charCodeAt(0); }));
  }

  /** Every link in a deal is made the same length, with random filler. Otherwise the mafia, whose
   *  cards carry their team's names, would get a visibly finer code than a Citizen. */
  function packCard(players, p, at) {
    function body(q, filler) {
      var c = q.card, own = BUILTIN[c.id] && normalize(c.id, BUILTIN[c.id]);
      var plain = own && ["name", "side", "color", "icon", "blurb", "knowsTeam"].every(function (k) { return own[k] === c[k]; });
      return JSON.stringify([
        CARD_VERSION, Math.floor(at / 60000), q.name,
        plain ? c.id : [c.name, SIDES.indexOf(c.side), c.color, c.icon, c.blurb,
          c.sideName === GAMES.werewolf.sides[c.side] && c.side !== "independent" ? 1 : 0],
        teammates(players, q).map(function (m) { return m.name; }), filler,
      ]);
    }
    function size(q) { return new TextEncoder().encode(body(q, "")).length; }
    var short = Math.max.apply(null, players.map(size)) - size(p), filler = "";
    while (filler.length < short) filler += Math.floor(cryptoRandom() * 36).toString(36);
    return toBase64url(body(p, filler));
  }

  /** The card in a link, or null. Links come from anywhere, so every field is cleaned as a stored
   *  role would be. */
  function unpackCard(data) {
    try {
      var a = JSON.parse(fromBase64url(String(data)));
      if (!Array.isArray(a) || a[0] !== CARD_VERSION || !Number.isFinite(a[1]) || typeof a[2] !== "string") return null;
      var raw = a[3], card;
      if (typeof raw === "string") {
        if (!Object.prototype.hasOwnProperty.call(BUILTIN, raw)) return null;
        card = normalize(raw, BUILTIN[raw]);
        card.sideName = game(WEREWOLF[raw] ? "werewolf" : "mafia").sides[card.side];
      } else if (Array.isArray(raw)) {
        card = normalize("x", { name: raw[0], side: SIDES[raw[1]], color: raw[2], icon: raw[3], blurb: raw[4] });
        card.sideName = game(GAME_IDS[raw[5]]).sides[card.side];
      } else return null;
      return {
        at: a[1] * 60000, name: str(a[2], PLAYER_MAX), card: card,
        mates: (Array.isArray(a[4]) ? a[4] : []).slice(0, MAX).map(function (m) { return str(m, PLAYER_MAX); }),
      };
    } catch (e) { return null; }
  }

  return {
    SIDES: SIDES, SIDE_NAMES: SIDE_NAMES, COLORS: COLORS, SIDE_COLOR: SIDE_COLOR,
    GAMES: GAMES, GAME_IDS: GAME_IDS, WAKES: WAKES, WAKE_NAMES: WAKE_NAMES, LINES: LINES, nightSteps: nightSteps,
    BUILTIN: BUILTIN, BUILTIN_ORDER: BUILTIN_ORDER, STANDARD: STANDARD,
    MIN: MIN, MAX: MAX, NAME_MAX: NAME_MAX, BLURB_MAX: BLURB_MAX, ICON_MAX: ICON_MAX,
    normalize: normalize, catalog: catalog, byId: byId, newId: newId,
    standard: standard, suggested: suggested, total: total, isStandard: isStandard,
    prune: prune, fitWithCitizens: fitWithCitizens, sides: sides, problems: problems,
    shuffle: shuffle, deal: deal, goodPlayers: goodPlayers, teammates: teammates, packCard: packCard, unpackCard: unpackCard,
  };
});
