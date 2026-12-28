// Shared by the browser tests: serves the built site from this folder, on a port of its own.
const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.resolve(__dirname, "..");
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".woff2": "font/woff2",
  ".png": "image/png", ".webmanifest": "application/manifest+json" };

/** @returns {Promise<{base: string, requests: string[], close: () => void}>} */
async function serve() {
  const requests = [];
  const server = http.createServer((req, res) => {
    requests.push(req.url);
    let p = path.normalize(decodeURIComponent(req.url.split("?")[0]));
    if (p.endsWith("/")) p += "index.html";
    fs.readFile(path.join(ROOT, p), (err, data) => {
      res.writeHead(err ? 404 : 200, { "content-type": TYPES[path.extname(p)] || "text/plain" });
      res.end(err ? "not found" : data);
    });
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  return { base: `http://127.0.0.1:${server.address().port}`, requests, close: () => { server.closeAllConnections(); server.close(); } };
}

module.exports = { serve };
