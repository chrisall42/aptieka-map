// Small local web server for trying the site on your computer.
// It only serves the files in this folder; it doesn't fetch anything from other websites.
// Start it from the project folder:  node server.js   then open http://localhost:8000
// (A localhost address is needed for the "my location" button to work.)

const http = require("http");
const fs = require("fs");
const path = require("path");

const PORT = Number(process.env.PORT) || 8000;
const ROOT = __dirname;

const TYPES = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8", ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml", ".png": "image/png", ".ico": "image/x-icon",
  ".webmanifest": "application/manifest+json; charset=utf-8", ".md": "text/plain; charset=utf-8"
};

http.createServer((req, res) => {
  if (req.method !== "GET") { res.writeHead(405); return res.end(); }
  let rel = decodeURIComponent(new URL(req.url, "http://localhost").pathname);
  if (rel === "/") rel = "/index.html";
  const file = path.normalize(path.join(ROOT, rel));
  const inside = file.startsWith(ROOT + path.sep);
  const hidden = path.relative(ROOT, file).split(path.sep).some((part) => part.startsWith("."));
  if (!inside || hidden) { res.writeHead(404); return res.end("Not found"); }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404); return res.end("Not found"); }
    res.writeHead(200, { "Content-Type": TYPES[path.extname(file)] || "application/octet-stream" });
    res.end(data);
  });
}).listen(PORT, () => {
  console.log("Aptieka map running at http://localhost:" + PORT + "  (Ctrl+C to stop)");
});
