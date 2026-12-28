#!/usr/bin/env python3
"""Generate the rpsociety.app static site.

    python3 site/build.py            # write every page
    python3 site/build.py --check    # report what would change, write nothing (exit 1 if stale)
    python3 site/build.py --sync-legal    # re-fetch the legal documents, then build
    python3 site/build.py --check-legal   # exit 1 if a legal copy is older than the hub's

Output lands in the repository root, which is what GitHub Pages serves. Source is this file plus
site/content.py — edit those, never the generated HTML.

Every page is written once, by hand, with its own title, description and structured data. There is
no CMS and no build dependency beyond the standard library on purpose: the site is a few dozen
static documents, and the cheapest way to keep them fast and crawlable is to keep them static.
"""

from __future__ import annotations

import datetime
import html
import hashlib
import json
import re
import subprocess
import shutil
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import content as C  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
CHECK = "--check" in sys.argv
_changed: list[str] = []

# Pages that exist, in navigation order, with the metadata the sitemap needs.
PAGES: list[dict] = []


def write(rel: str, text: str) -> None:
    path = ROOT / rel
    if path.exists() and path.read_text(encoding="utf-8") == text:
        return
    _changed.append(rel)
    if not CHECK:
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(text, encoding="utf-8")


def e(s: str) -> str:
    return html.escape(s, quote=True)


# ==============================================================================================
# Layout
# ==============================================================================================

DEALER = "/tools/role-generator/"

NAV = [
    (DEALER, "Deal roles"),
    ("/how-to-play/", "How to play"),
    ("/roles/", "Roles"),
    ("/setups/", "Setups"),
    ("/game-nights/", "Game nights"),
    (C.PLAY, "Play online"),
]


def crumbs(trail: list[tuple[str, str]]) -> str:
    """Visible breadcrumb + the JSON-LD that matches it."""
    if not trail:
        return ""
    links = " <span aria-hidden=\"true\">/</span> ".join(
        f'<a href="{e(u)}">{e(t)}</a>' if u else f"<span>{e(t)}</span>" for u, t in trail
    )
    return f'<nav class="crumbs" aria-label="Breadcrumb">{links}</nav>'


def crumb_ld(trail: list[tuple[str, str]]) -> dict | None:
    if len(trail) < 2:
        return None
    items = []
    for i, (u, t) in enumerate(trail, start=1):
        item = {"@type": "ListItem", "position": i, "name": t}
        if u:
            item["item"] = C.SITE + u
        items.append(item)
    return {"@context": "https://schema.org", "@type": "BreadcrumbList", "itemListElement": items}


def faq_ld(faq: list[tuple[str, str]]) -> dict:
    return {
        "@context": "https://schema.org",
        "@type": "FAQPage",
        "mainEntity": [
            {"@type": "Question", "name": q,
             "acceptedAnswer": {"@type": "Answer", "text": a}}
            for q, a in faq
        ],
    }


def faq_html(faq: list[tuple[str, str]], heading: str = "Common questions") -> str:
    rows = "".join(
        f"<details><summary>{e(q)}</summary><p>{e(a)}</p></details>" for q, a in faq
    )
    return f'<section class="faq"><h2>{e(heading)}</h2>{rows}</section>'


def layout(*, path: str, title: str, description: str, body: str,
           trail: list[tuple[str, str]] | None = None,
           ld: list[dict] | None = None,
           priority: str = "0.6", nav_current: str = "",
           canonical: str | None = None, head_extra: str = "") -> str:
    """One document. `title` is the <title>; the H1 lives inside `body`.

    `canonical` overrides the self-referential canonical. It is used only by the mirrored legal
    pages, whose authoritative copy lives on legal.neuera.app.
    """
    url = C.SITE + path
    canon = canonical or url
    blocks = list(ld or [])
    cl = crumb_ld(trail or [])
    if cl:
        blocks.append(cl)
    ld_tags = "".join(
        f'<script type="application/ld+json">{json.dumps(b, ensure_ascii=False)}</script>'
        for b in blocks
    )
    current_attr = ' aria-current="page"'
    links = {
        u: '<a href="{}"{}>{}</a>'.format(e(u), current_attr if u == nav_current else "", e(t))
        for u, t in NAV
    }
    # The one button in the header: the dealer, except on the dealer itself.
    head_btn = (C.PLAY, "Play online") if path.startswith("/tools/") else (DEALER, "Deal roles")
    menu_links = "".join(links.values())
    # On a wide screen that button sits right beside the links, so they do not repeat it.
    nav_links = "".join(a for u, a in links.items() if u != head_btn[0])

    PAGES.append({"path": path, "priority": priority})

    return f"""<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>{e(title)}</title>
<meta name="description" content="{e(description)}">
<link rel="canonical" href="{e(canon)}">
<meta name="theme-color" content="#0b0d14">
<link rel="icon" href="/favicon.ico" sizes="any">
<link rel="icon" type="image/png" sizes="48x48" href="/assets/favicon-48.png">
<link rel="icon" type="image/png" sizes="96x96" href="/assets/favicon-96.png">
<link rel="icon" type="image/png" sizes="32x32" href="/assets/favicon.png">
<link rel="icon" type="image/png" sizes="192x192" href="/assets/icon-192.png">
<link rel="apple-touch-icon" href="/assets/apple-touch-icon.png">
<meta property="og:type" content="website">
<meta property="og:site_name" content="{e(C.NAME)}">
<meta property="og:title" content="{e(title)}">
<meta property="og:description" content="{e(description)}">
<meta property="og:url" content="{e(canon)}">
<meta property="og:image" content="{C.SITE}/assets/og-image.png">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:image" content="{C.SITE}/assets/og-image.png">
<link rel="stylesheet" href="/assets/fonts.css">
<link rel="stylesheet" href="/assets/site.css">
{ld_tags}{head_extra}</head>
<body>
<a class="skip" href="#main">Skip to content</a>
<header class="site-head">
  <div class="bar">
    <a class="brand" href="/" aria-label="{e(C.NAME)} home">
      <img src="/assets/favicon-48.png" srcset="/assets/favicon-48.png 1x, /assets/favicon-96.png 2x"
        alt="" width="34" height="34">
      <span>{e(C.NAME)}</span>
    </a>
    <nav class="site-nav" aria-label="Main">{nav_links}</nav>
    <details class="menu"><summary>Menu</summary>
      <nav class="menu-nav" aria-label="Main">{menu_links}</nav></details>
    <a class="btn btn-primary btn-sm" href="{e(head_btn[0])}">{e(head_btn[1])}</a>
  </div>
</header>
<main id="main">
{crumbs(trail or [])}
{body}
</main>
<footer class="site-foot">
  <div class="foot-grid">
    <div>
      <p class="foot-brand">{e(C.NAME)}</p>
      <p class="foot-note">Deal Mafia roles in secret at your own table, or play online with voice
      built in. Free, and nothing to install.</p>
      <a class="btn btn-primary" href="{DEALER}">Deal roles</a>
    </div>
    <div>
      <p class="foot-h">Learn</p>
      <a href="/how-to-play/">How to play</a>
      <a href="/roles/">Every role</a>
      <a href="/setups/">Setups by player count</a>
      <a href="/narrator-script/">Narrator script</a>
      <a href="/glossary/">Glossary</a>
    </div>
    <div>
      <p class="foot-h">Play</p>
      <a href="{DEALER}">Role generator</a>
      <a href="/tools/werewolf-role-generator/">Werewolf roles</a>
      <a href="/printable-cards/">Printable cards</a>
      <a href="{C.PLAY}">Play online</a>
      <a href="/game-nights/">Game nights</a>
      <a href="/vs/epicmafia/">If you played EpicMafia</a>
      <a href="/vs/town-of-salem/">If you played Town of Salem</a>
    </div>
    <div>
      <p class="foot-h">Legal</p>
      <a href="/about/">About</a>
      <a href="/privacy/">Privacy Policy</a>
      <a href="/terms/">Terms of Use</a>
      <a href="https://legal.neuera.app/rpsmafia/">Version history</a>
    </div>
  </div>
  <p class="copyright">© 2026 NeuEra Apps LLC · <a href="{C.PLAY}">play.rpsociety.app</a></p>
</footer>
</body>
</html>
"""


# ==============================================================================================
# Stylesheet
# ==============================================================================================

