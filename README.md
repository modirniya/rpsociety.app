# rpsociety.app

The marketing and content site for **RPS Mafia** — free browser Mafia with voice built in.

- Hosting: **GitHub Pages** from `main` (root). Custom domain via the `CNAME` file → `rpsociety.app`.
- The game itself lives at `play.rpsociety.app` (Fly.io, private repo `rp-society`).
- Deploy = push to `main`.

## The site is generated

**Do not edit the HTML in this repository.** Every page is written by `site/build.py` from the copy
and data in `site/content.py`, and the next build overwrites anything edited by hand.

```bash
python3 site/build.py            # regenerate every page
python3 site/build.py --check    # report drift, write nothing (exit 1 if stale)
```

That produces 26 pages, `sitemap.xml` and `robots.txt`. There is no build dependency beyond the
Python standard library, and no framework — the site is a few dozen static documents, which is the
cheapest way to keep it fast and crawlable.

### Tests

```bash
node --test site/test_deck.js       # the deck: roles, make-up, shuffle, teammates
node --test site/test_screens.js    # the role generator's screens; needs Playwright with Chromium
npm i --no-save zxing-wasm@3.1.9 jsqr@1.4.0   # the code readers, for the two below only
node --test site/test_scan.js       # every code, photographed by a simulated camera and opened on another phone
node --test site/test_webkit.js     # the same tool in WebKit, the engine on every iPhone
node --test site/test_hard.js       # two tabs, killed pages, bad networks, old saved data, random tapping
node --test site/test_site.js       # every page: links, deals, what it loads, phone to desktop
```

`test_webkit.js` needs `apt-get install webkit2gtk-driver xvfb`, and is skipped with a message where
that is missing. The simulated camera (`site/camera.js`) tilts, turns, blurs, dims and shrinks the
code as the screen shows it, then reads it with a decoder unrelated to the one that drew it. It is
not Apple's or Google's own camera app, which can't be run here.

### Roles on players' own phones

`/card/` is the page a player's code opens. Their name, role and team are in the address after `#`,
which browsers do not send to a server, so GitHub Pages never receives them. The payload is encoded
in `site/js/deck.js` (`packCard`) and is **not encrypted**: whoever has a link can read it. Every link
in a deal has the same length, so the look of a code says nothing about the role. The page is not
indexed and is not in the sitemap.

### What is where

| Path | Holds |
|---|---|
| `site/content.py` | All copy, the role definitions and the setup ladder |
| `site/build.py` | Layout, stylesheet, page builders, sitemap |
| `index.html`, `roles/`, `setups/`, … | Generated output — GitHub Pages serves these |
| `site/js/` | The role generator's scripts; `qrcode.js` is a vendored MIT library |
| `assets/` | Icons, also generated (see below), and the served copy of `site/js/` |

### The rules content must match the engine

The role and setup pages state exactly what the server deals. That accuracy is the whole reason
those pages can outrank a wiki, so if a role or a distribution changes in the game, change
`site/content.py` to match. Only roles production actually deals get pages — Mayor, Psychiatrist and
Negotiator are implemented but gated off, and are mentioned rather than given pages of their own.

## Legal documents

`/privacy/` and `/terms/` are **mirrored** from `legal.neuera.app/rpsmafia/`, which is the source
of truth and the only place version history lives. Both pages set their canonical to the hub and are
deliberately excluded from `sitemap.xml`, so this site never lists a URL whose canonical points
elsewhere.

```bash
python3 site/build.py --sync-legal    # re-fetch both documents into site/legal_cache/
python3 site/build.py --check-legal   # exit 1 if a cached copy's version is older than the hub's
```

`--check-legal` reaches the network, so it is not part of an ordinary build; run it before a
deploy. `--sync-legal` refuses to replace a newer cached copy with an older one, and fails if any
link into `/rpsmafia/` (which does not exist on this site) is left unrewritten.

The fetched fragments are committed under `site/legal_cache/`, so an ordinary build needs no
network and any change to the mirrored text shows up in a diff for review. Run the sync after a
policy is republished on the hub. To change a policy, edit it in the `neuera-legal` repository, not
here.

## Fonts

Self-hosted in `assets/fonts/`, declared by `assets/fonts.css`. Loading them from Google's CDN
sends every visitor's IP address to Google, which is a transfer that would then have to be
disclosed. The site currently makes **no third-party requests at all**.

## Icons

`assets/` is generated too, from the brand masters in the app repo
(`rp-society/mvp/brand/`); regenerate with `python3 brand/generate_icons.py` from there, which writes
into this repo as well. Edit the masters, never the output.
