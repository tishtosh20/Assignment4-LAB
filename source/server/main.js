/**
 * Assignment 4 collaboration server (Node.js + ws).
 * Owns two-person rooms, object snapshots, drag locks, and physics-host selection.
 * Adapted from the class template; water rendering runs in each browser.
 */
import { createServer } from "node:http";
import { randomUUID } from "node:crypto";
import { WebSocket, WebSocketServer } from "ws";

const PORT = process.env.PORT ?? 3000;
const MAX_USERS = 2;
// Each room owns its members and shared objects. Browsers never choose ownership.
const rooms = new Map();
const httpServer = createServer();
const socketServer = new WebSocketServer({ server: httpServer });
const FLOAT_TYPES = new Set(["duck", "donut", "boat"]);

/** Encode messages once here and skip connections that have already closed. */
function sendMessage(socket, message) {
  if (socket.readyState === WebSocket.OPEN)
    socket.send(JSON.stringify(message));
}
/** Keep every event inside its session; optionally exclude its local creator. */
function broadcast(room, message, except = null) {
  for (const socket of room.members) {
    if (socket !== except) sendMessage(socket, message);
  }
}
// Elect one visible browser to sample its GPU water. Epochs reject old-host frames.
function electPhysicsHost(room) {
  const members = [...room.members];
  const visible = members.filter((socket) => socket.visible);
  const candidates = visible.length ? visible : members;
  const next = candidates.includes(room.host)
    ? room.host
    : (candidates[0] ?? null);
  if (next === room.host) return;
  room.host = next;
  room.epoch += 1;
  for (const socket of room.members) {
    sendMessage(socket, {
      type: "physics_role",
      isHost: socket === room.host,
      epoch: room.epoch,
    });
  }
  shareObjects(room);
}
/** Refresh the participant count and tell each browser whether it runs physics. */
function updateRoom(room) {
  broadcast(room, { type: "presence", count: room.members.size });
  electPhysicsHost(room);
  // New members also need their role when the existing host stays the same.
  for (const socket of room.members) {
    sendMessage(socket, {
      type: "physics_role",
      isHost: socket === room.host,
      epoch: room.epoch,
    });
  }
}
/** Full snapshots make joining late and recovering a physics host straightforward. */
function shareObjects(room) {
  broadcast(room, { type: "objects", objects: [...room.objects.values()] });
}
/** x/z are fractions of the pool, so different screen sizes share positions. */
function validPosition(x, z) {
  return (
    Number.isFinite(x) &&
    Number.isFinite(z) &&
    x >= 0 &&
    x <= 1 &&
    z >= 0 &&
    z <= 1
  );
}

/** Parse untrusted JSON and validate each action before changing room state. */
function handleMessage(rawData, sender, room) {
  let message;
  try {
    message = JSON.parse(rawData.toString());
  } catch {
    console.warn("Ignored invalid JSON.");
    return;
  }
  if (!message || typeof message !== "object" || Array.isArray(message)) return;

  if (message.type === "hello") {
    console.log("Client confirmed the connection.");
  } else if (message.type === "visibility") {
    sender.visible = message.visible === true;
    if (!sender.visible) {
      room.pointers.delete(sender.clientId);
      broadcast(room, {
        type: "pointers",
        pointers: [...room.pointers.values()],
      });
    }
    electPhysicsHost(room);
  } else if (message.type === "water_swipe") {
    // Share deliberate swipes, never hover movements or physics animation.
    const now = Date.now();
    if (
      !validPosition(message.x, message.z) ||
      now - (sender.lastSwipe ?? 0) < 220
    )
      return;
    sender.lastSwipe = now;
    broadcast(
      room,
      { type: "water_swipe", x: message.x, z: message.z },
      sender,
    );
  } else if (message.type === "pointer") {
    if (validPosition(message.x, message.z)) {
      room.pointers.set(sender.clientId, { x: message.x, z: message.z });
    } else if (message.x === null && message.z === null) {
      room.pointers.delete(sender.clientId);
    } else return;
    broadcast(room, {
      type: "pointers",
      pointers: [...room.pointers.values()],
    });
  } else if (message.type === "physics_frame") {
    // Never let physics override a held object or a newer drag revision.
    if (
      sender !== room.host ||
      message.epoch !== room.epoch ||
      !Array.isArray(message.objects) ||
      message.objects.length > 12
    )
      return;
    let changed = false;
    for (const update of message.objects) {
      if (!update || typeof update !== "object") continue;
      const object = room.objects.get(update.id);
      if (
        !object ||
        object.heldBy ||
        update.revision !== object.revision ||
        !validPosition(update.x, update.z)
      )
        continue;
      const bounds = { y: 2, vx: 5, vz: 5, vy: 5, nx: 0.6, nz: 0.6 };
      if (
        Object.entries(bounds).some(
          ([key, max]) =>
            !Number.isFinite(update[key]) || Math.abs(update[key]) > max,
        )
      )
        continue;
      for (const key of ["x", "z", "y", "vx", "vz", "vy", "nx", "nz"])
        object[key] = update[key];
      changed = true;
    }
    if (changed) shareObjects(room);
  } else if (message.type === "ripple") {
    if (validPosition(message.x, message.z)) {
      broadcast(room, { type: "ripple", x: message.x, z: message.z }, sender);
    }
  } else if (message.type === "add_object") {
    if (!FLOAT_TYPES.has(message.kind)) return;
    // Each click adds a new object; every participant may move every object.
    if (room.objects.size >= 12) {
      sendMessage(sender, {
        type: "object_error",
        message: "Pool is full (12 objects).",
      });
      return;
    }
    const count = room.objects.size;
    const object = {
      id: randomUUID(),
      owner: sender.clientId,
      kind: message.kind,
      x: 0.25 + (count % 3) * 0.25,
      z: 0.3 + (Math.floor(count / 3) % 3) * 0.2,
      heldBy: null,
      revision: 0,
      y: 0,
      vx: 0,
      vz: 0,
      vy: 0,
      nx: 0,
      nz: 0,
    };
    room.objects.set(object.id, object);
    shareObjects(room);
  } else {
    const object = room.objects.get(message.id);
    if (!object) return;
    if (message.type === "grab_object") {
      // Either user may grab either object; first grab wins until release.
      if (object.heldBy && object.heldBy !== sender.clientId) return;
      object.heldBy = sender.clientId;
      // A new drag revision invalidates physics frames computed before this action.
      object.revision += 1;
      object.vx = object.vz = object.vy = 0;
      room.dragTimes.delete(object.id);
      shareObjects(room);
    } else if (message.type === "move_object") {
      if (
        object.heldBy !== sender.clientId ||
        !validPosition(message.x, message.z)
      )
        return;
      const x = Math.max(0.04, Math.min(0.96, message.x));
      const z = Math.max(0.04, Math.min(0.96, message.z));
      const now = Date.now();
      const elapsed = Math.max(
        0.016,
        (now - (room.dragTimes.get(object.id) ?? now - 50)) / 1000,
      );
      object.vx = Math.max(-0.3, Math.min(0.3, (x - object.x) / elapsed));
      object.vz = Math.max(-0.3, Math.min(0.3, (z - object.z) / elapsed));
      object.x = x;
      object.z = z;
      // A new drag revision invalidates physics frames computed before this action.
      object.revision += 1;
      // Retain limited release momentum instead of snapping to a stationary float.
      room.dragTimes.set(object.id, now);
      shareObjects(room);
    } else if (
      message.type === "release_object" &&
      object.heldBy === sender.clientId
    ) {
      object.heldBy = null;
      // A new drag revision invalidates physics frames computed before this action.
      object.revision += 1;
      room.dragTimes.delete(object.id);
      shareObjects(room);
    }
  }
}