CSS = """/* Generated by site/build.py — do not edit. */
:root{
  --ground:#0b0d14; --raised:#121623; --raised-2:#1a1f30;
  --ink:#f2efe6; --ink-dim:#a09b8e; --ink-faint:#8f8a7d;
  --accent:#e0a458; --accent-soft:rgba(224,164,88,.13); --on-accent:#1a1206;
  --mafia:#e8736c; --mafia-soft:rgba(232,115,108,.13);
  --town:#5fb0c4; --town-soft:rgba(95,176,196,.13);
  --indie:#e0873a; --indie-soft:rgba(224,135,58,.13);
  --line:rgba(242,239,230,.12); --line-soft:rgba(242,239,230,.06);
  /* Fonts are self-hosted from /assets/fonts. Loading them from Google's CDN sends every
     visitor's IP address to Google, a transfer we would then have to disclose;
     self-hosting removes the question and one round trip with it. */
  --serif:"Cormorant Garamond",Georgia,"Times New Roman",serif;
  --sans:Inter,system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;
  --measure:66ch; --pad:clamp(20px,5vw,32px);
}
@media (prefers-color-scheme:light){
  :root:not([data-theme="dark"]){
    --ground:#f7f4ec; --raised:#fffdf7; --raised-2:#efeade;
    --ink:#15171f; --ink-dim:#585449; --ink-faint:#66614f;
    --accent:#8a5a11; --accent-soft:rgba(138,90,17,.10); --on-accent:#fffdf7;
    --mafia:#a8322c; --mafia-soft:rgba(168,50,44,.09);
    --town:#1c6070; --town-soft:rgba(28,96,112,.09);
    --indie:#9a4a0c; --indie-soft:rgba(154,74,12,.09);
    --line:rgba(21,23,31,.15); --line-soft:rgba(21,23,31,.07);
  }
}
:root[data-theme="light"]{
  --ground:#f7f4ec; --raised:#fffdf7; --raised-2:#efeade;
  --ink:#15171f; --ink-dim:#585449; --ink-faint:#66614f;
  --accent:#8a5a11; --accent-soft:rgba(138,90,17,.10); --on-accent:#fffdf7;
  --mafia:#a8322c; --mafia-soft:rgba(168,50,44,.09);
  --town:#1c6070; --town-soft:rgba(28,96,112,.09);
  --indie:#9a4a0c; --indie-soft:rgba(154,74,12,.09);
  --line:rgba(21,23,31,.15); --line-soft:rgba(21,23,31,.07);
}
*{box-sizing:border-box}
html{scroll-behavior:smooth}
body{margin:0;background:var(--ground);color:var(--ink);font-family:var(--sans);
  font-size:1rem;line-height:1.62;-webkit-font-smoothing:antialiased}
.skip{position:absolute;left:-9999px;top:0;background:var(--accent);color:var(--ground);
  padding:10px 16px;z-index:10}
.skip:focus{left:8px;top:8px}
a{color:var(--accent);text-decoration:none}
a:hover{text-decoration:underline}
a:focus-visible{outline:2px solid var(--accent);outline-offset:3px;border-radius:2px}
img{max-width:100%;height:auto}

/* head */
.site-head{border-bottom:1px solid var(--line);position:sticky;top:0;z-index:5;
  background:color-mix(in srgb,var(--ground) 92%,transparent);backdrop-filter:blur(8px)}
.bar{max-width:1080px;margin:0 auto;padding:14px var(--pad);display:flex;align-items:center;gap:10px 18px;
  flex-wrap:wrap}
.brand{display:flex;align-items:center;gap:10px;color:var(--ink);flex:none}
.brand:hover{text-decoration:none}
.brand span{font-family:var(--serif);font-weight:700;font-size:1.25rem;letter-spacing:.01em}
.site-nav{display:flex;gap:20px;margin-left:auto;flex-wrap:wrap}
.site-nav a{color:var(--ink-dim);font-size:0.875rem;font-weight:500}
.site-nav a:hover,.site-nav a[aria-current="page"]{color:var(--ink);text-decoration:none}
.site-nav a[aria-current="page"]{border-bottom:1.5px solid var(--accent)}
/* Phones: the five links move into a menu that needs no script (a <details>). */
.menu{display:none;margin-left:auto}
.menu summary{list-style:none;cursor:pointer;display:flex;align-items:center;gap:7px;min-height:40px;
  padding:0 12px;border:1px solid var(--line);border-radius:8px;color:var(--ink);font-size:0.875rem;
  font-weight:600}
.menu summary::-webkit-details-marker{display:none}
.menu summary::before{content:"";width:14px;height:10px;flex:none;
  background:linear-gradient(currentColor 0 0) top/100% 2px no-repeat,
    linear-gradient(currentColor 0 0) center/100% 2px no-repeat,
    linear-gradient(currentColor 0 0) bottom/100% 2px no-repeat}
.menu[open] summary{border-color:var(--accent)}
.menu summary:focus-visible{outline:2px solid var(--accent);outline-offset:3px}
.menu-nav{position:absolute;left:0;right:0;top:100%;background:var(--raised);
  border-bottom:1px solid var(--line);padding:6px var(--pad) 14px;display:grid}
.menu-nav a{color:var(--ink);font-size:1rem;padding:12px 0;border-bottom:1px solid var(--line-soft)}
.menu-nav a:last-child{border-bottom:0}
.menu-nav a[aria-current="page"]{color:var(--accent)}
@media(max-width:900px){.site-nav{display:none}.menu{display:block}.bar{gap:10px 12px}}

/* main */
main{max-width:1080px;margin:0 auto;padding:0 var(--pad);overflow-wrap:break-word}
.crumbs{font-size:0.8125rem;color:var(--ink-faint);padding:22px 0 0}
.crumbs a{color:var(--ink-faint)}
.crumbs span[aria-hidden]{opacity:.5;margin:0 4px}
section{padding:clamp(26px,3.4vw,40px) 0}
section+section{border-top:1px solid var(--line-soft)}
h1{font-family:var(--serif);font-weight:700;font-size:clamp(2.125rem,6vw,3.5rem);line-height:1.04;
  letter-spacing:-.015em;margin:0 0 18px;text-wrap:balance;max-width:18ch}
h2{font-family:var(--serif);font-weight:700;font-size:clamp(1.5625rem,3.4vw,2.125rem);line-height:1.14;
  margin:0 0 14px;text-wrap:balance}
h3{font-size:1.0625rem;font-weight:650;margin:30px 0 8px}
p{max-width:var(--measure);margin:0 0 16px}
.lede{font-size:clamp(1.0625rem,2.1vw,1.25rem);line-height:1.55;color:var(--ink-dim);max-width:60ch;
  margin:0 0 28px}
ul,ol{max-width:var(--measure);padding-left:20px}
li{margin-bottom:8px}
li::marker{color:var(--ink-faint)}
.eyebrow{font-size:0.6875rem;letter-spacing:.2em;text-transform:uppercase;color:var(--accent);
  font-weight:600;margin:0 0 14px}

/* hero */
.hero{padding-top:clamp(34px,6vw,62px)}
.hero-crest{width:74px;height:74px;margin-bottom:22px}
.actions{display:flex;flex-wrap:wrap;gap:12px;align-items:center;margin:0 0 14px}
.btn{display:inline-block;padding:13px 22px;border-radius:8px;font-weight:600;font-size:0.9375rem;
  border:1px solid transparent;background:none;font-family:inherit;cursor:pointer;
  line-height:1.2;text-align:center}
.btn:hover{text-decoration:none}
.btn-primary{background:var(--accent);color:var(--on-accent)}
.btn-primary:hover{filter:brightness(1.08)}
.btn-ghost{border-color:var(--line);color:var(--ink)}
.btn-ghost:hover{border-color:var(--ink-dim)}
.btn-sm{padding:8px 15px;font-size:0.875rem;flex:none}
.note{font-size:0.8438rem;color:var(--ink-faint);max-width:var(--measure)}
/* A link inside running text must not differ from it by colour alone: in the dark theme the
   accent and the body text are both light. */
main p a:not(.btn),main li:not(.card)>a,main li>strong>a,main dd a,.copyright a{
  text-decoration:underline;text-decoration-thickness:1px;text-underline-offset:2px}

.sr{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}

/* a row of table sizes */
.sizes{display:flex;flex-wrap:wrap;gap:10px;margin:0 0 26px}
.sizes a{min-width:52px;padding:12px 10px;border:1px solid var(--line);border-radius:10px;background:var(--raised);
  color:var(--ink);font-weight:650;font-size:1.0625rem;line-height:1.2;text-align:center}
.sizes a:hover{border-color:var(--accent);text-decoration:none}

/* cards */
.grid{display:grid;gap:16px;grid-template-columns:repeat(auto-fit,minmax(min(238px,100%),1fr));
  max-width:none;padding:0;list-style:none;margin:0}
/* Must follow .grid: same specificity, so the later rule wins. Five town cards in a
   four-wide grid left one alone in its own row; a wider minimum makes both role grids
   three across, reading 3 / 3+2. */
.roles-grid{grid-template-columns:repeat(auto-fit,minmax(min(290px,100%),1fr))}
.card{background:var(--raised);border:1px solid var(--line);border-radius:9px;padding:20px 22px;
  margin:0}
.card h3{margin:0 0 7px;font-size:1rem}
.card p{font-size:0.875rem;color:var(--ink-dim);margin:0;max-width:none}
a.card{color:inherit;display:block}
a.card:hover{border-color:var(--accent);text-decoration:none}
a.card h3{color:var(--accent)}

/* role + setup indexes */
.role-team{font-size:0.6562rem;letter-spacing:.12em;text-transform:uppercase;font-weight:600;
  padding:3px 8px;border-radius:3px;display:inline-block;margin-bottom:10px}
.team-mafia{background:var(--mafia-soft);color:var(--mafia)}
.team-town{background:var(--town-soft);color:var(--town)}

/* fact list */
.facts{display:grid;gap:0;margin:0 0 8px;max-width:var(--measure);padding:0;list-style:none}
.facts>div{display:grid;grid-template-columns:minmax(96px,150px) 1fr;gap:18px;padding:14px 0;
  border-bottom:1px solid var(--line-soft)}
.facts dt{font-size:0.6875rem;letter-spacing:.12em;text-transform:uppercase;color:var(--ink-faint);
  font-weight:600;padding-top:3px}
.facts dd{margin:0}
@media(max-width:560px){.facts>div{grid-template-columns:1fr;gap:4px}}

/* tables */
.scroller{overflow-x:auto;border:1px solid var(--line);border-radius:8px;margin:22px 0}
table{border-collapse:collapse;width:100%;font-size:0.875rem}
th{text-align:left;font-size:0.6562rem;letter-spacing:.12em;text-transform:uppercase;
  color:var(--ink-faint);font-weight:600;padding:12px 15px;background:var(--raised);
  border-bottom:1px solid var(--line);white-space:nowrap}
td{padding:12px 15px;border-bottom:1px solid var(--line-soft);vertical-align:top}
tr:last-child td{border-bottom:none}
td.num{font-variant-numeric:tabular-nums;font-weight:600}
@media(max-width:560px){
  th,td{padding:11px 12px}
  /* A table too wide for a phone becomes one block per row, each value under its own label. */
  .stack,.stack tbody,.stack tr,.stack td{display:block}
  .stack thead{position:absolute;left:-9999px}
  .stack tr{padding:12px 15px;border-bottom:1px solid var(--line)}
  .stack tr:last-child{border-bottom:0}
  .stack td{border:0;padding:3px 0;display:grid;grid-template-columns:8.5rem 1fr;gap:10px}
  .stack td::before{content:attr(data-th);color:var(--ink-faint);font-weight:400}
  .stack td:first-child{display:block;font-size:1rem}
  .stack td:first-child::before{content:none}
}

/* callout */
.callout{border-left:3px solid var(--accent);background:var(--accent-soft);padding:18px 22px;
  margin:24px 0;max-width:var(--measure)}
.callout p:last-child{margin-bottom:0}

/* faq */
.faq details{border-bottom:1px solid var(--line-soft);max-width:var(--measure)}
.faq summary{cursor:pointer;padding:15px 0;font-weight:600;font-size:0.9688rem;list-style:none}
.faq summary::-webkit-details-marker{display:none}
.faq summary::before{content:"+";color:var(--accent);margin-right:11px;font-weight:400}
.faq details[open] summary::before{content:"–"}
.faq details p{padding:0 0 15px 24px;color:var(--ink-dim);margin:0}

/* glossary */
.gloss{max-width:var(--measure);padding:0;margin:24px 0}
.gloss>div{padding:13px 0;border-bottom:1px solid var(--line-soft)}
.gloss dt{font-weight:650;margin-bottom:3px}
.gloss dd{margin:0;color:var(--ink-dim);font-size:0.9375rem}

/* generator tool */
.tool{background:var(--raised);border:1px solid var(--line);border-radius:10px;padding:24px;
  margin:24px 0;max-width:640px}
.tool label{display:block;font-size:0.75rem;letter-spacing:.1em;text-transform:uppercase;
  color:var(--ink-faint);font-weight:600;margin-bottom:8px}
.tool input,.tool select{width:100%;background:var(--ground);color:var(--ink);
  border:1px solid var(--line);border-radius:7px;padding:11px 13px;font:inherit;font-size:0.9375rem}
.tool .row{display:flex;gap:14px;flex-wrap:wrap;margin-bottom:16px}
.tool .row>*{flex:1 1 180px}
#gen-out{margin-top:20px}
.deal{display:grid;gap:8px;grid-template-columns:repeat(auto-fill,minmax(190px,1fr));
  list-style:none;padding:0;margin:0}
.deal li{background:var(--ground);border:1px solid var(--line);border-radius:7px;
  padding:11px 14px;display:flex;justify-content:space-between;gap:10px;align-items:baseline;
  margin:0;font-size:0.875rem}
.deal .r{font-weight:650}
.deal .r.mafia{color:var(--mafia)}
.deal .r.town{color:var(--town)}

/* mirrored legal documents — the hub's markup, restyled to this site */
.legal .legal-document{max-width:var(--measure)}
.legal .document-header{border-bottom:1px solid var(--line);padding-bottom:18px;margin-bottom:26px}
.legal .document-header h2{font-size:1.0625rem;font-family:var(--sans);font-weight:650;margin-bottom:8px;color:var(--ink-dim)}
.legal .document-meta{display:flex;flex-wrap:wrap;gap:8px 20px;font-size:0.8125rem;color:var(--ink-faint)}
.legal .table-of-contents{background:var(--raised);border:1px solid var(--line);border-radius:8px;
  padding:20px 24px;margin:0 0 34px}
.legal .table-of-contents h3{margin:0 0 12px;font-size:0.75rem;letter-spacing:.13em;
  text-transform:uppercase;color:var(--ink-faint)}
.legal .table-of-contents ol{margin:0;padding-left:20px;font-size:0.9062rem}
.legal .table-of-contents li{margin-bottom:6px}
.legal section{padding:0;border:0;margin:0 0 30px}
.legal section h3{font-size:1.1875rem;font-family:var(--serif);font-weight:700;margin:0 0 10px}
.legal section h4{font-size:0.9375rem;margin:20px 0 6px}
.legal p{margin-bottom:14px}
.legal ul{margin-bottom:16px}
.legal .note{margin-top:40px;padding-top:20px;border-top:1px solid var(--line)}

/* foot */
.site-foot{border-top:1px solid var(--line);margin-top:60px;padding:44px var(--pad) 30px;
  background:var(--raised)}
.foot-grid{max-width:1080px;margin:0 auto;display:grid;gap:32px;
  grid-template-columns:minmax(240px,1.4fr) repeat(auto-fit,minmax(150px,1fr))}
/* Those track minimums total 240 + 3x150 = 690px, which a grid will not shrink below — so on a
   phone the footer pushed the whole document wider than the viewport and every page scrolled
   sideways. Stack it instead. */
@media(max-width:720px){
  .foot-grid{grid-template-columns:1fr;gap:26px}
}
.foot-grid a{display:block;color:var(--ink-dim);font-size:0.9062rem;margin-bottom:9px}
.foot-grid a.btn{display:inline-block;color:var(--on-accent);margin-top:6px}
.foot-brand{font-family:var(--serif);font-size:1.3125rem;font-weight:700;margin:0 0 8px}
.foot-note{font-size:0.875rem;color:var(--ink-dim);margin:0 0 4px;max-width:36ch}
.foot-h{font-size:0.6875rem;letter-spacing:.14em;text-transform:uppercase;color:var(--ink-faint);
  font-weight:600;margin:0 0 13px}
.copyright{max-width:1080px;margin:36px auto 0;padding-top:22px;border-top:1px solid var(--line-soft);
  font-size:0.8125rem;color:var(--ink-faint)}
@media(prefers-reduced-motion:reduce){html{scroll-behavior:auto}*{transition:none!important}}
/* ── role generator — theme-aware via the site's own tokens ───────────────────────────── */
.rt{max-width:520px;margin:0 auto;font-size:0.9375rem;scroll-margin-top:84px}
/* Reserve roughly the first screen of the tool, so it does not push the page down as it loads. */
#tool{min-height:480px}
@media(max-width:480px){#tool{min-height:600px}}
.rt .rt-stage{display:flex;justify-content:space-between;align-items:center;margin-bottom:14px;gap:10px}
.rt .rt-step{font-size:0.6875rem;letter-spacing:.14em;text-transform:uppercase;color:var(--ink-faint);font-weight:700}
.rt .rt-label{font-size:0.6875rem;letter-spacing:.13em;text-transform:uppercase;color:var(--ink-faint);
  font-weight:700;margin:18px 0 8px 2px}
.rt .rt-hint{font-size:0.8438rem;color:var(--ink-dim);line-height:1.5;margin:8px 0}
.rt .rt-link{background:none;border:0;padding:6px 2px;color:var(--ink-dim);text-decoration:underline;
  text-underline-offset:3px;cursor:pointer;font:inherit;font-size:0.8438rem}
.rt .rt-alt{text-align:center;margin:10px 0 0}
.rt .rt-stepper{display:flex;flex-wrap:wrap;align-items:center;gap:14px;border:1px solid var(--line);border-radius:12px;
  padding:10px 14px;background:var(--raised)}
.rt .rt-stepper>div{display:flex;flex-direction:column;align-items:center;min-width:64px}
.rt .rt-stepper small{font-size:0.6562rem;letter-spacing:.12em;text-transform:uppercase;color:var(--ink-faint);font-weight:700}
.rt .rt-stepper b{font-size:1.625rem;line-height:1.1}
.rt .rt-stepper button,.rt .rt-count button{width:40px;height:40px;border-radius:50%;border:1px solid var(--line);
  background:var(--raised-2);color:var(--ink);font-size:1.25rem;font-weight:700;cursor:pointer}
.rt .rt-range{margin-left:auto;font-size:0.75rem;color:var(--ink-faint)}
.rt .rt-chips{display:flex;flex-wrap:wrap;gap:8px}
/* 16px, here and in the role editor: iPhones zoom the page in on any smaller text box. */
.rt .rt-chip input{width:132px;padding:9px 12px;border-radius:99px;border:1px solid var(--line);
  background:var(--raised);color:var(--ink);font:inherit;font-size:max(1rem,16px)}
.rt .rt-comp{display:flex;flex-wrap:wrap;gap:6px}
.rt .rt-pill{font-size:0.6875rem;padding:4px 9px;border-radius:6px;font-weight:700;color:#fff;white-space:nowrap}
.rt .rt-warn{list-style:none;margin:12px 0 0;padding:0;display:grid;gap:6px}
.rt .rt-warn li{font-size:0.8125rem;line-height:1.45;padding:8px 11px;border-radius:9px;border:1px solid var(--line);
  color:var(--ink-dim);background:var(--raised)}
.rt .rt-warn li.ok{color:var(--town);border-color:var(--town);background:var(--town-soft)}
.rt .rt-warn li.warn{color:var(--accent);border-color:var(--accent);background:var(--accent-soft)}
.rt .rt-warn li.error{color:var(--mafia);border-color:var(--mafia);background:var(--mafia-soft)}
.rt .rt-note{display:flex;flex-wrap:wrap;gap:2px 10px;align-items:center;font-size:0.8438rem;padding:9px 12px;
  margin:0 0 12px;border-radius:9px;background:var(--accent-soft);color:var(--ink)}
.rt .rt-games{grid-template-columns:repeat(2,minmax(0,1fr));margin-bottom:12px}
.rt .rt-toggle{margin-top:14px;width:100%}
.rt .rt-roles{display:grid;gap:8px;margin-top:12px}
.rt .rt-role{display:flex;align-items:center;gap:11px;padding:10px 12px;border:1px solid var(--line);
  border-radius:11px;background:var(--raised)}
.rt .rt-swatch{width:34px;height:34px;border-radius:9px;display:grid;place-items:center;font-size:1rem;flex:none}
/* On a very narrow screen (or at a large text size) the counter drops under the role's name. */
.rt .rt-role{flex-wrap:wrap}
.rt .rt-role-t{flex:1 1 8rem;min-width:0}
.rt .rt-role-t b{display:block;font-size:0.875rem}
.rt .rt-role-t b em{font-style:normal;font-size:0.625rem;letter-spacing:.1em;text-transform:uppercase;
  color:var(--accent);margin-left:6px}
.rt .rt-role-t small{display:block;font-size:0.75rem;color:var(--ink-dim);line-height:1.4}
.rt .rt-count{display:flex;align-items:center;gap:8px}
.rt .rt-count b{min-width:20px;text-align:center;font-size:1.0625rem}
.rt .rt-count button{width:34px;height:34px;font-size:1.0625rem}
.rt .rt-presets{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-top:12px;font-size:0.75rem;color:var(--ink-faint)}
.rt .rt-side{display:inline-block;font-size:0.625rem;letter-spacing:.1em;text-transform:uppercase;font-weight:700;
  padding:2px 7px;border-radius:5px;margin:3px 0 2px}
.rt .rt-side-town{color:var(--town);background:var(--town-soft)}
.rt .rt-side-mafia{color:var(--mafia);background:var(--mafia-soft)}
.rt .rt-side-independent{color:var(--indie);background:var(--indie-soft)}
.rt .rt-role-c{display:flex;flex-direction:column;align-items:center;gap:2px}
.rt .rt-editlink{font-size:0.7812rem;padding:2px}
.rt .rt-role-open{display:block;border-color:var(--accent)}
.rt .rt-add{width:100%;border-style:dashed}
.rt .rt-edit{display:grid;gap:12px}
.rt .rt-f{display:grid;gap:5px;min-width:0}
.rt .rt-f>span{font-size:0.6875rem;letter-spacing:.12em;text-transform:uppercase;color:var(--ink-faint);font-weight:700}
.rt .rt-f input,.rt .rt-f textarea{width:100%;box-sizing:border-box;padding:9px 11px;border-radius:9px;border:1px solid var(--line);
  background:var(--raised-2);color:var(--ink);font:inherit;font-size:max(1rem,16px)}
.rt .rt-f textarea{resize:vertical;min-height:70px}
.rt .rt-f input[aria-invalid="true"]{border-color:var(--mafia)}
.rt .rt-f-row{display:grid;grid-template-columns:84px 1fr;gap:12px;align-items:start}
.rt .rt-f-icon input{text-align:center;font-size:1.125rem}
.rt .rt-dots-pick{display:flex;flex-wrap:wrap;gap:7px}
.rt .rt-dot{width:28px;height:28px;border-radius:50%;border:2px solid transparent;cursor:pointer;padding:0}
.rt .rt-dot.on{border-color:var(--ink);box-shadow:0 0 0 2px var(--raised)}
.rt .rt-segs{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:6px}
.rt .rt-seg{padding:9px 6px;border-radius:9px;border:1px solid var(--line);background:var(--raised-2);color:var(--ink-dim);
  font:inherit;font-size:0.8438rem;font-weight:600;cursor:pointer}
.rt .rt-seg.on{border-color:var(--accent);color:var(--ink);background:var(--accent-soft)}
.rt .rt-check{display:flex;align-items:center;gap:9px;font-size:0.9062rem}
.rt .rt-check input{width:18px;height:18px}
.rt .rt-danger{color:var(--mafia)}
.rt .rt-card-team.rt-side-town,.rt .rt-card-team.rt-side-mafia,.rt .rt-card-team.rt-side-independent{background:none;padding:0}
.rt .rt-main{margin-top:20px}
.rt .rt-main .btn{width:100%}
.rt .rt-big{padding:16px;font-size:1rem}
.rt .btn[disabled]{opacity:.45;cursor:not-allowed}
.rt .rt-dots{display:flex;gap:5px;justify-content:center;margin:4px 0 14px}
.rt .rt-dots i{width:6px;height:6px;border-radius:50%;background:var(--line)}
.rt .rt-dots i.on{background:var(--accent);width:16px;border-radius:3px}
.rt .rt-dots i.done{background:var(--town)}
.rt .rt-cover{border-radius:18px;border:1px dashed var(--line);background:var(--raised-2);min-height:300px;display:flex;
  flex-direction:column;align-items:center;justify-content:center;text-align:center;padding:28px 20px;gap:10px}
.rt .rt-cover .rt-hint{max-width:26ch}
/* The code is as big as the phone allows: the wider it is, the easier it scans. */
.rt .rt-code{min-height:0;padding:14px 6px 6px;gap:6px}
.rt .rt-code .rt-hint{margin:0 0 4px}
.rt .rt-qr{width:min(100%,360px);height:auto;border-radius:10px;display:block}
.rt,.rt .btn{overflow-wrap:anywhere}
.rt .btn{max-width:100%}
.rt .rt-list li>span{min-width:0}
.rt .rt-list .rt-pill{white-space:normal}
.rt .rt-who{font-size:1.875rem;font-weight:800;letter-spacing:-.01em;line-height:1.1}
.rt .rt-card{border-radius:18px;border:1px solid;min-height:300px;display:flex;flex-direction:column;
  align-items:center;justify-content:center;text-align:center;padding:26px 20px;gap:8px}
.rt .rt-card-ic{width:64px;height:64px;border-radius:50%;display:grid;place-items:center;font-size:1.875rem;margin-bottom:4px}
.rt .rt-card-nm{font-size:1.75rem;font-weight:800;letter-spacing:-.01em}
.rt .rt-card-ds{font-size:0.875rem;color:var(--ink-dim);line-height:1.45;max-width:30ch}
.rt .rt-card-team{font-size:0.6875rem;letter-spacing:.14em;text-transform:uppercase;font-weight:700;margin-top:8px}
.rt .rt-mates{font-size:0.8438rem;background:var(--raised);border:1px solid var(--line);padding:9px 13px;border-radius:9px;margin-top:8px}
.rt .rt-hold{touch-action:manipulation;-webkit-user-select:none;user-select:none;-webkit-touch-callout:none}
.rt .rt-hold.holding{filter:brightness(.8)}
.rt .rt-two .btn{flex:1 1 9rem;width:auto}
.rt .rt-list{list-style:none;margin:0;padding:0;display:grid;gap:6px}
.rt .rt-list li{display:flex;justify-content:space-between;align-items:center;padding:9px 12px;
  border:1px solid var(--line);border-radius:10px;background:var(--raised);font-size:0.875rem}
/* the host's sheet */
.rt .rt-now{border:1px solid var(--line);border-radius:14px;background:var(--raised-2);padding:16px}
.rt .rt-now .rt-label{margin:0 0 8px}
.rt .rt-now .actions{margin:14px 0 0}
.rt .rt-say{font-size:1.1875rem;line-height:1.4;font-weight:600;margin:0 0 10px}
.rt .rt-warnline{color:var(--accent)}
.rt .rt-list li.x>span:first-child bdi,.rt .rt-now .x bdi{opacity:.75;text-decoration:line-through}
.rt .rt-clock{font-size:3.25rem;font-weight:800;line-height:1.1;text-align:center;font-variant-numeric:tabular-nums;margin:4px 0 12px}
.rt .rt-mins{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:6px}
.rt .rt-dead{min-width:58px;min-height:36px;padding:6px 10px;border-radius:8px;border:1px solid var(--town);background:var(--town-soft);
  color:var(--town);font:inherit;font-size:0.8125rem;font-weight:700;cursor:pointer}
.rt .rt-dead[aria-pressed="true"]{border-color:var(--mafia);background:var(--mafia-soft);color:var(--mafia)}
.rt .rt-list-r{display:flex;flex-wrap:wrap;align-items:center;justify-content:flex-end;gap:4px 12px}
/* printed cards: nine to a page, on A4 and on Letter */
#print{max-width:none}
#print>.no-print{max-width:520px}
.pc-sheet{display:flex;flex-wrap:wrap;margin-top:24px}
.pc{width:60mm;height:84mm;padding:6mm 5mm;border:1px dashed #999;border-top:3mm solid;background:#fff;color:#111;
  display:flex;flex-direction:column;align-items:center;text-align:center;gap:2mm;overflow:hidden;break-inside:avoid}
.pc-ic{font-size:26pt;line-height:1.2}
.pc-nm{font-size:15pt;font-weight:800;line-height:1.15}
.pc-sd{font-size:8pt;letter-spacing:.14em;text-transform:uppercase;font-weight:700;color:#555}
.pc-tx{font-size:8.5pt;line-height:1.35;color:#222;margin-top:1mm}
@media(max-width:560px){.pc-sheet{zoom:.72}}
@media print{
  @page{margin:10mm}
  .site-head,.site-foot,.crumbs,.no-print,.actions,.skip{display:none!important}
  body{background:#fff;color:#111}
  main{max-width:none;padding:0}
  section{padding:0 0 6mm;border:0!important}
  section:has(#print){padding:0}
  main p,main li,.lede,.say{color:#111!important}
  .pc-sheet{zoom:1;margin:0}
  .pc{-webkit-print-color-adjust:exact;print-color-adjust:exact}
}
/* the narrator script */
.say{border-left:3px solid var(--accent);padding:2px 0 2px 16px;font-size:1.125rem;font-weight:600;line-height:1.45;break-inside:avoid}
.steps{padding-left:20px}
.steps li{margin-bottom:10px}
@media(max-width:480px){.rt .rt-who{font-size:1.625rem}.rt .rt-chip input{width:100%}
  .rt .rt-chips{display:grid;grid-template-columns:1fr 1fr}}
"""


