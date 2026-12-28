/* RPS Mafia — role cards to print and cut out.
 *
 * One card per seat, for the size chosen here or for the table set up in the role generator, with a
 * group's own roles. Nothing is sent anywhere: the page draws the cards and the browser prints them.
 */
(function () {
  "use strict";
  var D = window.RPSDeck, V = window.RPSView;
  var root = document.getElementById("print");
  if (!D || !V || !root) return;

  // The role generator's own table, if this browser has one and its roles add up.
  function saved() {
    try {
      var g = JSON.parse(localStorage.getItem("rps.tool.group.v2") || "null");
      var game = D.GAMES[g.game] ? g.game : "mafia", list = D.catalog(g.custom, game), comp = D.prune(g.comp, list);
      return D.total(comp) === g.n && g.n >= D.MIN && g.n <= D.MAX ? { n: g.n, game: game, list: list, comp: comp } : null;
    } catch (e) { return null; }
  }

  var mine = saved();
  var S = mine ? { n: mine.n, game: mine.game, mine: true } : { n: 8, game: "mafia", mine: false };

  function cards() {
    var list = S.mine ? mine.list : D.catalog(null, S.game);
    var comp = S.mine ? mine.comp : D.suggested(S.n, S.game);
    return list.map(function (r) {
      var one = '<div class="pc" style="border-top-color:' + r.color + '"><div class="pc-ic">' + V.txt(r.icon) + '</div><div class="pc-nm">' + V.txt(r.name) + "</div>" +
        '<div class="pc-sd">' + V.sideName(r) + '</div><div class="pc-tx" dir="auto">' + V.esc(r.blurb) + "</div></div>";
      return new Array((comp[r.id] | 0) + 1).join(one);
    }).join("");
  }

  function render() {
    var at = document.activeElement && root.contains(document.activeElement) ? document.activeElement.id : "";
    root.innerHTML = '<div class="no-print">' +
      '<div class="rt-segs rt-games" role="group" aria-label="Game">' + D.GAME_IDS.map(function (g) {
        return '<button type="button" id="pc-' + g + '" class="rt-seg' + (S.game === g ? " on" : "") + '" data-game="' + g + '" aria-pressed="' + (S.game === g) + '">' + D.GAMES[g].name + "</button>";
      }).join("") + "</div>" +
      '<div class="rt-stepper"><button type="button" id="pc-minus" aria-label="fewer players">−</button><div><small>Players</small><b>' + S.n +
      '</b></div><button type="button" id="pc-plus" aria-label="more players">+</button><span class="rt-range">' + D.MIN + "–" + D.MAX + "</span></div>" +
      '<p class="rt-hint">' + (S.mine ? "These are the roles from the table you set up in the role generator." :
        mine ? '<button type="button" class="rt-link" id="pc-mine">Use my table from the role generator (' + mine.n + " players)</button>" :
        "To print your own roles, set them up in the role generator first, in this browser.") + "</p>" +
      '<div class="actions rt-main"><button type="button" class="btn btn-primary rt-big" id="pc-print">Print ' + S.n + " cards</button></div></div>" +
      '<div class="pc-sheet">' + cards() + "</div>";
    if (at && document.getElementById(at)) document.getElementById(at).focus();
  }

  root.addEventListener("click", function (ev) {
    var t = ev.target.closest("button");
    if (!t) return;
    if (t.id === "pc-print") return window.print();
    if (t.id === "pc-mine") S = { n: mine.n, game: mine.game, mine: true };
    else {
      var n = S.n + (t.id === "pc-plus" ? 1 : t.id === "pc-minus" ? -1 : 0);
      S = { n: Math.max(D.MIN, Math.min(D.MAX, n)), game: t.dataset.game || S.game, mine: false };
    }
    render();
  });

  render();
})();
