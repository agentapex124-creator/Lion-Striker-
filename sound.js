const sound = (() => {
  let ctx = null;
  let muted = false;

  function ensureContext() {
    if (!ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (AudioCtx) ctx = new AudioCtx();
    }
    if (ctx && ctx.state === "suspended") {
      ctx.resume().catch(() => {});
    }
    return ctx;
  }

  function tone(freq, duration, type = "square", gainPeak = 0.08) {
    if (muted) return;
    const ac = ensureContext();
    if (!ac) return;

    const now = ac.currentTime;
    const osc = ac.createOscillator();
    const gain = ac.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    gain.gain.setValueAtTime(gainPeak, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);

    osc.connect(gain);
    gain.connect(ac.destination);
    osc.start(now);
    osc.stop(now + duration);
  }

  return {
    unlock: ensureContext,
    punch: () => tone(210, 0.09, "square", 0.09),
    kick: () => tone(135, 0.14, "sawtooth", 0.1),
    hit: () => tone(95, 0.12, "triangle", 0.11),
    block: () => tone(420, 0.06, "sine", 0.07),
    toggleMute() {
      muted = !muted;
      return muted;
    },
    isMuted: () => muted
  };
})();