# ==============================================================================================
# Pages
# ==============================================================================================

def deal_sizes() -> str:
    """One tap from "there are eight of us" to the dealer set for eight."""
    return '<div class="sizes">' + "".join(
        f'<a href="{DEALER}?players={s["n"]}" aria-label="Deal for {s["n"]} players">{s["n"]}</a>'
        for s in C.SETUPS) + "</div>"


def build_home() -> None:
    body = f"""
<section class="hero">
  <img class="hero-crest" src="/assets/favicon-96.png"
    srcset="/assets/favicon-96.png 1x, /assets/icon-192.png 2x" alt="" width="74" height="74">
  <p class="eyebrow">Free · No sign-in · 3–30 players</p>
  <h1>Deal Mafia roles in secret.</h1>
  <p class="lede">Everyone in one room? Put the paper cards away. Pass one phone round, or let each
  player scan their own card. Everyone sees only their own role, and the mafia see their team.</p>
  <div class="actions">
    <a class="btn btn-primary" href="{DEALER}">Deal roles</a>
    <a class="btn btn-ghost" href="{C.PLAY}">Play online instead</a>
  </div>
  <p class="note">With the game's own roles or yours. Nothing to buy and nothing to install.</p>
</section>

<section>
  <h2>How many are playing?</h2>
  <p>Pick a number, not counting whoever runs the game, and start from a balanced deal for that
  size.</p>
  {deal_sizes()}
  <ul class="grid">
    <li class="card"><h3>Secret by design</h3>
      <p>One card at a time, and each one hides itself. The whole deal waits for the narrator at
      the end.</p></li>
    <li class="card"><h3>One phone, or everyone's</h3>
      <p>Pass a single phone with no signal at all, or show each player a code that opens their card
      on their own phone.</p></li>
    <li class="card"><h3>Your own roles</h3>
      <p>Rename a role, rewrite its card, or add a Jester or a pair of Lovers. In any
      language.</p></li>
    <li class="card"><h3>Remembers your group</h3>
      <p>Names and roles are kept on your phone for next time. We never receive them.</p></li>
  </ul>
</section>

<section>
  <h2>Not in the same room? Play online.</h2>
  <p>The online game is Mafia with voice built in, for five to twelve players. The server deals the
  roles, runs the night, decides who may speak and when, and tells each player only what they are
  entitled to know. Nobody sits out to narrate, and there is no separate call to set up.</p>
  <p>Open a table, share its four-character code, and your group is in, on a phone or a computer.
  You need to be 13 or over: the game asks once, and does not keep the date.</p>
  <div class="actions">
    <a class="btn btn-primary" href="{C.PLAY}">Play online</a>
    <a class="btn btn-ghost" href="/how-to-play/">Learn the rules</a>
  </div>
  <p class="note"><strong>Early access.</strong> The online game is playable and real, but
  unfinished: things change, and a scheduled night does not always fill.</p>
</section>

<section>
  <h2>No group? Join a game night.</h2>
  <p>The hardest part of Mafia has always been getting eight people free at the same time. Game
  nights are the online answer: reserve a seat at a scheduled table, turn up, and the server matches you into a
  full game with other people who did the same. In English there is one every evening at 8 PM US
  Central time. Game nights are for players 18 and over.</p>
  <p><a href="/game-nights/">How game nights work</a></p>
</section>

<section>
  <h2>Learn the game</h2>
  <ul class="grid">
    <li class="card"><a class="card" href="/how-to-play/" style="border:0;padding:0;background:none">
      <h3>How to play</h3><p>The complete rules, from the first night to the win condition.</p></a></li>
    <li class="card"><a class="card" href="/roles/" style="border:0;padding:0;background:none">
      <h3>Every role</h3><p>What each one does at night, and the thing people get wrong about it.</p></a></li>
    <li class="card"><a class="card" href="/setups/" style="border:0;padding:0;background:none">
      <h3>Setups by player count</h3><p>Exactly which roles are dealt at five players, or twelve.</p></a></li>
  </ul>
</section>

{faq_html(C.FAQ_HOME)}
"""
    game_ld = {
        "@context": "https://schema.org",
        "@type": "VideoGame",
        "name": C.NAME,
        "url": C.SITE,
        "description": "Free online Mafia with voice chat built in. Five to twelve players, in the "
                       "browser, no download.",
        "genre": ["Social deduction", "Party game"],
        "playMode": "MultiPlayer",
        "numberOfPlayers": {"@type": "QuantitativeValue", "minValue": 5, "maxValue": 12},
        "gamePlatform": ["Web browser"],
        "applicationCategory": "Game",
        "operatingSystem": "Any",
        "offers": {"@type": "Offer", "price": "0", "priceCurrency": "USD",
                   "availability": "https://schema.org/InStock"},
        "image": f"{C.SITE}/assets/og-image.png",
        "publisher": {"@id": "https://legal.neuera.app/#organization"},
        "inLanguage": "en",
    }
    # Identity for the knowledge graph. Unlike FAQPage and HowTo — whose rich results Google
    # retired in 2023 and May 2026 respectively — Organization still feeds entity understanding,
    # and it is the thing that ties the game, the studio and the legal documents together.
    org_ld = {
        "@context": "https://schema.org",
        "@type": "Organization",
        "@id": "https://legal.neuera.app/#organization",
        "name": "NeuEra Apps LLC",
        # neuera.app does not answer over HTTPS; the legal hub is the company's working address.
        "url": "https://legal.neuera.app/",
        "logo": f"{C.SITE}/assets/icon-512.png",
        "email": "hello@neuera.app",
        "brand": {
            "@type": "Brand",
            "name": C.NAME,
            "logo": f"{C.SITE}/assets/icon-512.png",
        },
        "subjectOf": [
            {"@type": "WebPage", "name": "Privacy Policy",
             "url": "https://legal.neuera.app/rpsmafia/privacy/"},
            {"@type": "WebPage", "name": "Terms of Use",
             "url": "https://legal.neuera.app/rpsmafia/terms/"},
        ],
    }
    site_ld = {
        "@context": "https://schema.org",
        "@type": "WebSite",
        "name": C.NAME,
        "url": C.SITE + "/",
        "publisher": {"@id": "https://legal.neuera.app/#organization"},
        "inLanguage": "en",
    }
    write("index.html", layout(
        path="/",
        title="Mafia Role Dealer and Online Game, Free | RPS Mafia",
        description="Deal Mafia roles in secret from one phone, for 3 to 30 players, or play "
                    "online with voice built in. Free, in your browser, with nothing to install.",
        body=body, ld=[site_ld, game_ld, org_ld, faq_ld(C.FAQ_HOME)], priority="1.0",
    ))


