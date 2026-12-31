// A phone-sized window of WebKit, the engine every iPhone browser uses, driven over WebDriver.
// On Debian or Ubuntu: `apt-get install webkit2gtk-driver xvfb`.
const { spawn } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const ELEMENT = "element-6066-11e4-a52e-4f735466cecf";
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

function find(name, dirs) { return dirs.map((d) => path.join(d, name)).find((f) => fs.existsSync(f)); }
function lib(name) {
  const root = "/usr/lib";
  for (const arch of fs.existsSync(root) ? fs.readdirSync(root) : [])
    for (const v of ["webkit2gtk-4.1", "webkitgtk-6.0", "webkit2gtk-4.0"]) {
      const f = path.join(root, arch, v, name);
      if (fs.existsSync(f)) return f;
    }
}

/** What is missing to run WebKit here, or null. */
function missing() {
  const bins = (process.env.PATH || "").split(":");
  return !find("WebKitWebDriver", bins) || !lib("MiniBrowser") ? "webkit2gtk-driver" : !find("Xvfb", bins) ? "xvfb" : null;
}

/** The window fills a screen the size of a phone's, at `scale` screen pixels to one of the page's. */
async function launch({ width = 390, height = 844, scale = 3 } = {}) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "webkit-"));
  const xvfb = spawn("Xvfb", ["-displayfd", "1", "-screen", "0", `${width * scale}x${height * scale}x24`, "-nolisten", "tcp"], { stdio: ["ignore", "pipe", "ignore"] });
  const display = await new Promise((ok, no) => {
    xvfb.stdout.once("data", (d) => ok(":" + String(d).trim()));
    xvfb.once("exit", () => no(new Error("Xvfb did not start")));
  });
  const port = 20000 + (process.pid % 20000);
  const driver = spawn("WebKitWebDriver", [`--port=${port}`], { stdio: "ignore",
    env: { ...process.env, DISPLAY: display, HOME: home, XDG_DATA_HOME: home, XDG_CACHE_HOME: home, GDK_BACKEND: "x11", GDK_SCALE: String(scale),
      WEBKIT_DISABLE_COMPOSITING_MODE: "1", LIBGL_ALWAYS_SOFTWARE: "1", http_proxy: "", https_proxy: "", HTTP_PROXY: "", HTTPS_PROXY: "" } });
  const stop = () => { driver.kill(); xvfb.kill(); fs.rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); };

  async function call(method, url, body) {
    const res = await fetch(`http://127.0.0.1:${port}${url}`, { method, headers: { "content-type": "application/json" },
      body: method === "POST" ? JSON.stringify(body || {}) : undefined });
    const { value } = await res.json();
    if (value && value.error) throw new Error(`${value.error}: ${value.message}`);
    return value;
  }
  try {
    for (let i = 0; ; i++) {
      try { await call("GET", "/status"); break; } catch (e) { if (i > 50) throw e; await wait(100); }
    }
    const made = await call("POST", "/session", { capabilities: { alwaysMatch: {
      "webkitgtk:browserOptions": { binary: lib("MiniBrowser"), args: ["--automation", "--full-screen"] } } } });
    const s = `/session/${made.sessionId}`;
    await call("POST", `${s}/window/rect`, { x: 0, y: 0, width, height });
    const element = async (css) => {
      await run("document.querySelector(arguments[0]).scrollIntoView({ block: 'center', behavior: 'instant' });", css);
      return (await call("POST", `${s}/element`, { using: "css selector", value: css }))[ELEMENT];
    };
    const run = (script, ...args) => call("POST", `${s}/execute/sync`, { script, args });
    return {
      name: `${made.capabilities.browserName} ${made.capabilities.browserVersion}`,
      goto: async (url) => { await call("POST", `${s}/url`, { url: "about:blank" }); await call("POST", `${s}/url`, { url }); },
      reload: () => call("POST", `${s}/refresh`),
      run,
      /** A real press on the middle of the element, not a scripted click(). */
      click: async (css) => { await call("POST", `${s}/element/${await element(css)}/click`); },
      /** Press and keep pressing. */
      hold: async (css, ms) => {
        const origin = { [ELEMENT]: await element(css) };
        await call("POST", `${s}/actions`, { actions: [{ type: "pointer", id: "finger", parameters: { pointerType: "mouse" }, actions: [
          { type: "pointerMove", duration: 0, origin, x: 0, y: 0 }, { type: "pointerDown", button: 0 },
          { type: "pause", duration: ms }, { type: "pointerUp", button: 0 }] }] });
      },
      /** A picture of the element as the screen shows it, as base64 PNG. */
      shot: async (css) => call("GET", `${s}/element/${await element(css)}/screenshot`),
      text: (css) => run("const e = document.querySelector(arguments[0]); return e && e.innerText;", css),
      count: (css) => run("return document.querySelectorAll(arguments[0]).length;", css),
      close: async () => { try { await call("DELETE", s); } finally { stop(); } },
    };
  } catch (e) { stop(); throw e; }
}

module.exports = { launch, missing };
