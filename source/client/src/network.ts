import { addPanelControls } from "./panelControls";
/** Browser connection: session invitations, status, and shared JSON messages. */
import type { SharedFloat, ObjectAction } from "./sharedTypes";
// Only sockets admitted by the server may send shared interactions.
const admittedSockets = new WeakSet<WebSocket>();

/** Build the invitation/status interface without coupling it to the 3D scene. */
function createSessionPanel(session: string) {
  const panel = document.createElement("aside");
  panel.id = "session-panel";
  panel.setAttribute("aria-label", "Shared pool session");

  const title = document.createElement("strong");
  title.textContent = "Shared pool";
  const status = document.createElement("p");
  status.setAttribute("role", "status");
  status.textContent = "Connecting…";

  const label = document.createElement("label");
  label.textContent = "Invite someone with this link";
  const link = document.createElement("input");
  link.readOnly = true;
  link.value = window.location.href;
  link.addEventListener("click", () => link.select());
  label.append(link);

  const copy = document.createElement("button");
  copy.textContent = "Copy invite link";
  copy.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(link.value);
      copy.textContent = "Link copied";
    } catch {
      link.focus();
      link.select();
      copy.textContent = "Select link and copy";
    }
  });

  const retry = document.createElement("button");
  retry.textContent = "Retry connection";
  retry.addEventListener("click", () => window.location.reload());

  const newSession = document.createElement("a");
  const newURL = new URL(window.location.href);
  newURL.searchParams.delete("session");
  newSession.href = newURL.href;
  newSession.textContent = "Start a new pool";
  panel.append(title, status, label, copy, retry, newSession);
  addPanelControls(panel, title, "Session", "right");
  panel.title = `Session: ${session}`;
  document.body.append(panel);
  return (text: string) => {
    status.textContent = text;
  };
}

// The URL identifies a room; no account or password is needed.
export function connectToServer(
  onRipple: (x: number, z: number) => void,
  onObjects: (objects: SharedFloat[]) => void,
  onConnection: (connected: boolean) => void,
  onObjectError: (message: string) => void,
  onPhysicsRole: (isHost: boolean, epoch: number) => void,
  onPointers: (pointers: { x: number; z: number }[]) => void,
  onWaterSwipe: () => void,
): WebSocket | null {
  const pageURL = new URL(window.location.href);
  let session = pageURL.searchParams.get("session");
  if (!session) {
    session = crypto.randomUUID();
    pageURL.searchParams.set("session", session);
    window.history.replaceState(null, "", pageURL);
  }
  const setStatus = createSessionPanel(session);
  // Local development and the published GitHub Pages site use different servers.
  const serverURL = import.meta.env.DEV
    ? "ws://127.0.0.1:3000/"
    : import.meta.env.VITE_SERVER_URL;

  if (!serverURL) {
    setStatus("Offline — hosted server address has not been configured.");
    return null;
  }

  const connectionURL = new URL(serverURL);
  connectionURL.searchParams.set("session", session);
  const socket = new WebSocket(connectionURL);
  let rejected = false;

  // A visible partner can take over physics when this tab goes into the background.
  const reportVisibility = () => {
    if (socket.readyState === WebSocket.OPEN) {
      socket.send(
        JSON.stringify({ type: "visibility", visible: !document.hidden }),
      );
    }
  };
  document.addEventListener("visibilitychange", reportVisibility);
  socket.addEventListener("open", () => {
    reportVisibility();
    socket.send(JSON.stringify({ type: "hello" }));
  });
  socket.addEventListener("message", (event) => {
    try {
      const message = JSON.parse(event.data);
      if (!message || typeof message !== "object") return;
      if (message.type === "welcome") {
        if (message.protocolVersion !== 2) {
          rejected = true;
          setStatus(
            "Server needs restart: stop it with Control+C, then run npm run server.",
          );
          socket.close();
          return;
        }
        admittedSockets.add(socket);
        onConnection(true);
      } else if (
        message.type === "water_swipe" &&
        admittedSockets.has(socket) &&
        Number.isFinite(message.x) &&
        Number.isFinite(message.z) &&
        message.x >= 0 &&
        message.x <= 1 &&
        message.z >= 0 &&
        message.z <= 1
      ) {
        onWaterSwipe();
      } else if (
        message.type === "pointers" &&
        Array.isArray(message.pointers)
      ) {
        onPointers(message.pointers);
      } else if (message.type === "physics_role") {
        onPhysicsRole(message.isHost === true, message.epoch);
      } else if (message.type === "objects" && Array.isArray(message.objects)) {
        onObjects(message.objects);
      } else if (message.type === "object_error") {
        onObjectError(String(message.message));
      } else if (message.type === "presence") {
        setStatus(
          message.count === 2
            ? "2/2 connected — your partner is here."
            : "1/2 connected — invite your partner.",
        );
      } else if (message.type === "session_full") {
        rejected = true;
        setStatus(
          "Session full (2/2). Retry when someone leaves, or start a new pool.",
        );
      } else if (message.type === "invalid_session") {
        rejected = true;
        setStatus("Invalid session link. Start a new pool.");
      } else if (
        message.type === "ripple" &&
        admittedSockets.has(socket) &&
        Number.isFinite(message.x) &&
        Number.isFinite(message.z) &&
        message.x >= 0 &&
        message.x <= 1 &&
        message.z >= 0 &&
        message.z <= 1
      ) {
        onRipple(message.x, message.z);
      }
    } catch {
      console.warn("Ignored an invalid server message.");
    }
  });
  socket.addEventListener("close", () => {
    admittedSockets.delete(socket);
    document.removeEventListener("visibilitychange", reportVisibility);
    onPhysicsRole(false, 0);
    onPointers([]);
    onConnection(false);
    if (!rejected)
      setStatus("Disconnected — ripples are local only. Retry to rejoin.");
  });
  socket.addEventListener("error", () => {
    if (!rejected) setStatus("Unable to connect. Check the server and retry.");
  });
  return socket;
}

// Offline and rejected visitors can still ripple locally, but cannot broadcast.
export function sendRipple(socket: WebSocket | null, x: number, z: number) {
  if (socket?.readyState === WebSocket.OPEN && admittedSockets.has(socket)) {
    socket.send(JSON.stringify({ type: "ripple", x, z }));
  }
}

/** Forward requests only after the server has admitted this browser to a room. */
export function sendObjectAction(
  socket: WebSocket | null,
  action: ObjectAction,
) {
  if (socket?.readyState === WebSocket.OPEN && admittedSockets.has(socket)) {
    socket.send(JSON.stringify(action));
  }
}