def build_how_to_play() -> None:
    trail = [("/", "Home"), ("", "How to play")]
    body = f"""
<section class="hero">
  <p class="eyebrow">The rules</p>
  <h1>How to play Mafia</h1>
  <p class="lede">A complete guide to RPS Mafia — the roles, the night, the argument, the vote and
  the two ways a game can end. These are this game's own rules, and they are what the server
  actually does.</p>
</section>

<section>
  <h2>The shape of it</h2>
  <p>Mafia sets an informed minority against an uninformed majority. A few players know who each
  other are and are trying to eliminate everyone else. Everyone else knows nothing and is trying to
  work out who they are before the numbers run out.</p>
  <p>The game alternates between night, when a handful of people act in private, and day, when
  everyone argues in the open and votes one person out. That loop repeats until one side wins.</p>

  <h3>What you need</h3>
  <ul>
    <li>Between five and twelve players. Eight is the size most groups settle on.</li>
    <li>Somewhere to talk. Here that is built in; away from a computer it is a room and a narrator.</li>
    <li>Twenty to forty minutes, depending on how much the argument runs.</li>
  </ul>
  <div class="callout">
    <p><strong>There is no narrator in this game.</strong> Traditionally somebody has to sit out and
    read a script — waking the mafia, calling each role, remembering who did what. The server does
    all of it, so everybody who turns up gets to play.</p>
    <p><strong>Playing in one room with a narrator?</strong> The
    <a href="{DEALER}">role generator</a> deals the cards in secret from one phone, and the
    <a href="/narrator-script/">narrator script</a> has the words.</p>
  </div>
</section>

<section>
  <h2>The roles</h2>
  <p>Every player is dealt exactly one role, privately, before the first day. Which roles appear
  depends on how many of you there are — see <a href="/setups/">setups by player count</a> for the
  exact table.</p>

  <h3>The mafia</h3>
  <ul>
    <li><strong><a href="/roles/godfather/">Godfather</a></strong> — chooses the night kill, reads
    as town to the Detective, and cannot be shot by the Sniper.</li>
    <li><strong><a href="/roles/mafia/">Mafia</a></strong> — an ordinary killer with no immunities,
    who inherits the kill if the Godfather dies.</li>
    <li><strong><a href="/roles/dr-lecter/">Dr. Lecter</a></strong> — the team's medic, who shields
    a teammate from the Sniper. Twelve-player games only.</li>
  </ul>

  <h3>The town</h3>
  <ul>
    <li><strong><a href="/roles/doctor/">Doctor</a></strong> — protects players from the night kill.</li>
    <li><strong><a href="/roles/detective/">Detective</a></strong> — investigates one player's
    alignment each night.</li>
    <li><strong><a href="/roles/sniper/">Sniper</a></strong> — shoots at night, and dies if he
    shoots a townsperson.</li>
    <li><strong><a href="/roles/die-hard/">Die-hard</a></strong> — survives the first attempt on his
    life, whether that is a kill or a lynch.</li>
    <li><strong><a href="/roles/citizen/">Citizen</a></strong> — no powers at all, and a vote that
    counts the same as everyone else's.</li>
  </ul>
</section>

<section>
  <h2>How a game runs</h2>

  <h3>1. Role reveal</h3>
  <p>Each player privately sees their own card. The mafia do not meet yet.</p>

  <h3>2. Day zero — introductions</h3>
  <p>Everyone speaks in turn. There is no vote, because nobody has died and there is nothing to go
  on. It exists so that everyone has said something before anyone has a reason to lie about it.</p>

  <h3>3. Night zero — the mafia meet</h3>
  <p>The mafia learn who each other are. Nobody is killed on the first night. Every other role
  sleeps through it.</p>

  <h3>4. Night — the roles act</h3>
  <p>In private, and simultaneously: the mafia kill, the Doctor protects, the Detective
  investigates, the Sniper shoots, Dr. Lecter shields. Then everything resolves at once and the
  results are announced.</p>
  <div class="callout">
    <p><strong>The mafia get exactly one kill a night, and exactly one of them is offered it.</strong>
    While the Godfather lives, that is always him. The other killers get an advisory pick their own
    team can see, which never commits anything. There is no merging of two choices and no race
    between two mafia.</p>
  </div>

  <h3>5. Recap</h3>
  <p>A short beat where the table is told what happened — who died, and privately, what the
  Detective found. Nobody's role is revealed by their death.</p>

  <h3>6. The count reveal vote</h3>
  <p>Before the day, the table may be offered a vote on whether to be told how many mafia and how
  many townspeople are still alive. A majority yes reveals it and spends one of a limited number of
  reveals.</p>
  <p>It is only offered when somebody has actually been eliminated since the last reveal, because
  only an elimination changes the hidden split. A Doctor save, an absorbed Die-hard hit or a tied
  vote changes nothing, and the offer is skipped.</p>

  <h3>7. Day — argue, then vote</h3>
  <p>Everyone alive gets a turn to speak, in an order that reshuffles each day so the same player is
  not always first. Then the table votes. A majority eliminates; a tie eliminates nobody and the day
  simply ends.</p>
  <p>A speaker may also hand one out-of-turn reply to another player, taken immediately after their
  own turn — once per player per day, and it cannot be handed on again.</p>

  <h3>8. Repeat until somebody wins</h3>
</section>

<section>
  <h2>How the game ends</h2>
  <div class="scroller"><table>
    <thead><tr><th>Side</th><th>Wins when</th></tr></thead>
    <tbody>
      <tr><td><strong>Town</strong></td><td>The last mafioso is eliminated.</td></tr>
      <tr><td><strong>Mafia</strong></td><td>The mafia equal everyone else in number. They do not
      need to be the majority — parity is enough.</td></tr>
    </tbody>
  </table></div>
  <p>Parity is why every wrong lynch costs the town twice: one townsperson gone, and one step closer
  to the number the mafia need.</p>
</section>

<section>
  <h2>If you are new, start here</h2>
  <ul>
    <li><strong>Say something on day zero.</strong> Silence early is the most common tell there is,
    and the easiest one to avoid.</li>
    <li><strong>Make observations, not accusations.</strong> "You agreed with him very fast" gives
    the table something to work with. "You are mafia" gives them nothing.</li>
    <li><strong>Never announce a town power role.</strong> A Doctor who says "I am the Doctor" is
    dead that night, and so is a Detective, a Sniper, or a Die-hard whose armour is spent. You have
    not proved anything to the town — you have told the mafia who to remove first.</li>
    <li><strong>A Detective says the name, never the source.</strong> Even holding a result,
    explaining how you know ends your nights, and tomorrow's inquiry is usually worth more than
    today's accusation.</li>
    <li><strong>"I am town" is free, and means nothing.</strong> Anybody may say it and the mafia
    say it with the same confidence you do. It is the one claim that carries no information at
    all.</li>
    <li><strong>A mafioso can claim a role, and nobody can check.</strong> He can announce he is the
    Detective and deliver a confident result, because no town role can prove anything either. Treat
    every role claim as weak evidence, whoever makes it.</li>
    <li><strong>Do not clear anyone on one investigation.</strong> The Godfather comes back as town,
    every time.</li>
    <li><strong>As mafia, do not overplay innocence.</strong> The players who argue hardest that
    they are town are the ones the town watches.</li>
    <li><strong>Watch who is quiet when it matters,</strong> not who is quiet in general.</li>
  </ul>
  <p><a href="/roles/">Read what each role actually does →</a></p>
</section>

{faq_html(C.FAQ_RULES)}

<section>
  <h2>Play a game</h2>
  <p>You have the rules. The fastest way to learn the rest is one game: in one room with the roles
  dealt from a phone, or online with voice on.</p>
  <div class="actions">
    <a class="btn btn-primary" href="{DEALER}">Deal roles</a>
    <a class="btn btn-ghost" href="{C.PLAY}">Play online</a>
  </div>
</section>
"""
    howto_ld = {
        "@context": "https://schema.org",
        "@type": "HowTo",
        "name": "How to play Mafia",
        "description": "The complete rules of RPS Mafia, from role reveal to the win condition.",
        "totalTime": "PT30M",
        "step": [
            {"@type": "HowToStep", "name": "Role reveal",
             "text": "Each player privately sees their own role card."},
            {"@type": "HowToStep", "name": "Day zero",
             "text": "Everyone speaks in turn. There is no vote."},
            {"@type": "HowToStep", "name": "Night zero",
             "text": "The mafia learn who each other are. Nobody is killed."},
            {"@type": "HowToStep", "name": "Night",
             "text": "The mafia kill, the Doctor protects, the Detective investigates and the "
                     "Sniper shoots. Everything resolves at once."},
            {"@type": "HowToStep", "name": "Recap",
             "text": "The table is told who died. Roles are not revealed by death."},
            {"@type": "HowToStep", "name": "Count reveal vote",
             "text": "The table may vote on whether to learn how many of each side are alive."},
            {"@type": "HowToStep", "name": "Day",
             "text": "Everyone speaks, then the table votes someone out. A tie eliminates nobody."},
            {"@type": "HowToStep", "name": "Repeat",
             "text": "Continue until the mafia are gone or reach parity with the town."},
        ],
    }
    write("how-to-play/index.html", layout(
        path="/how-to-play/",
        title="How to Play Mafia — Rules, Roles and Phases | RPS Mafia",
        description="The full rules of Mafia: every role, the night phase, the count reveal "
                    "vote, day voting and both win conditions — as the game actually runs them.",
        body=body, trail=trail, ld=[howto_ld, faq_ld(C.FAQ_RULES)], priority="0.9",
        nav_current="/how-to-play/",
    ))


