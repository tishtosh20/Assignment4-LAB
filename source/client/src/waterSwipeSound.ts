/** Gesture-enabled sound effects with bounded overlap for local/shared swipes. */
// One audio context is unlocked by a real gesture. Shared events can then play
// without another click; a visitor who has not interacted remains silent.
export function createWaterSwipeSound() {
  let context: AudioContext | null = null;
  let loading: Promise<void> | null = null;
  let buffers: AudioBuffer[] = [];
  let nextClip = 0;
  let lastPlayed = -Infinity;
  const voices = new Set<AudioBufferSourceNode>();

  function unlock() {
    if (!context) context = new AudioContext();
    if (context.state === "suspended") void context.resume().catch(() => {});
    if (!loading) {
      const audio = context;
      loading = Promise.all(
        ["water-swipe(1).mp3", "water-swipe(2).mp3"].map(async (file) => {
          const response = await fetch(import.meta.env.BASE_URL + file);
          if (!response.ok) throw new Error(`Could not load ${file}`);
          return audio.decodeAudioData(await response.arrayBuffer());
        }),
      )
        .then((decoded) => {
          buffers = decoded;
        })
        .catch((error) => {
          loading = null;
          console.warn("Water swipe audio could not load:", error);
        });
    }
  }
  document.addEventListener("pointerdown", unlock, { capture: true });
  document.addEventListener("keydown", unlock, { capture: true });
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) for (const voice of voices) voice.stop();
  });

  return {
    play: function play() {
      if (!context || context.state !== "running" || document.hidden) return;
      const now = performance.now();
      if (buffers.length === 0) {
        // Preserve a first quick swipe while the recordings finish decoding.
        void loading?.then(() => {
          if (buffers.length && performance.now() - now < 500) play();
        });
        return;
      }
      if (now - lastPlayed < 250) return;
      lastPlayed = now;
      // Bound overlapping recordings during fast local and remote gestures.
      if (voices.size >= 2) {
        const oldest = voices.values().next().value;
        if (oldest) {
          oldest.stop();
          voices.delete(oldest);
        }
      }
      const source = context.createBufferSource();
      const gain = context.createGain();
      source.buffer = buffers[nextClip++ % buffers.length];
      gain.gain.value = 0.1;
      source.connect(gain);
      gain.connect(context.destination);
      voices.add(source);
      source.onended = () => {
        voices.delete(source);
        source.disconnect();
        gain.disconnect();
      };
      source.start();
    },
  };
}
