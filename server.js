const http = require("http");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { randomUUID } = require("crypto");

const portArg = process.argv.find(arg => arg.startsWith("--port="));
const port = Number(portArg ? portArg.split("=")[1] : process.env.PORT || 3000);
const host = process.env.HOST || "0.0.0.0";
const publicDir = path.join(__dirname, "public");
const rooms = new Map();

const mimeTypes = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg"
};

function getRoom(id) {
  if (!rooms.has(id)) {
    rooms.set(id, {
      id,
      video: null,
      status: "paused",
      position: 0,
      updatedAt: Date.now(),
      host: null,
      messages: [],
      viewers: new Map(),
      clients: new Set()
    });
  }
  return rooms.get(id);
}

function publicState(room) {
  return {
    id: room.id,
    video: room.video,
    status: room.status,
    position: room.position,
    updatedAt: room.updatedAt,
    host: room.host,
    messages: room.messages.slice(-60),
    viewers: Array.from(room.viewers.values())
  };
}

function sendJson(res, status, data) {
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store"
  });
  res.end(JSON.stringify(data));
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let body = "";
    req.on("data", chunk => {
      body += chunk;
      if (body.length > 1_000_000) {
        req.destroy();
        reject(new Error("Body too large"));
      }
    });
    req.on("end", () => {
      try {
        resolve(body ? JSON.parse(body) : {});
      } catch (error) {
        reject(error);
      }
    });
  });
}

function publish(room, event, data) {
  const payload = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const client of room.clients) {
    client.write(payload);
  }
}

function touchViewer(room, viewer) {
  if (!viewer || !viewer.id) return;
  room.viewers.set(viewer.id, {
    id: viewer.id,
    name: String(viewer.name || "访客").slice(0, 24),
    color: String(viewer.color || "#ef6f6c").slice(0, 24),
    position: Number(viewer.position || 0),
    status: viewer.status === "playing" ? "playing" : "paused",
    lastSeen: Date.now()
  });
}

function cleanupViewers(room) {
  const staleBefore = Date.now() - 45_000;
  for (const [id, viewer] of room.viewers) {
    if (viewer.lastSeen < staleBefore) room.viewers.delete(id);
  }
}

function routeApi(req, res, url) {
  const match = url.pathname.match(/^\/api\/rooms\/([^/]+)(?:\/([^/]+))?$/);
  if (!match) return false;

  const roomId = decodeURIComponent(match[1]).replace(/[^\w-]/g, "").slice(0, 40);
  const action = match[2] || "state";
  const room = getRoom(roomId || "lounge");
  cleanupViewers(room);

  if (req.method === "GET" && action === "state") {
    sendJson(res, 200, publicState(room));
    return true;
  }

  if (req.method === "GET" && action === "events") {
    res.writeHead(200, {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no"
    });
    res.write(`event: state\ndata: ${JSON.stringify(publicState(room))}\n\n`);
    room.clients.add(res);
    req.on("close", () => room.clients.delete(res));
    return true;
  }

  if (req.method === "POST" && action === "action") {
    readBody(req)
      .then(body => {
        touchViewer(room, body.viewer);

        if (body.type === "video") {
          room.video = body.video || null;
          room.status = "paused";
          room.position = 0;
          room.updatedAt = Date.now();
          room.host = body.viewer?.id || room.host;
        }

        if (body.type === "playback") {
          room.status = body.status === "playing" ? "playing" : "paused";
          room.position = Math.max(0, Number(body.position || 0));
          room.updatedAt = Date.now();
          room.host = body.viewer?.id || room.host;
        }

        if (body.type === "presence") {
          // Presence is handled by touchViewer.
        }

        if (body.type === "message") {
          room.messages.push({
            id: randomUUID(),
            name: String(body.viewer?.name || "访客").slice(0, 24),
            color: String(body.viewer?.color || "#ef6f6c").slice(0, 24),
            text: String(body.text || "").trim().slice(0, 300),
            createdAt: Date.now()
          });
          room.messages = room.messages.slice(-80);
        }

        const state = publicState(room);
        publish(room, "state", state);
        sendJson(res, 200, state);
      })
      .catch(() => sendJson(res, 400, { error: "Invalid request body" }));
    return true;
  }

  return false;
}

function serveStatic(req, res, url) {
  const requested = url.pathname === "/" ? "/index.html" : url.pathname;
  const filePath = path.normalize(path.join(publicDir, requested));

  if (!filePath.startsWith(publicDir)) {
    res.writeHead(403);
    res.end("Forbidden");
    return;
  }

  fs.readFile(filePath, (error, data) => {
    if (error) {
      fs.readFile(path.join(publicDir, "index.html"), (fallbackError, fallbackData) => {
        if (fallbackError) {
          res.writeHead(404);
          res.end("Not found");
          return;
        }
        res.writeHead(200, { "Content-Type": mimeTypes[".html"] });
        res.end(fallbackData);
      });
      return;
    }

    const ext = path.extname(filePath).toLowerCase();
    res.writeHead(200, { "Content-Type": mimeTypes[ext] || "application/octet-stream" });
    res.end(data);
  });
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || "localhost"}`);
  if (routeApi(req, res, url)) return;
  serveStatic(req, res, url);
});

server.listen(port, host, () => {
  console.log(`Bili Together is running at http://localhost:${port}`);
  for (const address of getLanAddresses()) {
    console.log(`Phone / iPad URL: http://${address}:${port}`);
  }
});

function getLanAddresses() {
  const addresses = [];
  for (const list of Object.values(os.networkInterfaces())) {
    for (const item of list || []) {
      if (item.family === "IPv4" && !item.internal) {
        addresses.push(item.address);
      }
    }
  }
  return addresses;
}
