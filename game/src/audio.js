// All sound is synthesised with WebAudio — no audio files, no network. A twin-prop
// drone (two detuned saws through a lowpass, pitch following throttle), wind noise
// that swells with airspeed, a bright chime for rings that rises with the combo, a
// soft thud for a crash and a little two-note horn for a landing. Everything is
// created lazily on the first user gesture, as browsers require, and M mutes.

export function createAudio() {
  let ctx = null, master = null, engineOsc = [], engineGain = null;
  let windGain = null, muted = false;

  function ensure() {
    if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return true; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return false;
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = muted ? 0 : 0.5;
    master.connect(ctx.destination);

    // Engine: two saws a few cents apart + a sub sine, through a muffling lowpass.
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass'; filter.frequency.value = 520; filter.Q.value = 0.8;
    engineGain = ctx.createGain(); engineGain.gain.value = 0;
    filter.connect(engineGain); engineGain.connect(master);
    for (const detune of [-7, 5]) {
      const osc = ctx.createOscillator();
      osc.type = 'sawtooth'; osc.frequency.value = 74; osc.detune.value = detune;
      osc.connect(filter); osc.start(); engineOsc.push(osc);
    }
    const sub = ctx.createOscillator();
    sub.type = 'sine'; sub.frequency.value = 37;
    const subGain = ctx.createGain(); subGain.gain.value = 0.6;
    sub.connect(subGain); subGain.connect(filter); sub.start(); engineOsc.push(sub);

    // Wind: looped filtered noise.
    const len = ctx.sampleRate * 2;
    const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    const noise = ctx.createBufferSource();
    noise.buffer = buffer; noise.loop = true;
    const band = ctx.createBiquadFilter();
    band.type = 'bandpass'; band.frequency.value = 640; band.Q.value = 0.45;
    windGain = ctx.createGain(); windGain.gain.value = 0;
    noise.connect(band); band.connect(windGain); windGain.connect(master);
    noise.start();
    return true;
  }

  function tone(freq, when, dur, type = 'sine', vol = 0.22) {
    if (!ctx) return;
    const osc = ctx.createOscillator(), gain = ctx.createGain();
    osc.type = type; osc.frequency.value = freq;
    const t = ctx.currentTime + when;
    gain.gain.setValueAtTime(0, t);
    gain.gain.linearRampToValueAtTime(vol, t + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(gain); gain.connect(master);
    osc.start(t); osc.stop(t + dur + 0.05);
  }

  return {
    unlock() { ensure(); },
    get muted() { return muted; },
    toggleMute() {
      muted = !muted;
      if (master) master.gain.value = muted ? 0 : 0.5;
      return muted;
    },
    // Called every frame while flying; silent in menus.
    update(plane, flying) {
      if (!ctx) return;
      const t = ctx.currentTime;
      const rpm = flying ? 58 + plane.throttle * 64 + plane.speed * 0.22 : 0;
      engineOsc[0].frequency.setTargetAtTime(rpm, t, 0.08);
      engineOsc[1].frequency.setTargetAtTime(rpm * 1.003, t, 0.08);
      engineOsc[2].frequency.setTargetAtTime(rpm / 2, t, 0.08);
      engineGain.gain.setTargetAtTime(flying ? 0.10 + plane.throttle * 0.10 : 0, t, 0.12);
      windGain.gain.setTargetAtTime(flying ? Math.min(0.16, plane.speed / 620) : 0, t, 0.2);
    },
    ring(combo, centre) {
      if (!ensure()) return;
      const base = 660 * Math.pow(1.122, Math.min(combo, 6));
      tone(base, 0, 0.32, 'sine', 0.24);
      tone(base * 1.5, 0.07, 0.38, 'sine', 0.2);
      if (centre) tone(base * 2, 0.14, 0.5, 'triangle', 0.18);
    },
    miss() { if (ensure()) tone(196, 0, 0.22, 'triangle', 0.12); },
    crash() {
      if (!ensure()) return;
      tone(64, 0, 0.7, 'sine', 0.4);
      tone(48, 0.05, 0.9, 'triangle', 0.32);
    },
    landed() {
      if (!ensure()) return;
      tone(523.25, 0, 0.3, 'triangle', 0.22);
      tone(783.99, 0.16, 0.55, 'triangle', 0.22);
    },
    click() { if (ensure()) tone(880, 0, 0.08, 'sine', 0.1); },
  };
}