def build_roles() -> None:
    """The roles hub, then one page per role production actually deals."""
    def cards_for(team: str) -> str:
        return "".join(
            f'<li class="card"><a class="card" href="/roles/{r["slug"]}/" '
            f'style="border:0;padding:0;background:none">'
            f'<span class="role-team team-{r["team"]}">{r["team"]}</span>'
            f'<h3>{e(r["name"])}</h3><p>{e(r["tagline"])}</p></a></li>'
            for r in C.ROLES if r["team"] == team
        )

    mafia_cards, town_cards = cards_for("mafia"), cards_for("town")
    gated = ", ".join(C.GATED_ROLES)
    hub = f"""
<section class="hero">
  <p class="eyebrow">Roles</p>
  <h1>Every role in the game</h1>
  <p class="lede">Eight roles, three of them mafia. Which ones appear depends on how many people are
  playing — a five-player game has no Detective, and only a twelve-player game has Dr. Lecter.</p>
</section>

<section>
  <h2>The mafia</h2>
  <p>Three roles, and never more than four players. They know each other from the first night.</p>
  <ul class="grid roles-grid">{mafia_cards}</ul>
</section>

<section>
  <h2>The town</h2>
  <p>Five roles, and everyone else. They start knowing nothing at all.</p>
  <ul class="grid roles-grid">{town_cards}</ul>

  <div class="callout">
    <p><strong>{e(gated)}</strong> are built and tested but are not dealt in public games yet. They
    are held back until the roles above have had enough play to be sure the balance is right. When
    they go in, they will get pages of their own here.</p>
  </div>
</section>

<section>
  <h2>Roles from other versions</h2>
  <p>Mafia has been played under many names, and the same idea often turns up with a different
  label. If you know the game from somewhere else, this is the closest role here:</p>
  <ul>
    <li><strong>Sheriff, Cop or Investigator</strong> — the <a href="/roles/detective/">Detective</a>,
    who learns one player's alignment each night.</li>
    <li><strong>Medic</strong> — the <a href="/roles/doctor/">Doctor</a>, who protects players from
    the night kill.</li>
    <li><strong>Villager, Townie or Civilian</strong> — the <a href="/roles/citizen/">Citizen</a>,
    with no power and a full vote.</li>
  </ul>
  <p>Jester, Serial Killer, Lawyer and Judge are not dealt in this game. If your group plays with
  them at a table in person, the <a href="{DEALER}">role generator</a> lets you add
  them as your own roles — with your own name and card text, on the town, the mafia or an
  independent side — and deals them in secret. Running them is up to your narrator.</p>
</section>

<section>
  <h2>How the roles fit together</h2>
  <p>The mafia land exactly one kill each night, so the town's problem is never the number of
  enemies — it is the rate. That is why the distribution counts killers rather than bodies: the
  Godfather and the plain Mafia kill, while Dr. Lecter protects, which is why he only appears once
  the mafia can afford a fourth seat.</p>
  <p>On the other side, the Doctor cancels kills, the Detective converts nights into information and
  the Sniper adds a second, riskier way to remove someone. The Die-hard is simply one extra town
  life. Read the exact composition at each size in <a href="/setups/">setups by player count</a>.</p>
  <div class="actions">
    <a class="btn btn-primary" href="{DEALER}">Deal these roles</a>
    <a class="btn btn-ghost" href="{C.PLAY}">Play online</a>
  </div>
</section>
"""
    list_ld = {
        "@context": "https://schema.org",
        "@type": "ItemList",
        "name": "Mafia game roles",
        "numberOfItems": len(C.ROLES),
        "itemListElement": [
            {"@type": "ListItem", "position": i, "name": r["name"],
             "url": f"{C.SITE}/roles/{r['slug']}/"}
            for i, r in enumerate(C.ROLES, start=1)
        ],
    }
    write("roles/index.html", layout(
        path="/roles/",
        title="Mafia Game Roles: All 8 Explained (List) | RPS Mafia",
        description="All 8 Mafia roles explained: Godfather, Mafia, Dr. Lecter, Doctor, "
                    "Detective, Sniper, Die-hard and Citizen — and what people get wrong.",
        body=hub, trail=[("/", "Home"), ("", "Roles")], ld=[list_ld], priority="0.9",
        nav_current="/roles/",
    ))

    for i, r in enumerate(C.ROLES):
        prev_r = C.ROLES[i - 1] if i else C.ROLES[-1]
        next_r = C.ROLES[(i + 1) % len(C.ROLES)]
        extra = "".join(
            f"<h3>{e(h)}</h3><p>{e(p)}</p>" for h, p in r["body"]
        )
        sizes = [
            s["n"] for s in C.SETUPS
            if r["name"] in s["mafia"] or r["name"] in s["town"]
            or (r["slug"] == "citizen" and s["citizens"])
        ]
        appears = ", ".join(map(str, sizes))
        # Eight is the size most groups settle on; a role not dealt there opens at one that has it.
        deal_n = 8 if 8 in sizes else sizes[-1]
        body = f"""
<section class="hero">
  <span class="role-team team-{r['team']}">{r['team']}</span>
  <h1>{e(r['name'])}</h1>
  <p class="lede">{e(r['tagline'])}</p>
</section>

<section>
  <dl class="facts">
    <div><dt>Side</dt><dd>{'Mafia — wins when the mafia reach parity.' if r['team'] == 'mafia'
                           else 'Town — wins when every mafioso is gone.'}</dd></div>
    <div><dt>Appears at</dt><dd>{e(r['counts'])}</dd></div>
    <div><dt>At night</dt><dd>{e(r['night'])}</dd></div>
    <div><dt>During the day</dt><dd>{e(r['day'])}</dd></div>
  </dl>
</section>

<section>
  <h2>The thing people get wrong</h2>
  <p>{e(r['quirk'])}</p>
  {extra}
</section>

<section>
  <h2>Where it turns up</h2>
  <p>Games with this role: {e(appears) or 'varies'} players.
  See the exact composition at each size in <a href="/setups/">setups by player count</a>, or read
  the <a href="/how-to-play/">full rules</a>.</p>
  <p><a href="/roles/{prev_r['slug']}/">← {e(prev_r['name'])}</a> ·
     <a href="/roles/{next_r['slug']}/">{e(next_r['name'])} →</a></p>
  <div class="actions">
    <a class="btn btn-primary" href="{DEALER}?players={deal_n}">Deal this role</a>
    <a class="btn btn-ghost" href="{C.PLAY}">Play online</a>
    <a class="btn btn-ghost" href="/roles/">All roles</a>
  </div>
</section>
"""
        write(f"roles/{r['slug']}/index.html", layout(
            path=f"/roles/{r['slug']}/",
            # Lead with the question people search for, and the description with the answer.
            title=f"What Does {r['subject']} Do in Mafia? Role Guide | RPS Mafia",
            description=role_description(r),
            body=body,
            trail=[("/", "Home"), ("/roles/", "Roles"), ("", r["name"])],
            priority="0.7", nav_current="/roles/",
        ))


def role_description(r: dict) -> str:
    """The one-line answer first, then as much of what the page covers as fits in 155 characters."""
    for more in (f" What {r['subject']} does in Mafia at night, how to play it by day, and the rule "
                 f"people get wrong.",
                 f" What {r['subject']} does at night and by day, and the rule people get wrong."):
        if len(r["tagline"]) + len(more) <= 155:
            break
    return r["tagline"] + more


WORD = {1: "one", 2: "two", 3: "three", 4: "four", 5: "five", 6: "six", 7: "seven",
        8: "eight", 9: "nine", 10: "ten", 11: "eleven", 12: "twelve"}


def all_mafia(s: dict) -> str:
    """How to refer to the whole mafia team. "all two mafia" is not English; "both" is."""
    n = len(s["mafia"])
    if n == 1:
        return "the Godfather"          # at five players he is the entire team
    if n == 2:
        return "both mafia"
    return f"all {WORD[n]} mafia"


def kill_sentence(s: dict) -> str:
    """One sentence about who can take the night kill.

    Reads badly if generated mechanically: at five players "1 of the 1 mafia is a killer" is both
    redundant and ungrammatical, and the distinction between mafia and killers only exists at
    twelve, where Dr. Lecter protects instead. So say the interesting thing only when there is one.
    """
    mafia, killers = len(s["mafia"]), s["killers"]
    if mafia == 1:
        return "The mafia land one kill a night, and there is only one mafioso to take it."
    if killers == mafia:
        return (f"The mafia land one kill a night, and "
                f"{'either' if mafia == 2 else 'any'} of the {WORD[mafia]} can take it.")
    return (f"The mafia land one kill a night, and only {WORD[killers]} of the {WORD[mafia]} can "
            f"take it — Dr. Lecter protects rather than kills.")


def and_list(items: list[str]) -> str:
    if len(items) <= 1:
        return "".join(items)
    return ", ".join(items[:-1]) + " and " + items[-1]


def ladder_step(frm: dict, to: dict, *, intro: str) -> str:
    """What the deal at `to` adds and drops against `frm`, read straight off C.SETUPS.

    This is the one fact each setup page has that no other does, and it comes from the same data
    as the tables, so it cannot drift from what the server deals.
    """
    from collections import Counter

    a = Counter(frm["mafia"] + frm["town"])
    b = Counter(to["mafia"] + to["town"])

    def named(role: str, k: int, article: str) -> str:
        if k > 1:
            return f"{WORD[k]} {role}"
        return role if role.startswith("Dr.") else f"{article} {role}"

    added, dropped = b - a, a - b
    clauses = []
    if added:
        verb = "joins" if sum(added.values()) == 1 else "join"
        clauses.append(f"{and_list([named(r, k, 'a') for r, k in added.items()])} {verb}")
    if dropped:
        verb = "leaves" if sum(dropped.values()) == 1 else "leave"
        clauses.append(f"{and_list([named(r, k, 'the') for r, k in dropped.items()])} {verb}")
    dc = to["citizens"] - frm["citizens"]
    if dc:
        k = abs(dc)
        clauses.append(f"there {'is' if k == 1 else 'are'} {WORD[k]} "
                       f"{'more' if dc > 0 else 'fewer'} Citizen{'s' if k != 1 else ''}")
    return f"{intro} {and_list(clauses)}."


def setup_description(s: dict, town_total: int) -> str:
    """The roles, then as much of a short summary as fits in a search snippet (155 characters)."""
    n = s["n"]
    desc = (f"The exact roles for {'an' if n in (8, 11) else 'a'} {n}-player Mafia game: "
            f"{len(s['mafia'])} mafia ({', '.join(s['mafia'])}) against {town_total} town, "
            f"including {', '.join(s['town'])}.")
    for more in (" Who holds the night kill, how it plays, and how it compares with nearby sizes.",
                 " Who holds the night kill, and how the game plays.",
                 " Who holds the kill, and how it plays.",
                 " Who kills, and how it plays.",
                 ""):
        if len(desc) + len(more) <= 155:
            return desc + more
    return desc


def build_setups() -> None:
    rows = "".join(
        f'<tr><td class="num"><a href="/setups/{s["n"]}-players/">{s["n"]} players</a></td>'
        f'<td data-th="Mafia">{e(", ".join(s["mafia"]))}</td>'
        f'<td data-th="Town power roles">{e(", ".join(s["town"]))}</td>'
        f'<td class="num" data-th="Citizens">{s["citizens"]}</td>'
        f'<td class="num" data-th="Killers">{s["killers"]}</td></tr>'
        for s in C.SETUPS
    )
    hub = f"""
<section class="hero">
  <p class="eyebrow">Setups</p>
  <h1>Mafia setups by player count</h1>
  <p class="lede">Exactly which roles are dealt at every size from five to twelve. This is not a
  suggestion — it is the distribution the server uses.</p>
  <p>Playing in one room? Pick your size and deal it in secret from your phone:</p>
  {deal_sizes()}
</section>

<section>
  <div class="scroller"><table class="stack">
    <thead><tr><th>Players</th><th>Mafia</th><th>Town power roles</th><th>Citizens</th>
    <th>Killers</th></tr></thead>
    <tbody>{rows}</tbody>
  </table></div>
  <p class="note">"Killers" counts the mafia who can actually take the night kill. Dr. Lecter is
  mafia but protects rather than kills, which is why twelve players has four mafia and still only
  three killers.</p>
</section>

<section>
  <h2>Why the ladder looks like this</h2>
  <p>Because the mafia win at parity, what matters for balance is kill output rather than headcount.
  The ladder therefore adds killers slowly and deliberately: one at five, two at six and seven,
  three from eight upward, and a fourth mafia seat only at twelve — where it goes to a medic rather
  than another gun.</p>
  <p>Two rules follow from that and explain most of the table. The Detective only appears from six,
  because against a lone Godfather every investigation returns "town" and the role would be dead
  weight. And the Die-hard, whose armour is simply one extra town life, is used to smooth the
  middle of the ladder rather than to add another power.</p>
</section>
"""
    write("setups/index.html", layout(
        path="/setups/",
        title="Mafia Setups by Player Count — 5 to 12 Players | RPS Mafia",
        description="The exact Mafia role distribution for 5, 6, 7, 8, 9, 10, 11 and 12 players. "
                    "How many mafia, which power roles, and why the ladder is built that way.",
        body=hub, trail=[("/", "Home"), ("", "Setups")], priority="0.9",
        nav_current="/setups/",
    ))

    for i, s in enumerate(C.SETUPS):
        n = s["n"]
        town_total = n - len(s["mafia"])
        prev_s = C.SETUPS[i - 1] if i else None
        next_s = C.SETUPS[i + 1] if i + 1 < len(C.SETUPS) else None
        near = " · ".join(
            f'<a href="/setups/{x["n"]}-players/">{x["n"]} players</a>'
            for x in (prev_s, next_s) if x
        )
        if prev_s:
            step = ladder_step(prev_s, s, intro=f"Compared with {WORD[prev_s['n']]} players,")
        else:
            step = ladder_step(s, next_s, intro=f"One seat up, at {WORD[next_s['n']]} players,")
        mafia_li = "".join(f"<li>{e(m)}</li>" for m in s["mafia"])
        town_li = "".join(f"<li>{e(t)}</li>" for t in s["town"])
        body = f"""
<section class="hero">
  <p class="eyebrow">Setup</p>
  <h1>Mafia with {n} players</h1>
  <p class="lede">{e(s['note'])}</p>
  <div class="actions">
    <a class="btn btn-primary" href="{DEALER}?players={n}">Deal these roles</a>
    <a class="btn btn-ghost" href="{C.PLAY}">Play online</a>
  </div>
  <p class="note">Deals these {n} cards in secret, by passing one phone or to each player's own. Not
  counting a narrator.</p>
</section>

<section>
  <h2>What gets dealt</h2>
  <div class="scroller"><table>
    <thead><tr><th>Side</th><th>Roles</th><th>Total</th></tr></thead>
    <tbody>
      <tr><td><strong>Mafia</strong></td><td>{e(", ".join(s["mafia"]))}</td>
          <td class="num">{len(s['mafia'])}</td></tr>
      <tr><td><strong>Town</strong></td>
          <td>{e(", ".join(s["town"]))}{e(f", and {s['citizens']} Citizen"
              + ("s" if s["citizens"] != 1 else ""))}</td>
          <td class="num">{town_total}</td></tr>
    </tbody>
  </table></div>
  <ul class="grid">
    <li class="card"><h3>Mafia team</h3><ul>{mafia_li}</ul></li>
    <li class="card"><h3>Town power roles</h3><ul>{town_li}</ul></li>
    <li class="card"><h3>Citizens</h3><p>{s['citizens']} with no night action at all — and the
      votes that decide most games.</p></li>
  </ul>
</section>

<section>
  <h2>How it plays</h2>
  <p>{e(s['feel'])}</p>
  <p>{kill_sentence(s)} The town wins by eliminating {all_mafia(s)}; the mafia win once the
  living town is down to {WORD[len(s['mafia'])]}.</p>
  <p>{'The Doctor protects two people a night while ten or more are alive, dropping to one below that.'
     if n >= 10 else 'The Doctor protects one player a night.'}</p>
</section>

<section>
  <h2>Nearby sizes</h2>
  <p>{e(step)}</p>
  <p>{near or 'This is the only size in the ladder.'}</p>
  <p>See the whole ladder in <a href="/setups/">setups by player count</a>, or read what each role
  does in <a href="/roles/">every role explained</a>.</p>
  <div class="actions">
    <a class="btn btn-primary" href="{DEALER}?players={n}">Deal for {n} players</a>
    <a class="btn btn-ghost" href="/how-to-play/">The rules</a>
  </div>
</section>
"""
        write(f"setups/{n}-players/index.html", layout(
            path=f"/setups/{n}-players/",
            title=f"Mafia with {n} Players — Roles and Setup | RPS Mafia",
            description=setup_description(s, town_total),
            body=body,
            trail=[("/", "Home"), ("/setups/", "Setups"), ("", f"{n} players")],
            priority="0.7", nav_current="/setups/",
        ))


