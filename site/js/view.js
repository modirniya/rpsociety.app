/* RPS Mafia — how a role is drawn. Shared by the role generator and by the page a player opens on
 * their own phone, so a card looks the same on both. Everything a group wrote is escaped here. */
(function () {
  "use strict";
  var D = window.RPSDeck;

  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  // Group-written text can be in any script, so it sets its own direction.
  function txt(s) { return '<bdi dir="auto">' + esc(s) + "</bdi>"; }
  // White or black, whichever reads better on a role's colour. One of the two always reaches
  // 4.5:1, for any colour a group picks; white alone fell short on several of the palette's.
  function inkOn(hex) {
    var m = /^#?([0-9a-f]{6})$/i.exec(String(hex || ""));
    if (!m) return "#fff";
    var l = [0, 2, 4].map(function (i) {
      var c = parseInt(m[1].substr(i, 2), 16) / 255;
      return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
    });
    var lum = 0.2126 * l[0] + 0.7152 * l[1] + 0.0722 * l[2];
    return 1.05 / (lum + 0.05) >= (lum + 0.05) / 0.05 ? "#fff" : "#000";
  }
  function pill(r, count) {
    return '<span class="rt-pill" style="background:' + r.color + ";color:" + inkOn(r.color) + '">' + txt(r.name) + (count > 1 ? " ×" + count : "") + "</span>";
  }
  // Mafia and Town, or Werewolves and Village. A card dealt before Werewolf existed has no name of its own.
  function sideName(r) { return r.sideName || D.SIDE_NAMES[r.side]; }
  function sideTag(r) { return '<span class="rt-side rt-side-' + r.side + '">' + sideName(r) + "</span>"; }

  /** A role card, with the names of the player's team if they are shown it. */
  function card(c, mates) {
    return '<div class="rt-card" style="border-color:' + c.color + '55;background:' + c.color + '1a">' +
      '<div class="rt-card-ic" style="background:' + c.color + '">' + txt(c.icon) + "</div>" +
      '<div class="rt-card-nm">' + txt(c.name) + "</div>" +
      (c.blurb ? '<div class="rt-card-ds" dir="auto">' + esc(c.blurb) + "</div>" : "") +
      '<div class="rt-card-team rt-side-' + c.side + '">' + sideName(c) + "</div>" +
      (mates.length ? '<div class="rt-mates">Your team: <b>' + mates.map(txt).join("</b>, <b>") + "</b></div>" : "") +
      "</div>";
  }

  window.RPSView = { esc: esc, txt: txt, pill: pill, sideName: sideName, sideTag: sideTag, card: card };
})();
