/* RPS Mafia — role generator. A deck of cards on one phone.
 *
 * Two stages: set up the table, then deal in secret. Either the phone goes round, or it stays with
 * the narrator and each player scans a code that opens their own card on their own phone. A person runs the game from
 * there; this page only replaces the cards. While the phone is going round, nothing on screen can
 * show a card that has already been closed: the whole deal, and a second look, wait for the end. Roles can be the game's own, edited, or the group's
 * own in any language, on the town, the mafia or an independent side.
 *
 * All state lives in this browser (localStorage) and this page sends nothing. A player's card is in
 * the part of their link after "#", which browsers do not send to the website either. The deck
 * itself is in deck.js, which is tested in node; this file only draws.
 */
(function () {
  "use strict";
  var D = window.RPSDeck, V = window.RPSView;
  var root = document.getElementById("tool");
  if (!D || !V || !root) return;
  var esc = V.esc, txt = V.txt, pill = V.pill, sideTag = V.sideTag;

  var LS_GROUP = "rps.tool.group.v2";
  var LS_DEAL = "rps.tool.deal.v2";
  var LS_OLD = ["rps.tool.group.v1", "rps.tool.game.v1"];
  var HIDE_AFTER = 8; // seconds a revealed card stays up

  // ── state ────────────────────────────────────────────────────────────────────────────────

  var S = {
    stage: "setup",            // setup | deal
    n: 8, names: [], comp: null,
    custom: { overrides: {}, roles: [] },
    rolesOpen: false,
    editing: null,             // a role id, "new", or null
    draft: null,               // the role being edited
    players: null, dealIndex: 0, revealed: false, allShown: false,
    mode: "pass",              // pass (this phone goes round) | codes (each player scans one)
    dealtAt: 0,
    resume: false,             // a half-finished deal was found on opening the page
    confirm: null,             // a question waiting for an answer: "redeal" | "setup" | "stop"
    before: null,              // the group's own table, set aside by a "Deal these roles" link
    code: false,               // …and shown as a code rather than on this phone
    again: null,               // after the deal, the one player being shown their card again
  };
  var hideTimer = null, hideLeft = 0, pressTimer = null;

  function roles() { return D.catalog(S.custom); }
  function nameAt(i) { return (S.names[i] || "").trim() || "Player " + (i + 1); }
  function sizeNames(n) {
    var out = [];
    for (var i = 0; i < n; i++) out.push(S.names[i] || "");
    return out;
  }

  function load() {
    var g = null;
    try { g = JSON.parse(localStorage.getItem(LS_GROUP) || "null"); } catch (e) { /* none */ }
    if (!g) {
      // A group remembered by the previous version of the tool: keep its size, names and deal.
      try { g = JSON.parse(localStorage.getItem(LS_OLD[0]) || "null"); } catch (e) { /* none */ }
    }
    var n = g ? Math.floor(Number(g.n)) : 0;
    if (n >= D.MIN && n <= D.MAX) {
      S.n = n; S.names = (Array.isArray(g.names) ? g.names : []).map(function (x) { return typeof x === "string" ? x : ""; });
      S.comp = g.comp || null;
      if (g.custom && typeof g.custom === "object") {
        S.custom = { overrides: g.custom.overrides || {}, roles: Array.isArray(g.custom.roles) ? g.custom.roles : [] };
      }
    }
    loadDeal();
    try { LS_OLD.forEach(function (k) { localStorage.removeItem(k); }); } catch (e) { /* fine */ }

    if (S.comp) S.comp = D.prune(S.comp, roles());
    if (!S.comp || !D.total(S.comp) || D.total(S.comp) > D.MAX) S.comp = D.suggested(S.n);
    S.names = sizeNames(S.n);
    if (S.stage === "setup") askedFor();
  }

  /** "Deal these roles" on a setup page opens the tool at that size (?players=8), with the game's
   *  own deal. The group's names stay, and so does the table they had, one tap away. A deal in
   *  progress is never touched, nor is what "Deal again" deals: the new size waits, in the address,
   *  until the tool is back in setup. */
  function askedFor() {
    var m = /[?&]players=(\d{1,2})(?:&|$)/.exec(location.search);
    if (!m) return;
    try { history.replaceState(null, "", location.pathname + location.hash); } catch (e) { /* fine */ }
    var n = Number(m[1]);
    if (n < D.MIN || n > D.MAX) return;
    var custom = !D.isStandard(S.comp, S.n) && !isSuggested();
    if (custom) S.before = { n: S.n, names: S.names, comp: S.comp };
    S.n = n; S.names = sizeNames(n); S.comp = D.suggested(n);
  }

  /** The deal in progress, if this browser has one. */
  function loadDeal() {
    S.stage = "setup"; S.players = null; S.dealIndex = 0;
    try {
      var d = JSON.parse(localStorage.getItem(LS_DEAL) || "null"), players = d && D.goodPlayers(d.players);
      if (!players) return;
      S.stage = "deal"; S.players = players;
      S.mode = d.mode === "codes" ? "codes" : "pass"; S.dealtAt = Number(d.dealtAt) || Date.now();
      S.dealIndex = Math.max(0, Math.min(players.length, d.dealIndex | 0));
      S.resume = S.dealIndex < S.players.length;
    } catch (e) { /* no deal in progress */ }
  }

  // The deal as this tab last saw it saved. The tool can be open in two tabs, and a phone can bring
  // an old one back: whichever acts second must first catch up, or it would erase the deal or show
  // a card that has been closed. True if it had to, and the screen has been redrawn.
  var seen = null;
  function saved() { try { return localStorage.getItem(LS_DEAL); } catch (e) { return seen; } }
  function catchUp() {
    if (saved() === seen) return false;
    calm(); loadDeal();
    if (S.stage === "setup") askedFor();
    render();
    return true;
  }

  function save() {
    try {
      localStorage.setItem(LS_GROUP, JSON.stringify({ n: S.n, names: S.names, comp: S.comp, custom: S.custom }));
      if (S.stage === "setup") localStorage.removeItem(LS_DEAL);
      else localStorage.setItem(LS_DEAL, JSON.stringify({ players: S.players, dealIndex: S.dealIndex + (S.revealed && isTheirTurn() ? 1 : 0), mode: S.mode, dealtAt: S.dealtAt }));
    } catch (e) { /* private mode — the tool still works for this visit */ }
    seen = saved();
  }

  // ── stage 1: set up ──────────────────────────────────────────────────────────────────────

  function setCount(n) {
    n = Math.max(D.MIN, Math.min(D.MAX, n));
    var wasStandard = D.isStandard(S.comp, S.n) || isSuggested();
    S.n = n;
    S.names = sizeNames(n);
    // Follow the size while the deal is still the default one. Once the group has made it their
    // own, keep their roles and let Citizens take up the difference — added as the table grows,
    // removed first as it shrinks — so thirty players is not thirty taps.
    if (wasStandard) S.comp = D.suggested(n);
    else S.comp = D.fitWithCitizens(S.comp, n);
    render();
  }

  function isSuggested() {
    var s = D.suggested(S.n), c = S.comp || {};
    var keys = {};
    Object.keys(s).concat(Object.keys(c)).forEach(function (k) { keys[k] = 1; });
    return Object.keys(keys).every(function (k) { return (s[k] | 0) === (c[k] | 0); });
  }

  function bump(k, d) {
    var v = (S.comp[k] | 0) + d;
    if (v < 0) return;
    if (v === 0) delete S.comp[k]; else S.comp[k] = v;
    render();
  }

  function startEdit(id) {
    if (id === "new") {
      S.draft = { name: "", side: "independent", color: D.SIDE_COLOR.independent, icon: "", blurb: "", knowsTeam: false };
    } else {
      var r = D.byId(roles(), id);
      if (!r) return;
      S.draft = { name: r.name, side: r.side, color: r.color, icon: r.icon, blurb: r.blurb, knowsTeam: r.knowsTeam };
    }
    S.editing = id;
    render();
    var f = root.querySelector("#rt-e-name");
    if (f) f.focus();
  }

  function saveEdit() {
    var d = S.draft;
    if (!d || !d.name.trim()) {
      var f = root.querySelector("#rt-e-name");
      if (f) { f.focus(); f.setAttribute("aria-invalid", "true"); }
      return;
    }
    var fields = D.normalize("x", d);
    delete fields.id;
    if (S.editing === "new") {
      var id = D.newId(roles());
      S.custom.roles.push(Object.assign({ id: id }, fields));
      // A new role takes a Citizen's seat when there is one, so the count still adds up.
      S.comp[id] = 1;
      if ((S.comp.citizen | 0) > 0) { S.comp.citizen -= 1; if (!S.comp.citizen) delete S.comp.citizen; }
    } else if (D.BUILTIN[S.editing]) {
      S.custom.overrides[S.editing] = fields;
    } else {
      S.custom.roles = S.custom.roles.map(function (c) { return c.id === S.editing ? Object.assign({ id: c.id }, fields) : c; });
    }
    S.editing = null; S.draft = null;
    render();
  }

  function removeRole(id) {
    if (D.BUILTIN[id]) delete S.custom.overrides[id];
    else {
      S.custom.roles = S.custom.roles.filter(function (c) { return c.id !== id; });
      S.comp = D.prune(S.comp, roles());
    }
    S.editing = null; S.draft = null;
    render();
  }

  function viewEditor(r) {
    var d = S.draft, isNew = S.editing === "new";
    var sides = D.SIDES.map(function (s) {
      return '<button type="button" class="rt-seg' + (d.side === s ? " on" : "") + '" data-side="' + s + '" aria-pressed="' + (d.side === s) + '">' + D.SIDE_NAMES[s] + "</button>";
    }).join("");
    var colors = D.COLORS.map(function (c) {
      return '<button type="button" class="rt-dot' + (d.color === c ? " on" : "") + '" data-color="' + c + '" style="background:' + c + '" aria-label="Colour ' + c + '" aria-pressed="' + (d.color === c) + '"></button>';
    }).join("");
    var extra = "";
    if (!isNew && r && r.builtin && r.edited) extra = '<button type="button" class="btn btn-ghost" data-remove="' + r.id + '">Reset to the original</button>';
    if (!isNew && r && !r.builtin) extra = '<button type="button" class="btn btn-ghost rt-danger" data-remove="' + r.id + '">Delete this role</button>';

    return '<div class="rt-edit">' +
      '<label class="rt-f"><span>Name</span><input id="rt-e-name" data-draft="name" dir="auto" maxlength="' + D.NAME_MAX + '" value="' + esc(d.name) + '" placeholder="In any language" autocomplete="off"></label>' +
      '<div class="rt-f-row"><label class="rt-f rt-f-icon"><span>Symbol</span><input data-draft="icon" dir="auto" maxlength="' + D.ICON_MAX + '" value="' + esc(d.icon) + '" placeholder="' + esc(Array.from(d.name || "?")[0].toUpperCase()) + '" autocomplete="off"></label>' +
      '<div class="rt-f"><span>Colour</span><div class="rt-dots-pick">' + colors + "</div></div></div>" +
      '<label class="rt-f"><span>What the card says</span><textarea data-draft="blurb" dir="auto" rows="3" maxlength="' + D.BLURB_MAX + '" placeholder="Optional. Players read this when they see their role.">' + esc(d.blurb) + "</textarea></label>" +
      '<div class="rt-f"><span>Side</span><div class="rt-segs" role="group" aria-label="Side">' + sides + "</div></div>" +
      '<label class="rt-check"><input type="checkbox" id="rt-e-team"' + (d.knowsTeam ? " checked" : "") + "> Shown their teammates</label>" +
      '<p class="rt-hint">A player with this role sees everyone else on the same side who is also shown theirs — how the mafia find each other, or two lovers do.</p>' +
      '<div class="actions"><button type="button" class="btn btn-primary" id="rt-e-save">' + (isNew ? "Add this role" : "Save") + "</button>" +
      '<button type="button" class="btn btn-ghost" id="rt-e-cancel">Cancel</button>' + extra + "</div></div>";
  }

  function viewRoles(list) {
    var rows = list.map(function (r) {
      if (S.editing === r.id) return '<div class="rt-role rt-role-open">' + viewEditor(r) + "</div>";
      var tag = r.builtin ? (r.edited ? " <em>edited</em>" : "") : " <em>yours</em>";
      return '<div class="rt-role"><span class="rt-swatch" style="background:' + r.color + '">' + txt(r.icon) + "</span>" +
        '<div class="rt-role-t"><b>' + txt(r.name) + tag + "</b>" + sideTag(r.side) +
        (r.blurb ? "<small>" + txt(r.blurb) + "</small>" : "") + "</div>" +
        '<div class="rt-role-c"><div class="rt-count"><button type="button" data-bump="' + r.id + ':-1" aria-label="fewer ' + esc(r.name) + '">−</button>' +
        "<b>" + (S.comp[r.id] | 0) + '</b><button type="button" data-bump="' + r.id + ':1" aria-label="more ' + esc(r.name) + '">+</button></div>' +
        '<button type="button" class="rt-link rt-editlink" data-edit="' + r.id + '">Edit</button></div></div>';
    }).join("");
    var add = S.editing === "new"
      ? '<div class="rt-role rt-role-open">' + viewEditor(null) + "</div>"
      : '<button type="button" class="btn btn-ghost rt-add" id="rt-add">+ Add your own role</button>';
    return '<div class="rt-roles">' + rows + add + "</div>" +
      '<div class="rt-presets"><button type="button" class="btn btn-ghost" id="rt-standard">' +
      (D.standard(S.n) ? "Back to the game's deal for " + S.n : "Back to the suggested deal") + "</button></div>";
  }

  function viewSetup() {
    var list = roles();
    var errs = D.problems(S.comp, S.n);
    var sd = D.sides(S.comp, list);
    var kind = D.isStandard(S.comp, S.n) ? "Standard" : isSuggested() ? "Suggested" : "Custom";
    var pills = list.filter(function (r) { return S.comp[r.id] | 0; }).map(function (r) { return pill(r, S.comp[r.id]); }).join("");

    var chips = "";
    for (var i = 0; i < S.n; i++) {
      chips += '<span class="rt-chip"><input data-name="' + i + '" dir="auto" value="' + esc(S.names[i] || "") +
        '" placeholder="Player ' + (i + 1) + '" maxlength="24" autocomplete="off" spellcheck="false" enterkeyhint="' + (i + 1 < S.n ? "next" : "done") + '" aria-label="Player ' + (i + 1) + ' name"></span>';
    }

    var summary = errs.length
      ? '<li class="error">' + esc(errs[0]) + "</li>"
      : '<li class="ok">' + D.SIDES.filter(function (s) { return sd[s]; }).map(function (s) {
          return sd[s] + " " + D.SIDE_NAMES[s].toLowerCase();
        }).join(" · ") + "</li>";

    return '<div class="rt-stage"><span class="rt-step">1 · Set up the table</span></div>' +
      (S.before ? '<p class="rt-note">Set to the deal for ' + S.n + '. <button type="button" class="rt-link" id="rt-before">Use my last table instead (' + S.before.n + " players)</button></p>" : "") +
      '<div class="rt-stepper"><button type="button" id="rt-minus" aria-label="fewer players">−</button>' +
      '<div><small>Players</small><b>' + S.n + "</b></div>" +
      '<button type="button" id="rt-plus" aria-label="more players">+</button><span class="rt-range">' + D.MIN + "–" + D.MAX + "</span></div>" +
      '<p class="rt-hint">Count only the people playing. Whoever runs the game does not get a card.</p>' +
      '<p class="rt-label">Names — optional</p><div class="rt-chips">' + chips + "</div>" +
      '<p class="rt-label">The deal for ' + S.n + " · " + kind + '</p><div class="rt-comp">' + pills + "</div>" +
      '<ul class="rt-warn">' + summary + "</ul>" +
      '<button type="button" class="btn btn-ghost rt-toggle" id="rt-roles" aria-expanded="' + S.rolesOpen + '">' +
      (S.rolesOpen ? "Hide roles ▴" : "Change the roles, or make your own ▾") + "</button>" +
      (S.rolesOpen ? viewRoles(list) : "") +
      '<div class="actions rt-main"><button type="button" class="btn btn-primary rt-big" id="rt-deal"' + (errs.length ? " disabled" : "") + ">Deal, and pass this phone round</button>" +
      '<button type="button" class="btn btn-ghost rt-big" id="rt-deal-codes"' + (errs.length ? " disabled" : "") + ">Deal to players’ own phones</button></div>" +
      '<p class="rt-hint">Own phones: each player scans a code and can check their role again later. Passing one phone works with no signal.</p>';
  }

  // ── stage 2: deal in secret ──────────────────────────────────────────────────────────────

  function startDeal(mode) {
    var names = [];
    for (var i = 0; i < S.n; i++) names.push(nameAt(i));
    S.players = D.deal(names, S.comp, roles());
    S.mode = mode; S.dealtAt = Date.now();
    S.dealIndex = 0; S.stage = "deal"; S.before = null;
    calm();
    render();
  }

  function toSetup() {
    S.stage = "setup"; S.players = null; S.dealIndex = 0;
    calm();
    askedFor();
    render();
  }

  /** Close whatever was open: a card, the whole deal, a question. */
  function calm() {
    clearHide();
    S.revealed = false; S.allShown = false; S.resume = false; S.confirm = null; S.again = null; S.code = false;
  }

  function clearHide() { if (hideTimer) { clearInterval(hideTimer); hideTimer = null; } }
  function leftText() { return "hides in " + hideLeft + "s"; }

  function reveal() {
    S.revealed = true; hideLeft = HIDE_AFTER;
    clearHide();
    hideTimer = setInterval(function () {
      hideLeft -= 1;
      var el = document.getElementById("rt-countdown");
      if (el) el.textContent = leftText();
      if (hideLeft <= 0) closeCard();
    }, 1000);
    render();
  }

  /** Is the card on screen this player's turn in the deal, rather than a second look? A turn is used
   *  up by opening the card, and is saved that way, in case the phone kills the page meanwhile.
   *  In a codes deal, a card shown here instead of scanned counts as that player's turn. */
  function isTheirTurn() { return S.again === null || (S.mode === "codes" && S.again === S.dealIndex); }

  /** A card closes once, whether its owner closed it, the time ran out or the phone was locked.
   *  The screen then belongs to the next player, and nothing on it leads back. */
  function closeCard() {
    clearHide();
    S.revealed = false;
    if (isTheirTurn()) S.dealIndex += 1;
    S.again = null;
    render();
  }

  function dealDone() { return S.dealIndex >= S.players.length; }

  function viewDeal() {
    if (S.confirm) return viewConfirm();
    if (S.resume) return viewResume();
    if (S.allShown) return viewAllRoles();

    var i = S.dealIndex, n = S.players.length;
    var again = S.again !== null;
    var dots = again ? "" : '<div class="rt-dots">' + S.players.map(function (_, k) {
      return '<i class="' + (k < i ? "done" : k === i ? "on" : "") + '"></i>';
    }).join("") + "</div>";

    if (!again && dealDone()) return viewDealt(dots);
    if (S.code || (!again && S.mode === "codes")) return viewCode();

    var p = S.players[again ? S.again : i];
    var next = !again && i + 1 < n ? S.players[i + 1].name : null;
    var head = '<div class="rt-stage"><span class="rt-step">' + (again ? "Just for " + txt(p.name) : "2 · Deal · " + (i + 1) + " of " + n) + "</span>" +
      (S.revealed ? '<span class="rt-step" id="rt-countdown" aria-live="off">' + leftText() + "</span>" : "") + "</div>" + dots;

    if (!S.revealed) {
      return head +
        '<div class="rt-cover"><p class="rt-hint">Hand the phone to</p><div class="rt-who">' + txt(p.name) + "</div>" +
        '<p class="rt-hint">Nobody else should be able to see the screen.</p>' +
        '<button type="button" class="btn btn-primary rt-big" id="rt-reveal">I’m ' + txt(p.name) + " — show me</button></div>" +
        (again
          ? '<p class="rt-alt"><button type="button" class="rt-link" id="rt-as-code">Show a code for their own phone</button> · ' +
            '<button type="button" class="rt-link" id="rt-again-cancel">Cancel</button></p>'
          : (i > 0 ? '<p class="rt-hint rt-alt">Did somebody miss their card? The narrator can show it to them again at the end.</p>' : "") +
            '<p class="rt-alt"><button type="button" class="rt-link" data-ask="stop">Stop this deal</button></p>');
    }

    return head + viewCard(p) +
      '<div class="actions rt-main"><button type="button" class="btn btn-primary rt-big" id="rt-hide">' +
      (again ? "Hide it" : next ? "Hide, and pass to " + txt(next) : "Hide — everyone has seen theirs") + "</button></div>" +
      '<p class="rt-alt"><button type="button" class="rt-link" id="rt-more">Keep it open longer</button></p>';
  }

  function viewCard(p) {
    return V.card(p.card, D.teammates(S.players, p).map(function (q) { return q.name; }));
  }

  // ── the other way to deal: a code for each player's own phone ────────────────────────────

  // Past this length a code gets too fine for an ordinary phone to scan off a screen. Only a table
  // with very long card text or a very big team reaches it.
  var CODE_MAX = 900;

  function linkFor(p) { return location.origin + "/card/#" + D.packCard(S.players, p, S.dealtAt); }

  /** The code as one SVG path. Black on white whatever the theme, with the blank margin scanners
   *  need. */
  function qrSvg(link) {
    var q = window.qrcode(0, link.length > 300 ? "L" : "M");
    q.addData(link, "Byte");
    q.make();
    var n = q.getModuleCount(), d = "";
    for (var y = 0; y < n; y++) for (var x = 0; x < n; x++) if (q.isDark(y, x)) d += "M" + (x + 4) + " " + (y + 4) + "h1v1h-1z";
    return '<svg class="rt-qr" viewBox="0 0 ' + (n + 8) + " " + (n + 8) + '" role="img" aria-label="Code to scan" shape-rendering="crispEdges">' +
      '<rect width="100%" height="100%" fill="#fff"/><path d="' + d + '" fill="#000"/></svg>';
  }

  function viewCode() {
    var again = S.again !== null, i = again ? S.again : S.dealIndex, n = S.players.length;
    var p = S.players[i], link = linkFor(p);
    var next = !again && i + 1 < n ? S.players[i + 1].name : null;
    return '<div class="rt-stage"><span class="rt-step">' + (again ? "Their code" : "2 · Codes · " + (i + 1) + " of " + n) + "</span></div>" +
      '<div class="rt-cover rt-code"><div class="rt-who">' + txt(p.name) + "</div>" +
      (link.length <= CODE_MAX
        ? '<p class="rt-hint">Scan this with your phone’s camera.</p>' + qrSvg(link)
        : '<p class="rt-hint">This card has too much text for a code. Show it on this phone, or send a link.</p>') +
      "</div>" +
      '<div class="actions rt-main"><button type="button" class="btn btn-primary rt-big" id="rt-next">' +
      (again ? "Done" : next ? "Next: " + txt(next) : "Everyone has their role") + "</button></div>" +
      '<div class="actions rt-two"><button type="button" class="btn btn-ghost" id="rt-send">Send a link</button>' +
      '<button type="button" class="btn btn-ghost" id="rt-here">Show it on this phone</button></div>' +
      '<p class="rt-hint" id="rt-sent" role="status">' + (again || i ? "" : "Keep this phone in your own hands. Each player scans only the code with their name. Their phone needs a signal to open it.") + "</p>" +
      (again ? "" : '<p class="rt-alt">' + (i ? '<button type="button" class="rt-link" id="rt-prev">Back to ' + txt(S.players[i - 1].name) + "</button> · " : "") +
        '<button type="button" class="rt-link" data-ask="stop">Stop this deal</button></p>');
  }

  /** For a player who is not in the room. The link goes out through the phone's own share menu or
   *  the clipboard; this page does not send it anywhere. */
  function sendLink() {
    var p = S.players[S.again !== null ? S.again : S.dealIndex], link = linkFor(p);
    var warn = " Send it only to " + p.name + ", never to a group: anyone with the link can open this role.";
    function say(t) { var el = document.getElementById("rt-sent"); if (el) el.textContent = t + warn; }
    function copy() {
      return navigator.clipboard.writeText(link).then(function () { say("Link copied."); });
    }
    function byHand() {
      var el = document.getElementById("rt-sent");
      if (el) el.innerHTML = '<label class="rt-f"><span>Copy this link</span><input readonly value="' + esc(link) + '"></label>' + esc(warn);
    }
    if (navigator.share) {
      navigator.share({ title: "Your role card, " + p.name, url: link }).then(function () { say("Shared."); }, function (e) {
        if (e && e.name === "AbortError") return; // they closed the menu
        if (navigator.clipboard) copy().catch(byHand); else byHand();
      });
    } else if (navigator.clipboard) copy().catch(byHand);
    else byHand();
  }

  function viewDealt(dots) {
    return '<div class="rt-stage"><span class="rt-step">2 · Dealt</span></div>' + dots +
      '<div class="rt-cover"><div class="rt-who">Everyone has their role</div>' +
      '<p class="rt-hint">' + (S.mode === "codes" ? "Whoever is running the game keeps this phone." : "Hand the phone to whoever is running the game.") + " The next screen shows every role.</p>" +
      '<button type="button" class="btn btn-primary rt-big rt-hold" id="rt-showall">Narrator: press and hold</button></div>' +
      '<div class="actions rt-main rt-two"><button type="button" class="btn btn-ghost" data-ask="redeal">Deal again</button>' +
      '<button type="button" class="btn btn-ghost" data-ask="setup">Back to setup</button></div>';
  }

  function viewResume() {
    var i = S.dealIndex, n = S.players.length;
    return '<div class="rt-stage"><span class="rt-step">2 · Deal</span></div>' +
      '<div class="rt-cover"><div class="rt-who">This deal is not finished</div>' +
      '<p class="rt-hint">' + (i ? i + " of " + n + " players have their card." : "Nobody has their card yet.") +
      " Next is " + txt(S.players[i].name) + ".</p></div>" +
      '<div class="actions rt-main"><button type="button" class="btn btn-primary rt-big" id="rt-continue">Continue the deal</button>' +
      '<button type="button" class="btn btn-ghost" data-ask="stop">Start over</button></div>';
  }

  var ASK = {
    redeal: { q: "Deal new cards?", yes: "Erase, and deal again" },
    setup: { q: "Go back to setup?", yes: "Erase, and go to setup" },
    stop: { q: "Stop this deal?", yes: "Erase, and go to setup" },
  };
  function viewConfirm() {
    var a = ASK[S.confirm];
    return '<div class="rt-cover" role="alertdialog" aria-labelledby="rt-ask-q" aria-describedby="rt-ask-d">' +
      '<div class="rt-who" id="rt-ask-q">' + a.q + "</div>" +
      '<p class="rt-hint" id="rt-ask-d">This erases the roles already dealt to ' + S.players.length + " players. It cannot be undone. Your names and your roles stay.</p></div>" +
      '<div class="actions rt-main"><button type="button" class="btn btn-primary rt-big" id="rt-ask-no">Keep this deal</button>' +
      '<button type="button" class="btn btn-ghost rt-danger" id="rt-ask-yes">' + a.yes + "</button></div>";
  }

  function viewAllRoles() {
    var rows = S.players.map(function (p, i) {
      return "<li><span>" + txt(p.name) + '</span><span class="rt-list-r">' + pill(p.card, 1) +
        '<button type="button" class="rt-link" data-again="' + i + '" aria-label="Show ' + esc(p.name) + ' their card again">Show card</button></span></li>';
    }).join("");
    return '<div class="rt-stage"><span class="rt-step">Narrator only</span></div>' +
      '<p class="rt-hint">The whole deal. Do not show this to the table. If a player forgets their role, “Show card” covers this list and shows them only their own.</p><ul class="rt-list">' + rows + "</ul>" +
      '<div class="actions rt-main"><button type="button" class="btn btn-primary" id="rt-hideall">Hide it</button></div>';
  }

  // ── render + events ──────────────────────────────────────────────────────────────────────

  function render() {
    root.innerHTML = S.stage === "setup" ? viewSetup() : viewDeal();
    root.setAttribute("data-stage", S.stage);
    save();
    // Bring the tool to the top of the viewport on every deal step, clear of the sticky nav.
    if (S.stage !== "setup") root.scrollIntoView({ block: "start" });
    // A question starts on its safe answer.
    var safe = document.getElementById("rt-ask-no");
    if (safe) safe.focus({ preventScroll: true });
  }

  root.addEventListener("click", function (ev) {
    var t = ev.target.closest("button");
    if (!t) return;
    var id = t.id, d = t.dataset;
    if (catchUp()) return;

    // setup
    if (id === "rt-before") {
      S.n = S.before.n; S.names = S.before.names; S.comp = S.before.comp; S.before = null;
      return render();
    }
    if (id === "rt-minus") return setCount(S.n - 1);
    if (id === "rt-plus") return setCount(S.n + 1);
    if (id === "rt-roles") { S.rolesOpen = !S.rolesOpen; S.editing = null; S.draft = null; return render(); }
    if (d.bump) { var b = d.bump.split(":"); return bump(b[0], Number(b[1])); }
    if (id === "rt-standard") { S.comp = D.suggested(S.n); return render(); }
    if (d.edit) return startEdit(d.edit);
    if (id === "rt-add") return startEdit("new");
    if (d.side && S.draft) {
      // Moving a role's side moves its default colour and teammate setting with it, until the
      // group picks their own.
      var was = S.draft.side;
      if (S.draft.color === D.SIDE_COLOR[was]) S.draft.color = D.SIDE_COLOR[d.side];
      if (S.draft.knowsTeam === (was === "mafia")) S.draft.knowsTeam = d.side === "mafia";
      S.draft.side = d.side;
      return render();
    }
    if (d.color && S.draft) { S.draft.color = d.color; return render(); }
    if (id === "rt-e-save") return saveEdit();
    if (id === "rt-e-cancel") { S.editing = null; S.draft = null; return render(); }
    if (d.remove) return removeRole(d.remove);
    if (id === "rt-deal") return startDeal("pass");
    if (id === "rt-deal-codes") return startDeal("codes");

    // deal
    if (id === "rt-reveal") return reveal();
    if (id === "rt-hide") return closeCard();
    if (id === "rt-more") {
      hideLeft += HIDE_AFTER;
      document.getElementById("rt-countdown").textContent = leftText();
      return;
    }
    if (id === "rt-continue") { S.resume = false; return render(); }
    if (id === "rt-hideall") { S.allShown = false; return render(); }
    if (d.again) { S.allShown = false; S.again = Number(d.again); return render(); }
    if (id === "rt-again-cancel") { S.again = null; return render(); }

    // codes
    if (id === "rt-next") { if (S.again !== null) S.again = null; else S.dealIndex += 1; S.code = false; return render(); }
    if (id === "rt-prev") { S.dealIndex -= 1; return render(); }
    if (id === "rt-send") return sendLink();
    if (id === "rt-here") { if (S.again === null) S.again = S.dealIndex; S.code = false; return render(); }
    if (id === "rt-as-code") { S.code = !(S.mode === "codes" && S.again === S.dealIndex); if (!S.code) S.again = null; return render(); }

    // Everything that erases a deal goes through one question first.
    if (d.ask) { S.confirm = d.ask; return render(); }
    if (id === "rt-ask-no") { S.confirm = null; return render(); }
    if (id === "rt-ask-yes") return S.confirm === "redeal" ? startDeal(S.mode) : toSetup();
  });

  // Enter moves to the next name, as the keyboard's own button says it will.
  root.addEventListener("keydown", function (ev) {
    var t = ev.target;
    if (ev.key !== "Enter" || ev.isComposing || t.dataset.name == null) return;
    ev.preventDefault();
    var next = root.querySelector('[data-name="' + (Number(t.dataset.name) + 1) + '"]');
    if (next) next.focus(); else t.blur();
  });

  // A phone that is locked or switched to another app stops its timers, so an open card would
  // still be there for whoever picks it up. Close it as soon as the page is out of sight.
  document.addEventListener("visibilitychange", function () {
    if (!document.hidden) { catchUp(); return; }
    if (S.stage !== "deal") return;
    if (S.revealed) closeCard();
    else if (S.allShown) { S.allShown = false; render(); }
  });

  window.addEventListener("storage", catchUp);
  window.addEventListener("pageshow", catchUp);

  root.addEventListener("change", function (ev) {
    if (ev.target.id === "rt-e-team" && S.draft) S.draft.knowsTeam = ev.target.checked;
  });

  // Typing never re-renders, so the field keeps its focus and the caret stays put.
  root.addEventListener("input", function (ev) {
    var t = ev.target;
    if (catchUp()) return;
    if (t.dataset.name != null) { S.names[Number(t.dataset.name)] = t.value; save(); }
    if (t.dataset.draft && S.draft) { S.draft[t.dataset.draft] = t.value; t.removeAttribute("aria-invalid"); }
  });

  // The whole-deal view is for the narrator only, so it takes a deliberate press-and-hold rather
  // than a tap that a passing thumb could land on. Space or Enter can be held down instead.
  function holdStart(ev) {
    var t = ev.target.closest("#rt-showall");
    if (!t || pressTimer) return;
    t.classList.add("holding");
    pressTimer = setTimeout(function () { pressTimer = null; if (catchUp()) return; S.allShown = true; render(); }, 900);
  }
  function holdEnd() {
    if (pressTimer) { clearTimeout(pressTimer); pressTimer = null; }
    var t = document.getElementById("rt-showall");
    if (t) t.classList.remove("holding");
  }
  root.addEventListener("pointerdown", holdStart);
  root.addEventListener("pointerup", holdEnd);
  root.addEventListener("pointercancel", holdEnd);
  // Sliding off the button lets go of it; the pointer leaving something else does not.
  root.addEventListener("pointerleave", function (ev) { if (ev.target.id === "rt-showall" && ev.buttons) holdEnd(); }, true);
  root.addEventListener("keydown", function (ev) { if (ev.key === " " || ev.key === "Enter") holdStart(ev); });
  root.addEventListener("keyup", holdEnd);
  // A long press must not open the phone's own menu over the button.
  root.addEventListener("contextmenu", function (ev) { if (ev.target.closest("#rt-showall")) ev.preventDefault(); });

  load();
  render();
})();