def build_game_nights() -> None:
    body = f"""
<section class="hero">
  <p class="eyebrow">Game nights</p>
  <h1>Play Mafia without a group</h1>
  <p class="lede">The hardest part of Mafia has never been the rules. It is getting eight people
  free at the same time. Game nights fix that: reserve a seat, turn up, and the server builds a full
  table around you.</p>
  <div class="actions"><a class="btn btn-primary" href="{C.PLAY}">Reserve a seat</a></div>
  <p class="note">Game nights seat you by voice with people you have not met, so they are for
  players 18 and over.</p>
</section>

<section>
  <h2>How it works</h2>
  <ol>
    <li><strong>Pick a night.</strong> English runs once a day, at 8 PM US Central time. The other
    languages run twice a week, around the weekend. You can reserve up to a week ahead.</li>
    <li><strong>Reserve your seat.</strong> That is the whole commitment. You can cancel, or move to
    a different slot, at any point before it starts.</li>
    <li><strong>Turn up shortly before.</strong> Being on the screen inside the check-in window is
    the check-in — there is nothing to press.</li>
    <li><strong>You are matched into a table.</strong> Everyone who showed up is divided into full
    games, and the table starts itself once everyone has arrived.</li>
  </ol>
  <div class="callout">
    <p><strong>The matchmaker seats the people who showed up, not the people who signed up.</strong>
    That is the whole reason it works. A slot with fifteen reservations and eight arrivals makes one
    good table, not two broken ones.</p>
  </div>
</section>

<section>
  <h2>One language per table</h2>
  <p>Every game night belongs to a single language, and tables never mix. A pool that is short of
  players is called off rather than topped up from another language, because a Mafia table where
  half the room cannot follow the argument is not a game.</p>
</section>

<section>
  <h2>If a night is called off</h2>
  <p>Not every slot fills. If one is short of players it is cancelled rather than run badly, and you
  are shown the next slots in your language that still have room, so moving takes one tap.</p>
</section>

{faq_html(C.FAQ_NIGHTS)}

<section>
  <h2>Or bring your own group</h2>
  <p>If you do have people, you do not need a game night at all — <a href="{C.PLAY}">start a
  table</a>, share the four-character code, and play immediately.</p>
</section>
"""
    write("game-nights/index.html", layout(
        path="/game-nights/",
        title="Play Mafia With Strangers — Game Nights | RPS Mafia",
        description="No group? Reserve a seat at a scheduled Mafia game night, turn up, and get "
                    "matched into a full table. Every evening in English, free, 18 and over.",
        body=body, trail=[("/", "Home"), ("", "Game nights")],
        ld=[faq_ld(C.FAQ_NIGHTS)], priority="0.9", nav_current="/game-nights/",
    ))


def build_glossary() -> None:
    items = "".join(
        f"<div><dt>{e(t)}</dt><dd>{e(d)}</dd></div>" for t, d in C.GLOSSARY
    )
    body = f"""
<section class="hero">
  <p class="eyebrow">Reference</p>
  <h1>Mafia glossary</h1>
  <p class="lede">The words that come up at the table, defined as this game uses them.</p>
</section>
<section><dl class="gloss">{items}</dl></section>
<section>
  <p>For the full sequence these terms describe, read <a href="/how-to-play/">how to play</a>, or
  look up a specific <a href="/roles/">role</a>.</p>
</section>
"""
    write("glossary/index.html", layout(
        path="/glossary/",
        title="Mafia Glossary — Terms and Jargon Explained | RPS Mafia",
        description="Every Mafia term defined as this game uses it: alignment, parity, lynch, "
                    "kill authority, inquiry immunity, count reveal, night zero and more.",
        body=body, trail=[("/", "Home"), ("", "Glossary")], priority="0.6",
    ))


def build_about() -> None:
    body = f"""
<section class="hero">
  <p class="eyebrow">About</p>
  <h1>About RPS Mafia</h1>
  <p class="lede">RPS Mafia is two free things in your browser: a <a href="{DEALER}">role
  generator</a> that deals Mafia cards in secret at your own table, and an online game with voice
  built in.</p>
</section>

<section>
  <h2>What it is</h2>
  <p>Mafia is a social deduction game: a hidden team of killers sits among the town, and the town
  has to argue its way to them before it is outnumbered.</p>
  <p>Around one table, the role generator replaces the paper cards: pass one phone, or let
  everyone use their own, and each of 3 to 30 players sees only their own role. A person runs the game. Online, for five to twelve players,
  the server runs the table. It deals the roles, narrates the night, decides who may speak and when,
  and tells each player only what they are entitled to know, so nobody has to sit out as the
  moderator.</p>
  <p>There is nothing to install and nothing to buy, and no advantage anyone can pay for. The online
  game is in early access: it is real and playable, but features change and a scheduled game night does
  not always fill.</p>
</section>

<section>
  <h2>Who it is for</h2>
  <p>Groups in one room who want their roles dealt fairly, groups who are apart and want to play
  without setting up a separate call, and adults with no group at all, who can reserve a seat at a
  <a href="/game-nights/">game night</a> and be matched into a full table in their language. Online
  players need to be 13 or over, and 18 or over for game nights. New to the game? Start with
  <a href="/how-to-play/">how to play</a>.</p>
</section>

<section>
  <h2>Who makes it</h2>
  <p>RPS Mafia is made by <a href="https://legal.neuera.app/">NeuEra Apps LLC</a>, a small US
  company. Its <a href="/privacy/">Privacy Policy</a> and <a href="/terms/">Terms of Use</a> are
  published on the company's legal site.</p>
  <p>Questions or feedback: <a href="mailto:hello@neuera.app">hello@neuera.app</a>.</p>
</section>
"""
    about_ld = {
        "@context": "https://schema.org",
        "@type": "AboutPage",
        "name": "About RPS Mafia",
        "url": C.SITE + "/about/",
        "about": {"@type": "VideoGame", "name": C.NAME, "url": C.SITE},
        "publisher": {"@id": "https://legal.neuera.app/#organization"},
        "inLanguage": "en",
    }
    write("about/index.html", layout(
        path="/about/",
        title="About RPS Mafia — Who Makes It | RPS Mafia",
        description="What RPS Mafia is, who it is for, and who makes it: a free Mafia role "
                    "generator and online game from NeuEra Apps LLC, a small US company.",
        body=body, trail=[("/", "Home"), ("", "About")],
        ld=[about_ld], priority="0.5",
    ))


WEREWOLF = "/tools/werewolf-role-generator/"
SCRIPT = "/narrator-script/"
CARDS = "/printable-cards/"
TOOL_PAGES = [DEALER, WEREWOLF, "/card/", CARDS]  # the pages that work with no signal once opened
JS_VERSION = ""  # set by build_tool_assets(); cache-busts the scripts and the service worker


def build_tool_assets() -> None:
    """Copy the table tools' JavaScript into place and stamp a version from its content.

    The sources live in site/js/ so they can be tested with node (`node --test site/test_deck.js`);
    the served copies are generated like everything else under the root. One hash covers every
    script, the stylesheet and the service worker's cache name, so a deploy that changes any of them
    invalidates all of it.
    """
    global JS_VERSION
    src = {f.name: f.read_text(encoding="utf-8") for f in sorted((ROOT / "site" / "js").glob("*.js"))}
    JS_VERSION = hashlib.sha1(("".join(src.values()) + CSS).encode("utf-8")).hexdigest()[:8]
    for name, text in src.items():
        write(f"assets/js/{name}", text)

    write("assets/manifest.webmanifest", json.dumps({
        "name": "RPS Mafia — table tools",
        "short_name": "Mafia tools",
        "description": "Deal Mafia roles in secret — the game's own or your own.",
        "start_url": "/tools/role-generator/",
        "scope": "/",
        "display": "standalone",
        "background_color": "#0b0d14",
        "theme_color": "#0b0d14",
        "icons": [
            {"src": "/assets/icon-192.png", "sizes": "192x192", "type": "image/png"},
            {"src": "/assets/icon-512.png", "sizes": "512x512", "type": "image/png"},
        ],
    }, indent=2) + "\n")

    fonts = sorted("/assets/fonts/" + f.name for f in (ROOT / "assets" / "fonts").glob("*.woff2"))
    precache = [
        *TOOL_PAGES,
        "/assets/site.css", "/assets/fonts.css",
        *[f"/assets/js/{name}?v={JS_VERSION}" for name in src],
        "/assets/icon-192.png", "/assets/icon-512.png", "/assets/favicon.png",
        "/assets/favicon-48.png", "/assets/favicon-96.png",
    ] + fonts
    write("sw.js", f"""/* Generated by site/build.py — do not edit.
 * Keeps the role generator, and a player's own card, working with no signal once opened. Only those
 * pages and their assets are
 * handled; every other request on the site passes straight through to the network. */
var CACHE = "rps-tools-{JS_VERSION}";
var TOOLS = {json.dumps(TOOL_PAGES)};
var ASSETS = {json.dumps(precache)};
self.addEventListener("install", function (e) {{
  // Fetch every file fresh. A plain addAll can be answered from the browser's HTTP cache, which
  // after a deploy may still hold the previous page for up to ten minutes — and the new worker
  // would then keep serving that stale page as its own.
  e.waitUntil(caches.open(CACHE).then(function (c) {{
    return c.addAll(ASSETS.map(function (u) {{ return new Request(u, {{ cache: "reload" }}); }}));
  }}).then(function () {{ return self.skipWaiting(); }}));
}});
self.addEventListener("activate", function (e) {{
  e.waitUntil(caches.keys().then(function (keys) {{
    return Promise.all(keys.filter(function (k) {{ return k !== CACHE; }}).map(function (k) {{ return caches.delete(k); }}));
  }}).then(function () {{ return self.clients.claim(); }}));
}});
self.addEventListener("fetch", function (e) {{
  var url = new URL(e.request.url);
  if (url.origin !== location.origin) return;
  var path = url.pathname + (url.search || "");
  if (e.request.mode === "navigate" && TOOLS.indexOf(url.pathname) !== -1) {{
    // Network first so a deploy shows up. The saved page answers when there is no signal, when what
    // came back is an error, and when nothing has come back for four seconds.
    e.respondWith(caches.match(url.pathname).then(function (saved) {{
      var live = fetch(e.request).then(function (r) {{
        if (!r.ok) return saved || r;
        // Keep a newer page only if it uses the scripts saved with it, so the set always fits.
        var copy = r.clone();
        copy.text().then(function (html) {{
          if (html.indexOf("?v={JS_VERSION}") === -1) return;
          caches.open(CACHE).then(function (c) {{ c.put(url.pathname, new Response(html, {{ headers: {{ "content-type": "text/html; charset=utf-8" }} }})); }});
        }}).catch(function () {{}});
        return r;
      }});
      if (!saved) return live;
      var late = new Promise(function (ok) {{ setTimeout(function () {{ ok(saved.clone()); }}, 4000); }});
      return Promise.race([live.catch(function () {{ return saved; }}), late]);
    }}));
    return;
  }}
  if (ASSETS.indexOf(path) !== -1 || ASSETS.indexOf(url.pathname) !== -1) {{
    e.respondWith(caches.match(e.request).then(function (hit) {{ return hit || fetch(e.request); }}));
  }}
}});
""")


def tool_head(*scripts: str) -> str:
    return (
        '<link rel="manifest" href="/assets/manifest.webmanifest">'
        + "".join(f'<script src="/assets/js/{x}.js?v={JS_VERSION}" defer></script>' for x in scripts) +
        '<script>if("serviceWorker" in navigator){window.addEventListener("load",function(){'
        'navigator.serviceWorker.register("/sw.js").catch(function(){})})}</script>'
    )


def tool_mount(game: str = "") -> str:
    return (
        '<div id="tool" class="rt" aria-live="polite"' + (f' data-game="{game}"' if game else "") + ">"
        '<p class="note">Loading the tool…</p></div>'
        '<noscript><p class="note">This tool runs entirely in your browser and needs JavaScript '
        'turned on. We never receive your names or roles.</p></noscript>'
    )


APP_FUNNEL = f"""
<section>
  <h2>Or skip the narrator entirely</h2>
  <p>Everyone in one room? This deck is for you. Apart? The game itself deals in secret, runs
  the night, resolves every action and tells each player only what they should know — so nobody
  has to sit out and narrate. Same roles, same rules.</p>
  <div class="actions">
    <a class="btn btn-primary" href="{C.PLAY}">Let the game run it</a>
    <a class="btn btn-ghost" href="/setups/">See every setup</a>
  </div>
</section>
"""


