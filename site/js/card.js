/* RPS Mafia — one player's card, on their own phone.
 *
 * The card is in the part of the address after "#", which a browser keeps to itself and never sends
 * to a website. This page reads it, shows it when asked, and stores nothing. The card is encoded,
 * not locked: whoever has the link can open it.
 */
(function () {
  "use strict";
  var D = window.RPSDeck, V = window.RPSView;
  var root = document.getElementById("card");
  if (!D || !V || !root) return;

  var HIDE_AFTER = 8;
  var got = null, left = 0, timer = null;

  function leftText() { return "hides in " + left + "s"; }
  function hide() { clearInterval(timer); timer = null; render(); }
  function show() {
    left = HIDE_AFTER;
    clearInterval(timer);
    timer = setInterval(function () {
      left -= 1;
      var el = document.getElementById("rt-countdown");
      if (el) el.textContent = leftText();
      if (left <= 0) hide();
    }, 1000);
    render();
  }

  function dealtAt(ms) {
    var d = new Date(ms), today = new Date().toDateString() === d.toDateString();
    var time = d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
    return today ? "Dealt today at " + time : "Dealt on " + d.toLocaleDateString([], { month: "long", day: "numeric" }) + " at " + time;
  }

  function render() {
    if (!got) {
      root.innerHTML = '<div class="rt-cover"><div class="rt-who">' + (location.hash.length > 1 ? "This card can’t be read" : "No card here") + "</div>" +
        '<p class="rt-hint">Scan your code again on the phone that dealt the roles, or ask the narrator for a new link.</p></div>';
      return;
    }
    if (timer) {
      root.innerHTML = '<div class="rt-stage"><span class="rt-step">' + V.txt(got.name) + '</span><span class="rt-step" id="rt-countdown" aria-live="off">' + leftText() + "</span></div>" +
        V.card(got.card, got.mates) +
        '<div class="actions rt-main"><button type="button" class="btn btn-primary rt-big" id="rt-hide">Hide it</button></div>' +
        '<p class="rt-alt"><button type="button" class="rt-link" id="rt-more">Keep it open longer</button></p>';
      return;
    }
    root.innerHTML = '<div class="rt-stage"><span class="rt-step">Your role card</span></div>' +
      '<div class="rt-cover"><p class="rt-hint">This card is for</p><div class="rt-who">' + V.txt(got.name) + "</div>" +
      '<p class="rt-hint">Nobody else should be able to see the screen.</p>' +
      '<button type="button" class="btn btn-primary rt-big" id="rt-show">Show my role</button></div>' +
      '<p class="rt-hint rt-alt">' + dealtAt(got.at) + ". Keep this page open to check your role again. If the cards are dealt again, scan your new code.</p>" +
      '<p class="rt-alt"><button type="button" class="rt-link" id="rt-forget">Clear this card</button></p>';
  }

  function read() {
    got = D.unpackCard(location.hash.slice(1));
    clearInterval(timer); timer = null;
    render();
  }

  root.addEventListener("click", function (ev) {
    var t = ev.target.closest("button");
    if (!t) return;
    if (t.id === "rt-show") show();
    if (t.id === "rt-hide") hide();
    if (t.id === "rt-more") { left += HIDE_AFTER; document.getElementById("rt-countdown").textContent = leftText(); }
    if (t.id === "rt-forget") {
      history.replaceState(null, "", location.pathname);
      got = null;
      root.innerHTML = '<div class="rt-cover"><div class="rt-who">Card cleared</div>' +
        '<p class="rt-hint">It is gone from this page. Your browser’s history may still list the link.</p></div>';
    }
  });
  document.addEventListener("visibilitychange", function () { if (document.hidden && timer) hide(); });
  window.addEventListener("hashchange", read);
  read();
})();
