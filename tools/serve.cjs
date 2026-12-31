const http = require("node:http");
const { readFile } = require("node:fs/promises");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const assets = new Map([
  ["/", ["index.html", "text/html"]],
  ["/index.html", ["index.html", "text/html"]],
  ["/styles.css", ["styles.css", "text/css"]],
  ["/music.js", ["music.js", "text/javascript"]],
  ["/session.js", ["session.js", "text/javascript"]],
  ["/audio.js", ["audio.js", "text/javascript"]],
  ["/vocals.js", ["vocals.js", "text/javascript"]],
  ["/app.js", ["app.js", "text/javascript"]],
  ["/pwa.js", ["pwa.js", "text/javascript"]],
  ["/sw.js", ["sw.js", "text/javascript"]],
  ["/manifest.webmanifest", ["manifest.webmanifest", "application/manifest+json"]],
  ["/icons/apple-touch-icon.png", [path.join("icons", "apple-touch-icon.png"), "image/png"]],
  ["/icons/icon-192.png", [path.join("icons", "icon-192.png"), "image/png"]],
  ["/icons/icon-512.png", [path.join("icons", "icon-512.png"), "image/png"]],
]);

function createServer(basePath = "/") {
  return http.createServer(async (request, response) => {
    if (!["GET", "HEAD"].includes(request.method)) {
      response.writeHead(405, { Allow: "GET, HEAD" });
      response.end("Method not allowed");
      return;
    }
    const pathname = new URL(request.url, "http://127.0.0.1").pathname;
    const asset = pathname.startsWith(basePath) ? assets.get(`/${pathname.slice(basePath.length)}`) : undefined;
    if (!asset) {
      response.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
      response.end("Not found");
      return;
    }
    try {
      const body = await readFile(path.join(root, asset[0]));
      response.writeHead(200, {
        "Content-Type": `${asset[1]}; charset=utf-8`,
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      });
      response.end(request.method === "HEAD" ? undefined : body);
    } catch (error) {
      console.error(`Could not serve ${asset[0]}:`, error);
      response.writeHead(500, { "Content-Type": "text/plain; charset=utf-8" });
      response.end("Could not load this app file. Check the server output.");
    }
  });
}

module.exports = { createServer };

if (require.main === module) {
  const server = createServer();
  server.on("error", (error) => {
    console.error("Could not start Chordroom:", error);
    process.exitCode = 1;
  });
  server.listen(0, "127.0.0.1", () => {
    console.log(`Chordroom is ready at http://127.0.0.1:${server.address().port}`);
  });
}
