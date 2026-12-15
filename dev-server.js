// Servidor local para testar no PC: serve os arquivos estáticos e roda
// api/resolve.js como o Vercel faria. Uso: node dev-server.js  (porta 5173)
// Não é usado em produção.
const http = require("http");
const fs = require("fs");
const path = require("path");
const resolveHandler = require("./api/resolve.js");

const PORT = Number(process.env.PORT) || 5173;
const ROOT = __dirname;
const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".webmanifest": "application/manifest+json",
  ".json": "application/json",
};

http
  .createServer((req, res) => {
    const { pathname } = new URL(req.url, "http://localhost");
    if (pathname === "/api/resolve") return resolveHandler(req, res);

    const file = path.join(ROOT, pathname === "/" ? "index.html" : decodeURIComponent(pathname));
    if (!file.startsWith(ROOT) || file.includes(`${path.sep}.`)) {
      res.statusCode = 404;
      return res.end("Not found");
    }
    fs.readFile(file, (err, data) => {
      if (err) {
        res.statusCode = 404;
        return res.end("Not found");
      }
      res.setHeader("Content-Type", TYPES[path.extname(file)] || "application/octet-stream");
      res.setHeader("Cache-Control", "no-cache");
      res.end(data);
    });
  })
  .listen(PORT, () => console.log(`http://localhost:${PORT}`));
