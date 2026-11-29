import "./modelPanel.css";
import { createModelPanel } from "./modelPanel";
import "./session.css";
import { connectToServer, sendRipple, sendObjectAction } from "./network";
import { Application } from "./app";

// Global error handler
window.onerror = (event: Event | string) => {
  const errorHtml = String(event)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/\n/g, "<br>");

  const loading = document.getElementById("loading");
  if (loading) {
    loading.innerHTML = errorHtml;
    loading.style.zIndex = "1";
  }
  return false;
};

window.onload = function () {
  const app = new Application();
  app.start();
  let socket: WebSocket | null = null;
  const panel = createModelPanel(kind => sendObjectAction(socket, { type: "add_object", kind }));
  app.sharedObjects.onLoadError = () => panel.showMessage("Could not load model. Try adding it again.");
  socket = connectToServer(
    (x, z) => app.addRemoteRipple(x, z),
    objects => app.setSharedObjects(objects),
    connected => panel.setConnected(connected),
    message => panel.showMessage(message),
    (isHost, epoch) => app.sharedObjects.setAuthority(isHost, epoch),
    pointers => app.sharedObjects.setPointers(pointers),
  );
  app.onLocalRipple = (x, z) => sendRipple(socket, x, z);
  app.onObjectAction = action => sendObjectAction(socket, action);
  app.sharedObjects.onPhysicsFrame = action => sendObjectAction(socket, action);
};