def build_generator() -> None:
    body = f"""
<section class="hero">
  <p class="eyebrow">Free tool · no sign-in</p>
  <h1>Mafia role generator</h1>
  <p class="lede">A deck of role cards on your phone. Pass it round, or let each player scan a code
  and open their card on their own phone. Everyone sees only their own role, and the mafia see their
  team. Use the game's roles or write your own, in any language. We never receive any of it.</p>
</section>

<section>
  {tool_mount()}
</section>

<section>
  <h2>How the deal works</h2>
  <ol class="steps">
    <li><strong>Set up the table.</strong> Anywhere from three players to thirty — names are
    optional, and the narrator is not counted. From five to twelve you start from the game's own deal; change it as much as you
    like. The only thing the tool insists on is one role per player.</li>
    <li><strong>Make the roles yours.</strong> Rename a role, rewrite what its card says, or add
    your own: a Jester, a pair of Lovers, a Serial Killer, a role from your group's house rules.
    Put it on the town, the mafia or an independent side, and choose whether it is shown its
    teammates — the mafia are by default.</li>
    <li><strong>Pass the phone…</strong> The screen shows only whose turn it is. That person taps to
    reveal their card, it hides itself a few seconds later, and they hand it on. A card that has
    closed stays closed while the phone goes round. Anyone shown their team sees exactly who is on
    it. This way needs no signal at all.</li>
    <li><strong>…or use everyone's own phone.</strong> The narrator keeps the phone and shows one
    code per player. They scan it with their camera, see only their own card, and can look again
    whenever they like. For somebody on a call, send their link instead.</li>
    <li><strong>Hand it to your narrator.</strong> Once everyone has a card, the narrator can press
    and hold to open the host's sheet: who has which role, who is still alive, who to wake next with
    the words to say, and a discussion timer. If a player forgets their role, the narrator can show
    them their own card again.</li>
  </ol>
</section>

<section>
  <h2>More for the host</h2>
  <ul class="grid">
    <li class="card"><a class="card" href="{SCRIPT}" style="border:0;padding:0;background:none">
      <h3>Narrator script</h3><p>What to say from the first night to the last vote, role by
      role.</p></a></li>
    <li class="card"><a class="card" href="{CARDS}" style="border:0;padding:0;background:none">
      <h3>Printable cards</h3><p>Your table's roles on paper, nine to a page.</p></a></li>
    <li class="card"><a class="card" href="{WEREWOLF}" style="border:0;padding:0;background:none">
      <h3>Werewolf</h3><p>The same dealer with a Seer, a Witch and a pack of
      werewolves.</p></a></li>
  </ul>
</section>

<section>
  <h2>What it will not do</h2>
  <p>It will not ask you to sign in, or forget your group between games — the last table you set up,
  and the roles you made, are remembered on this device. It does not run the game, either: a
  person does. The host's sheet keeps notes and reminds, but it never decides who dies or who has
  won. Turn the page into an app from your browser's menu and you can
  deal from it with no signal at all.</p>
</section>

<section>
  <h2>Where your roles go</h2>
  <p>Not to us. The cards are dealt inside your browser, and this website never receives your names,
  your roles or who got what.</p>
  <ul>
    <li><strong>Passing one phone:</strong> everything stays on that phone.</li>
    <li><strong>Own phones:</strong> a player's name, role and team are inside their code, in a part
    of the link that browsers do not send to a website. It goes from your screen to their phone, and
    may stay in their browser's history.</li>
    <li><strong>A link is not a lock.</strong> Anyone who has a player's link can open that role. Send
    it only to that player, and never to a group chat. The app you send it with can read it
    too.</li>
  </ul>
</section>
{APP_FUNNEL}
"""
    write("tools/role-generator/index.html", layout(
        path="/tools/role-generator/",
        title="Mafia Role Generator — Free, Deals in Secret | RPS Mafia",
        description="Free Mafia role generator for 3 to 30 players. Pass one phone, or let each "
                    "player scan their own card. Add your own roles. No sign-in.",
        body=body,
        trail=[("/", "Home"), ("", "Role generator")],
        priority="0.8", nav_current=DEALER,
        head_extra=tool_head("deck", "view", "qrcode", "generator"),
    ))

    # The page a player's code opens. Their card is in the address after "#", so the page itself is
    # the same for everyone and says nothing. It means nothing without a code: not indexed, and not
    # in the sitemap.
    write("card/index.html", layout(
        path="/card/",
        title="Your role card | RPS Mafia",
        description="Open the Mafia role card you were dealt.",
        body=f"""
<section>
  <h1 class="sr">Your role card</h1>
  <div id="card" class="rt" aria-live="polite"><p class="note">Opening your card…</p></div>
  <noscript><p class="note">Your card opens in your browser and needs JavaScript turned
  on.</p></noscript>
</section>
""",
        head_extra='<meta name="robots" content="noindex">' + tool_head("deck", "view", "card"),
    ))
    PAGES[:] = [p for p in PAGES if p["path"] != "/card/"]

    # The automatic narrator that lived here was retired: a person runs the game. The address may be
    # bookmarked or indexed, and GitHub Pages cannot send a real redirect, so it is a page that
    # forwards to the narrator script and asks not to be indexed. It is written directly, not through layout(), so it never reaches
    # the sitemap.
    target = C.SITE + SCRIPT
    write("tools/mafia-narrator/index.html", f"""<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Mafia narrator script | RPS Mafia</title>
<meta name="robots" content="noindex, follow">
<link rel="canonical" href="{target}">
<meta http-equiv="refresh" content="0; url={SCRIPT}">
</head>
<body>
<p>This page has moved to the <a href="{SCRIPT}">Mafia narrator script</a>.</p>
</body>
</html>
""")


def narrator_lines() -> dict:
    """The words the host's sheet reads out, from deck.js, so the page and the sheet never differ."""
    deck = (ROOT / "site" / "js" / "deck.js").read_text(encoding="utf-8")
    return json.loads(re.search(r"var LINES = (\{.*?\n  \});", deck, re.S)[1])


def say(line: str, name: str = "") -> str:
    return f'<p class="say">“{e(line.replace("{name}", name))}”</p>'


def build_narrator_script() -> None:
    L = narrator_lines()
    role = {r["slug"]: r for r in C.ROLES}
    steps = "".join(
        f'<h3>{e(role[slug]["name"])}</h3>{say(L[key])}<p>{note}</p>'
        for slug, key, note in [
            ("dr-lecter", "dr_lecter", "Only in a twelve-player game. He may shield himself once in "
             "the whole game."),
            ("doctor", "doctor", "While ten or more players are alive he protects two people. He may "
             "not protect himself two nights running."),
            ("detective", "detective", "Answer without speaking: thumb down for mafia, thumb up for "
             "town. The Godfather always gets a thumb up."),
            ("sniper", "sniper", "If the target is mafia they die. If the target is town, the Sniper "
             "dies instead. A shot at the Godfather does nothing."),
        ])
    body = f"""
<section class="hero">
  <p class="eyebrow">For the host</p>
  <h1>Mafia narrator script</h1>
  <p class="lede">Everything to say, from the first night to the last vote. Read the quoted lines out
  loud. The rest is for you.</p>
  <div class="actions">
    <a class="btn btn-primary" href="{DEALER}">Deal the roles</a>
    <a class="btn btn-ghost" href="{CARDS}">Print role cards</a>
  </div>
  <p class="note">Dealt from your phone? Its host's sheet gives you these lines one at a time, for
  exactly the roles at your table.</p>
</section>

<section>
  <h2>Before you start</h2>
  <ul>
    <li>Deal the roles in secret, and keep a list of who has which.</li>
    <li>Sit where you can see every face. Players tap their knees at night to cover the sound of
    people moving.</li>
    <li>Read every line at the same pace, and leave the same pause after each one.</li>
  </ul>
  {say("Welcome to town. Some of you are mafia. By day we vote. By night, they choose.")}
</section>

<section>
  <h2>The first night</h2>
  {say(L["close"])}
  {say(L["meet"], "Mafia")}
  <p>In RPS Mafia nobody is killed on the first night, and no other role wakes. If your group kills
  from the start, go straight to the full night below.</p>
  {say(L["open"])}
</section>

<section>
  <h2>Every other night</h2>
  <p>Call only the roles you dealt. Once a role has been dealt, keep calling it even after that
  player dies, or the silence tells the table who it was.</p>
  {say(L["close"])}
  <h3>The mafia</h3>
  {say(L["team"], "Mafia")}
  <p>They agree on one player by pointing. If they cannot agree, the Godfather decides.</p>
  {steps}
  <h3>Your own roles</h3>
  {say(L["role"], "Jester")}
  <p>Put your role's name in place of the Jester's.</p>
  {say(L["open"])}
</section>

<section>
  <h2>The morning</h2>
  <p>Say who died, and never what they were.</p>
  {say("Last night, Ava was killed. Ava, you may not speak for the rest of the game.")}
  <p>If the Doctor protected the right player, or the mafia chose nobody:</p>
  {say("Last night, nobody died.")}
</section>

<section>
  <h2>The day and the vote</h2>
  {say("You have three minutes. Who do you suspect, and why?")}
  <p>Give everyone a turn. Then ask for votes.</p>
  {say("Time is up. On three, point at the player you want to vote out. One, two, three.")}
  <p>The most votes, if they are a majority, means that player is out. A tie means nobody is.</p>
  {say("The town has voted. Ben, you are out.")}
</section>

<section>
  <h2>How it ends</h2>
  <p>Count after every death. The town wins when the last of the mafia is gone. The mafia win when
  they are as many as everyone else.</p>
  {say("The last of the mafia is gone. The town wins.")}
  {say("The mafia now equal the town. The mafia win.")}
  <p>New to the rules? Read <a href="/how-to-play/">how to play</a> and what
  <a href="/roles/">each role</a> does. Playing Werewolf? The
  <a href="{WEREWOLF}">Werewolf dealer</a> has its own lines.</p>
</section>
"""
    write("narrator-script/index.html", layout(
        path=SCRIPT,
        title="Mafia Narrator Script — What to Say | RPS Mafia",
        description="A complete Mafia narrator script: the first night, every role, the morning, the "
                    "vote and the ending. Free to read aloud or print.",
        body=body, trail=[("/", "Home"), ("", "Narrator script")], priority="0.7",
    ))


def build_printable_cards() -> None:
    body = f"""
<section class="hero no-print">
  <p class="eyebrow">Free · print at home</p>
  <h1>Printable Mafia cards</h1>
  <p class="lede">One role card per player, nine to a page. Pick your number of players, print, and
  cut along the dashed lines.</p>
</section>

<section>
  <div id="print" class="rt"><p class="note">Drawing the cards…</p></div>
  <noscript><p class="note">The cards are drawn in your browser and need JavaScript turned
  on.</p></noscript>
</section>

<section class="no-print">
  <h2>Printing them well</h2>
  <ul>
    <li>Use thick paper, or slip each card into a sleeve with a playing card behind it, so the role
    does not show through.</li>
    <li>They fit A4 and US Letter at 100% size. Turn "fit to page" off.</li>
    <li>To print your own roles, set them up in the <a href="{DEALER}">role generator</a> first. This
    page picks up the table you set there, in the same browser.</li>
    <li>Running the game? Take the <a href="{SCRIPT}">narrator script</a> with you.</li>
  </ul>
  <p>No printer? The role generator <a href="{DEALER}">deals the same cards from your phone</a>.</p>
</section>
"""
    write("printable-cards/index.html", layout(
        path=CARDS,
        title="Printable Mafia Cards — Free Role Cards | RPS Mafia",
        description="Free printable Mafia and Werewolf role cards for 3 to 30 players, nine to a "
                    "page on A4 or Letter. Print the standard roles or your own.",
        body=body, trail=[("/", "Home"), ("", "Printable cards")], priority="0.7",
        head_extra=tool_head("deck", "view", "print"),
    ))


def build_werewolf() -> None:
    L = narrator_lines()
    body = f"""
<section class="hero">
  <p class="eyebrow">Free tool · no sign-in</p>
  <h1>Werewolf role generator</h1>
  <p class="lede">Deal Werewolf in secret from your phone. Pass it round, or let each player scan a
  code and open their card on their own phone. The werewolves see their pack, and everyone else sees
  only themselves.</p>
</section>

<section>
  {tool_mount("werewolf")}
</section>

<section>
  <h2>The roles</h2>
  <ul>
    <li><strong>Werewolf</strong> — chooses a victim each night with the rest of the pack.</li>
    <li><strong>Seer</strong> — learns each night whether one player is a werewolf.</li>
    <li><strong>Doctor</strong> — protects one player a night.</li>
    <li><strong>Witch</strong> — has one potion that saves and one that kills, each used once.</li>
    <li><strong>Hunter</strong> — takes somebody along when they die.</li>
    <li><strong>Cupid</strong> — picks two lovers on the first night. If one dies, so does the
    other.</li>
    <li><strong>Mason</strong> — knows the other Masons. Deal at least two.</li>
    <li><strong>Tanner</strong> — on nobody's side, and wins only by being voted out.</li>
    <li><strong>Villager</strong> — has no power but a vote.</li>
  </ul>
  <p>Groups play these differently, so every card can be rewritten, and you can add your own. The
  suggested table is a starting point and not a rule.</p>
</section>

<section>
  <h2>What the narrator says</h2>
  <p>After the deal, the host's sheet gives you these one at a time, for the roles you dealt.</p>
  {say(L["close"])}
  <p>First night only, if you dealt them:</p>
  {say(L["w_cupid"])}
  {say(L["w_mason"])}
  <p>Every night:</p>
  {say(L["team"], "Werewolves")}
  {say(L["w_seer"])}
  {say(L["w_doctor"])}
  {say(L["w_witch"])}
  {say(L["open"])}
</section>

<section>
  <h2>Werewolf or Mafia?</h2>
  <p>They are the same game in different clothes: a hidden few against everyone else, with a vote
  each day. Switch between them at the top of the tool. Each keeps its own roles, and your players
  stay. Prefer paper? Print <a href="{CARDS}">Werewolf cards</a>.</p>
  <p>We never receive your names or roles. <a href="{DEALER}">The Mafia role generator</a> page
  explains where they go.</p>
</section>
"""
    write("tools/werewolf-role-generator/index.html", layout(
        path=WEREWOLF,
        title="Werewolf Role Generator — Free, In Secret | RPS Mafia",
        description="Free Werewolf role generator for 3 to 30 players. Pass one phone, or let each "
                    "player scan their own card. Seer, Witch, Hunter, Cupid and your own roles.",
        body=body, trail=[("/", "Home"), ("", "Werewolf role generator")], priority="0.7",
        head_extra=tool_head("deck", "view", "qrcode", "generator"),
    ))


