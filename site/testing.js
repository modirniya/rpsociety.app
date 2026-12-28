// Shared by the browser tests: serves the built site from this folder, on a port of its own.
const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.resolve(__dirname, "..");
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".woff2": "font/woff2",
  ".png": "image/png", ".webmanifest": "application/manifest+json" };

/** `site.broken` is what a test sets to spoil the network: a function from an address to a status
 *  code, "hang" to never answer, or nothing to serve the page as usual.
 *  @returns {Promise<{base: string, requests: string[], broken: Function|null, close: () => void}>} */
async function serve() {
  const site = { requests: [], broken: null };
  const server = http.createServer((req, res) => {
    site.requests.push(req.url);
    const fault = site.broken && site.broken(req.url);
    if (fault === "hang") return;
    if (fault) { res.writeHead(fault, { "content-type": "text/html" }); return res.end("<h1>Something went wrong</h1>"); }
    let p = path.normalize(decodeURIComponent(req.url.split("?")[0]));
    if (p.endsWith("/")) p += "index.html";
    fs.readFile(path.join(ROOT, p), (err, data) => {
      res.writeHead(err ? 404 : 200, { "content-type": TYPES[path.extname(p)] || "text/plain" });
      res.end(err ? "not found" : data);
    });
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  site.base = `http://127.0.0.1:${server.address().port}`;
  site.close = () => { server.closeAllConnections(); server.close(); };
  return site;
}

module.exports = { serve, ROOT };
