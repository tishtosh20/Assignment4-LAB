/** Local looping music, enabled by a deliberate click rather than autoplay. */
// Music is local to each visitor; the loop does not need WebSocket messages.
export function createBackgroundMusic() {
  const music = new Audio(import.meta.env.BASE_URL + "background-music.mp3");
  music.loop = true;
  music.volume = 0.4;
  music.preload = "none";

  const button = document.createElement("button");
  button.id = "music-toggle";
  button.type = "button";
  button.textContent = "Play music";
  button.setAttribute("aria-label", "Play looping background music");
  button.setAttribute("aria-pressed", "false");

  function update() {
    const playing = !music.paused;
    button.textContent = playing ? "Pause music" : "Play music";
    button.setAttribute("aria-pressed", String(playing));
    button.setAttribute(
      "aria-label",
      playing ? "Pause background music" : "Play looping background music",
    );
  }
  music.addEventListener("play", update);
  music.addEventListener("pause", update);
  button.addEventListener("click", async () => {
    if (!music.paused) {
      music.pause();
      return;
    }
    button.disabled = true;
    button.textContent = "Loading music…";
    try {
      // Called directly from a click so browsers allow audio playback.
      await music.play();
      update();
    } catch (error) {
      button.textContent = "Retry music";
      button.setAttribute("aria-pressed", "false");
      console.error("Background music could not play:", error);
    } finally {
      button.disabled = false;
    }
  });
  document.body.append(button);
}