VS = [
    {
        "slug": "epicmafia",
        "name": "EpicMafia",
        "title": "An EpicMafia Alternative That Still Runs | RPS Mafia",
        "desc": "Looking for an EpicMafia alternative? A free browser Mafia with voice built in, "
                "5 to 12 players, no download and no setup to configure.",
        "lede": "EpicMafia gave a generation of players hundreds of roles and thousands of setups. "
                "If you are looking for somewhere to play now, here is an honest comparison.",
        "points": [
            ("What EpicMafia did well",
             "Depth, and a very great deal of it. Hundreds of roles, community setups, and a "
             "culture that took the game seriously. Nothing here matches that catalogue, and it "
             "would be silly to pretend otherwise."),
            ("What is different here",
             "Voice is part of the game rather than something you arrange in a separate call, and "
             "the server runs the night so nobody moderates. The role list is deliberately small — "
             "eight roles that have been balanced against each other at every player count, rather "
             "than a catalogue to configure."),
            ("Which you want",
             "If you want to build an elaborate custom setup, you want the deep catalogue. If you "
             "want to talk to seven other people and argue about who is lying, without configuring "
             "anything first, start here."),
        ],
    },
    {
        "slug": "town-of-salem",
        "name": "Town of Salem",
        "title": "A Town of Salem Alternative With Voice | RPS Mafia",
        "desc": "Looking for a Town of Salem alternative? Free browser Mafia with real voice chat, "
                "5 to 12 players, no download and no accounts to manage.",
        "lede": "Town of Salem is the biggest name in the category and where a lot of people first "
                "met the genre. This is what is different here.",
        "points": [
            ("What Town of Salem did well",
             "Scale, a huge role roster and years of accumulated community. It is a full product "
             "with a long history, and its role list is far larger than this one."),
            ("What is different here",
             "It is played by voice rather than by typing, which changes the game completely — "
             "bluffing out loud is a different skill from bluffing in a chat box. It runs in a "
             "browser with nothing to install, tables are five to twelve rather than fifteen, and "
             "there is no account to manage before you play."),
            ("Which you want",
             "If you like the text-chat format and the deep role list, stay where you are. If the "
             "part you actually enjoy is arguing with people out loud, this is built for that."),
        ],
    },
]


def build_vs() -> None:
    for v in VS:
        sections = "".join(
            f"<section><h2>{e(h)}</h2><p>{e(p)}</p></section>" for h, p in v["points"]
        )
        body = f"""
<section class="hero">
  <p class="eyebrow">Comparison</p>
  <h1>If you played {e(v['name'])}</h1>
  <p class="lede">{e(v['lede'])}</p>
</section>
{sections}
<section>
  <h2>What you get here</h2>
  <ul>
    <li>Free, in the browser, with nothing to install.</li>
    <li>Voice built into the game — no separate call to organise.</li>
    <li>Five to twelve players, with a <a href="/setups/">balanced setup</a> at every size.</li>
    <li>No moderator, because the server runs the night.</li>
    <li><a href="/game-nights/">Game nights</a> if you do not have a group.</li>
  </ul>
  <div class="actions">
    <a class="btn btn-primary" href="{C.PLAY}">Play a game</a>
    <a class="btn btn-ghost" href="/how-to-play/">Read the rules</a>
  </div>
</section>
"""
        write(f"vs/{v['slug']}/index.html", layout(
            path=f"/vs/{v['slug']}/",
            title=v["title"], description=v["desc"], body=body,
            trail=[("/", "Home"), ("", f"vs {v['name']}")], priority="0.6",
        ))


# ==================================================================================================
# Legal — mirrored from legal.neuera.app, which is the source of truth
# ==================================================================================================

LEGAL = {
    "privacy": {
        "source": "https://legal.neuera.app/rpsmafia/privacy/",
        "label": "Privacy Policy",
        "title": "Privacy Policy | RPS Mafia",
        "desc": "What RPS Mafia records and what it does not. Anonymous accounts by default, "
                "voice never recorded, and no analytics or advertising of any kind.",
    },
    "terms": {
        "source": "https://legal.neuera.app/rpsmafia/terms/",
        "label": "Terms of Use",
        "title": "Terms of Use | RPS Mafia",
        "desc": "The rules for playing RPS Mafia: who may play, how to behave in a voice game "
                "with strangers, and how reports and blocks work.",
    },
}

CACHE = Path(__file__).resolve().parent / "legal_cache"
ARTICLE_RE = re.compile(
    r'<article\s+class="legal-document current-document"[\s\S]*?</article>', re.I)
VERSION_RE = re.compile(r'Version:\s*<time datetime="(\d{4}-\d{2}-\d{2})"', re.I)


def legal_version(html_text: str, where: str) -> str:
    """The document's version date (YYYY-MM-DD), read from its version badge."""
    m = VERSION_RE.search(html_text)
    if not m:
        raise SystemExit(f"no 'Version: <time datetime=…>' in {where}")
    return m.group(1)


def fetch_legal(meta: dict) -> str:
    """The current document's <article> from the hub. Fails loudly rather than return nothing."""
    import urllib.request

    req = urllib.request.Request(meta["source"], headers={"User-Agent": "rpsociety.app build"})
    with urllib.request.urlopen(req, timeout=30) as r:
        if r.status != 200:
            raise SystemExit(f"legal: {meta['source']} returned {r.status}")
        html_text = r.read().decode("utf-8")
    m = ARTICLE_RE.search(html_text)
    if not m:
        # Fail loudly. A silently empty legal page is worse than a failed build.
        raise SystemExit(f"legal: no current-document article at {meta['source']}")
    return m.group(0)


def check_legal() -> int:
    """Compare the cached copies' versions with the hub's. Exit status 1 if a copy is behind.

    This reaches the network, so it is a separate flag (--check-legal) and not part of an
    ordinary build; --sync-legal runs it implicitly by fetching the current text.
    """
    stale = 0
    for kind, meta in LEGAL.items():
        cached = CACHE / f"{kind}.html"
        have = legal_version(cached.read_text(encoding="utf-8"), str(cached)) \
            if cached.exists() else "none"
        hub = legal_version(fetch_legal(meta), meta["source"])
        if have == "none" or have < hub:
            stale += 1
            print(f"  {kind}: cached copy is {have}, the hub publishes {hub} — "
                  f"run: python3 site/build.py --sync-legal")
        else:
            print(f"  {kind}: {have} (current)")
    return 1 if stale else 0


def sync_legal() -> None:
    """Re-fetch both documents from legal.neuera.app into the local cache.

    The cache is committed, so the mirrored text is reviewable in a diff and an ordinary build
    needs no network. Run this when a policy is republished; the build itself never fetches.
    """
    CACHE.mkdir(parents=True, exist_ok=True)
    for kind, meta in LEGAL.items():
        body = fetch_legal(meta)
        cached = CACHE / f"{kind}.html"
        if cached.exists():
            # Never replace a newer copy with an older one (a stale hub cache, a rollback).
            have = legal_version(cached.read_text(encoding="utf-8"), str(cached))
            got = legal_version(body, meta["source"])
            if got < have:
                raise SystemExit(f"sync_legal: {meta['source']} serves {got}, older than the "
                                 f"cached {have}; not overwriting")

        # Defence in depth: the mirrored fragment must carry no behaviour of its own.
        body = re.sub(r"<script[\s\S]*?</script>", "", body, flags=re.I)
        body = re.sub(r'\son\w+="[^"]*"', "", body, flags=re.I)
        # Point cross-references at this site's own copies, keeping any #fragment...
        body = re.sub(r'https://legal\.neuera\.app/rpsmafia/(privacy|terms)/(?=[#"])', r"/\1/", body)
        body = re.sub(r'href="/rpsmafia/(privacy|terms)/(?=[#"])', r'href="/\1/', body)
        # ...but keep the version history on the hub, which is the only place it exists.
        body = body.replace('href="./archive.html"',
                            f'href="{meta["source"]}archive.html"')
        # Relative links to other parts of the legal site would 404 here.
        body = body.replace('href="/data/"', 'href="https://legal.neuera.app/data/"')

        # Anything still pointing into /rpsmafia/ on this host would 404 here.
        left = re.findall(r'href="/rpsmafia/[^"]*"', body)
        if left:
            raise SystemExit(f"sync_legal: unrewritten hub links in {kind}: {sorted(set(left))}")

        cached.write_text(body, encoding="utf-8")
        print(f"  synced {kind} from {meta['source']} ({len(body):,} bytes)")


def build_legal() -> None:
    for kind, meta in LEGAL.items():
        cached = CACHE / f"{kind}.html"
        if not cached.exists():
            raise SystemExit(
                f"missing {cached.relative_to(ROOT)} — run: python3 site/build.py --sync-legal")
        body = cached.read_text(encoding="utf-8")

        page = f"""
<section class="hero">
  <p class="eyebrow">Legal</p>
  <h1>{meta['label']}</h1>
</section>

<section class="legal">
{body}
  <p class="note">This document is published at
  <a href="{meta['source']}">legal.neuera.app/rpsmafia/{kind}</a>, which is its source of truth and
  where every past version stays readable. The copy above is mirrored from it.</p>
</section>
"""
        write(f"{kind}/index.html", layout(
            path=f"/{kind}/",
            title=meta["title"], description=meta["desc"], body=page,
            trail=[("/", "Home"), ("", meta["label"])],
            priority="0.3", canonical=meta["source"],
        ))
        # The canonical belongs to the hub, so this URL must not appear in our sitemap.
        PAGES[:] = [p for p in PAGES if p["path"] != f"/{kind}/"]


def build_404() -> None:
    write("404.html", layout(
        path="/404.html",
        title="Page not found | RPS Mafia",
        description="That page does not exist.",
        # GitHub Pages also serves this file at its own address, with a 200.
        head_extra='<meta name="robots" content="noindex">',
        body=f"""
<section class="hero">
  <h1>Nothing here.</h1>
  <p class="lede">That page does not exist — but the game does.</p>
  <div class="actions">
    <a class="btn btn-primary" href="{DEALER}">Deal roles</a>
    <a class="btn btn-ghost" href="/">Back to the start</a>
  </div>
  <p><a href="/how-to-play/">How to play</a> · <a href="/roles/">Roles</a> ·
     <a href="/setups/">Setups</a> · <a href="/game-nights/">Game nights</a></p>
</section>
""",
    ))
    # 404 is not a page anyone should be sent to from a sitemap.
    PAGES[:] = [p for p in PAGES if p["path"] != "/404.html"]


def last_modified(path: str) -> str:
    """The date a page's content last actually changed, from git.

    Google reads `lastmod` and ignores `changefreq` and `priority` entirely, so this is the only
    hint in the file worth getting right. Taking it from the build clock would mark all 25 pages
    as changed on every deploy, which teaches a crawler to distrust the field; taking it from git
    means a page is dated when its content moved.
    """
    rel = ("index.html" if path == "/" else path.lstrip("/")
           if path.endswith(".html") else path.strip("/") + "/index.html")
    try:
        out = subprocess.run(["git", "log", "-1", "--format=%cs", "--", rel],
                             cwd=ROOT, capture_output=True, text=True, timeout=10).stdout.strip()
        if out:
            return out
    except Exception:
        pass
    return datetime.date.today().isoformat()


# IndexNow lets a site tell search engines a URL changed, instead of waiting to be crawled.
# Bing, Yandex, Seznam and Naver consume it; Google does not participate. It needs no account —
# only this key, published at /<key>.txt so the engine can confirm we own the domain.
INDEXNOW_KEY = "8d5d15f7373c8f08f29d4065809e4b94"


def build_indexnow_key() -> None:
    write(f"{INDEXNOW_KEY}.txt", INDEXNOW_KEY + "\n")


def submit_indexnow() -> None:
    """Tell the participating engines that every page in the sitemap is current.

    Run with --ping after a deploy. Deliberately not part of an ordinary build: this reaches out
    to a third party, and a build should not have side effects beyond writing files.
    """
    import urllib.request

    urls = [C.SITE + p["path"] for p in PAGES]
    payload = json.dumps({
        "host": C.SITE.replace("https://", ""),
        "key": INDEXNOW_KEY,
        "keyLocation": f"{C.SITE}/{INDEXNOW_KEY}.txt",
        "urlList": urls,
    }).encode()
    req = urllib.request.Request(
        "https://api.indexnow.org/indexnow", data=payload,
        headers={"Content-Type": "application/json; charset=utf-8"})
    with urllib.request.urlopen(req, timeout=30) as r:
        print(f"  IndexNow: HTTP {r.status} for {len(urls)} URLs")


def build_sitemap_and_robots() -> None:
    seen, urls = set(), []
    for p in PAGES:
        if p["path"] in seen:
            continue
        seen.add(p["path"])
        urls.append(
            f"  <url><loc>{C.SITE}{p['path']}</loc>"
            f"<lastmod>{last_modified(p['path'])}</lastmod></url>"
        )
    write("sitemap.xml",
          '<?xml version="1.0" encoding="UTF-8"?>\n'
          '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'
          + "\n".join(urls) + "\n</urlset>\n")

    write("robots.txt",
          "User-agent: *\n"
          "Allow: /\n"
          "\n"
          f"Sitemap: {C.SITE}/sitemap.xml\n")


def check_css(css: str) -> None:
    """Fail loudly on an unterminated comment.

    The stylesheet is a single string, so one missing `*/` comments out every rule after it and
    nothing complains — the page just quietly loses its layout from that point down. This has
    happened once already.
    """
    opens, closes = css.count("/*"), css.count("*/")
    if opens != closes:
        i = css.rfind("/*")
        raise SystemExit(
            f"site.css: {opens} '/*' but {closes} '*/'. Everything after this is commented out:\n"
            f"  {css[i:i + 70]!r}")


def main() -> int:
    if "--check-legal" in sys.argv:
        return check_legal()
    if "--sync-legal" in sys.argv:
        sync_legal()
    check_css(CSS)
    write("assets/site.css", CSS)
    build_tool_assets()
    build_home()
    build_how_to_play()
    build_roles()
    build_setups()
    build_game_nights()
    build_glossary()
    build_about()
    build_generator()
    build_narrator_script()
    build_printable_cards()
    build_werewolf()
    build_vs()
    build_legal()
    build_indexnow_key()
    build_404()
    build_sitemap_and_robots()

    if "--ping" in sys.argv:
        submit_indexnow()

    print(f"{len(PAGES)} pages")
    if not _changed:
        print("everything already up to date")
        return 0
    verb = "would change" if CHECK else "wrote"
    print(f"{verb} {len(_changed)} file(s)")
    for f in sorted(_changed):
        print(f"  {f}")
    return 1 if CHECK else 0


if __name__ == "__main__":
    raise SystemExit(main())
