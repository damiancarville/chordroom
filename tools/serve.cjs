const http = require("node:http");
const { readFile } = require("node:fs/promises");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const assets = new Map([
  ["/", ["index.html", "text/html"]],
  ["/index.html", ["index.html", "text/html"]],
  ["/styles.css", ["styles.css", "text/css"]],
  ["/music.js", ["music.js", "text/javascript"]],
  ["/audio.js", ["audio.js", "text/javascript"]],
  ["/app.js", ["app.js", "text/javascript"]],
]);

const server = http.createServer(async (request, response) => {
  if (!["GET", "HEAD"].includes(request.method)) {
    response.writeHead(405, { Allow: "GET, HEAD" });
    response.end("Method not allowed");
    return;
  }
  const asset = assets.get(new URL(request.url, "http://127.0.0.1").pathname);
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

server.on("error", (error) => {
  console.error("Could not start Chordroom:", error);
  process.exitCode = 1;
});
server.listen(0, "127.0.0.1", () => {
  console.log(`Chordroom is ready at http://127.0.0.1:${server.address().port}`);
});