/** Admit at most two sockets to a session identified by the invite URL. */
function handleConnection(socket, request) {
  socket.on("error", (error) => console.error("Socket error:", error.message));
  const session = new URL(request.url, "http://localhost").searchParams.get(
    "session",
  );
  if (!session || !/^[a-zA-Z0-9_-]{1,64}$/.test(session)) {
    sendMessage(socket, { type: "invalid_session" });
    socket.close(1008, "Invalid session code");
    return;
  }
  const room = rooms.get(session) ?? {
    members: new Set(),
    host: null,
    epoch: 0,
    dragTimes: new Map(),
    pointers: new Map(),
    objects: new Map([
      [
        "starter-duck",
        {
          id: "starter-duck",
          owner: "pool",
          kind: "duck",
          x: 0.5,
          z: 0.5,
          heldBy: null,
          revision: 0,
          y: 0,
          vx: 0,
          vz: 0,
          vy: 0,
          nx: 0,
          nz: 0,
        },
      ],
    ]),
  };
  if (room.members.size >= MAX_USERS) {
    sendMessage(socket, { type: "session_full" });
    socket.close(1008, "Session already has two people");
    return;
  }
  socket.clientId = randomUUID();
  socket.visible = true;
  room.members.add(socket);
  rooms.set(session, room);
  sendMessage(socket, {
    type: "welcome",
    session,
    clientId: socket.clientId,
    protocolVersion: 2,
  });
  updateRoom(room);
  // A newly joined partner sees the objects already in this pool.
  shareObjects(room);
  sendMessage(socket, {
    type: "pointers",
    pointers: [...room.pointers.values()],
  });
  console.log(
    `Session ${session}: ${room.members.size}/${MAX_USERS} connected.`,
  );
  socket.on("message", (rawData) => handleMessage(rawData, socket, room));
  socket.on("close", () => {
    room.members.delete(socket);
    room.pointers.delete(socket.clientId);
    broadcast(room, {
      type: "pointers",
      pointers: [...room.pointers.values()],
    });
    for (const [id, object] of room.objects) {
      if (object.owner === socket.clientId) {
        room.objects.delete(id);
        room.dragTimes.delete(id);
      } else if (object.heldBy === socket.clientId) {
        object.heldBy = null;
        // A new drag revision invalidates physics frames computed before this action.
        object.revision += 1;
        room.dragTimes.delete(id);
      }
    }
    if (room.members.size === 0) rooms.delete(session);
    else {
      updateRoom(room);
      shareObjects(room);
    }
  });
  socket.isAlive = true;
  socket.on("pong", () => {
    socket.isAlive = true;
  });
}

// Broken browser connections eventually release their room slots and objects.
const heartbeat = setInterval(() => {
  for (const socket of socketServer.clients) {
    if (socket.isAlive === false) {
      socket.terminate();
      continue;
    }
    socket.isAlive = false;
    if (socket.readyState === WebSocket.OPEN) socket.ping();
  }
}, 30000);
heartbeat.unref();
socketServer.on("close", () => clearInterval(heartbeat));
socketServer.on("connection", handleConnection);
socketServer.on("error", (error) =>
  console.error("WebSocket server error:", error.message),
);
httpServer.on("error", (error) =>
  console.error("Server error:", error.message),
);
httpServer.listen(PORT, () =>
  console.log(`Water WebSocket server v2 listening on port ${PORT}.`),
);
