// The flight's sound, made in the browser: a tone that never stops rising (a Shepard–Risset
// glissando), engine rumble, one small note for every star lit, and silence past the horizon.
// Nothing plays until the reader asks for sound.

const VOICES = 7;
const BASE = 27.5;
// A pentatonic scale: any two star notes sound well together, however many land at once.
const SCALE = [0, 2, 4, 7, 9];

export function createSound() {
  let ctx = null;
  let master = null;
  let voices = [];
  let rise = null;
  let rumble = null;
  let rumbleFilter = null;
  let echo = null;
  let phase = 0;
  let lastTick = 0;
  let on = false;

  function build() {
    ctx = new (window.AudioContext || window.webkitAudioContext)();
    master = ctx.createGain();
    master.gain.value = 0;
    const squeeze = ctx.createDynamicsCompressor();
    master.connect(squeeze);
    squeeze.connect(ctx.destination);

    rise = ctx.createGain();
    rise.gain.value = 0;
    rise.connect(master);
    voices = Array.from({ length: VOICES }, () => {
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      const gain = ctx.createGain();
      gain.gain.value = 0;
      osc.connect(gain);
      gain.connect(rise);
      osc.start();
      return { osc, gain, x: 0 };
    });

    // Two seconds of noise, looped and low-passed.
    const buffer = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let last = 0;
    for (let i = 0; i < data.length; i++) {
      last = (last + 0.04 * (Math.random() * 2 - 1)) / 1.04;
      data[i] = last * 6;
    }
    const noise = ctx.createBufferSource();
    noise.buffer = buffer;
    noise.loop = true;
    rumbleFilter = ctx.createBiquadFilter();
    rumbleFilter.type = 'lowpass';
    rumbleFilter.frequency.value = 70;
    rumble = ctx.createGain();
    rumble.gain.value = 0;
    noise.connect(rumbleFilter);
    rumbleFilter.connect(rumble);
    rumble.connect(master);
    noise.start();

    // A short echo gives the star notes somewhere to land.
    echo = ctx.createDelay(1);
    echo.delayTime.value = 0.19;
    const feedback = ctx.createGain();
    feedback.gain.value = 0.38;
    echo.connect(feedback);
    feedback.connect(echo);
    echo.connect(master);
  }

  return {
    get on() {
      return on;
    },
    // Must be called from a click or key press.
    setOn(value) {
      on = value;
      if (on && !ctx) build();
      if (!ctx) return;
      if (on) ctx.resume();
      master.gain.setTargetAtTime(on ? 0.9 : 0, ctx.currentTime, 0.08);
    },
    // Every frame: drive is how hard the flight is pushing (0 to 1), thrust the engine, mute the
    // far side of the horizon.
    update(dt, { drive, thrust, warp, mute }) {
      if (!ctx || !on) return;
      const now = ctx.currentTime;
      phase += dt * (0.03 + 0.42 * drive);
      for (let i = 0; i < VOICES; i++) {
        const voice = voices[i];
        const x = (i + phase) % VOICES;
        const freq = BASE * 2 ** x;
        if (x < voice.x) voice.osc.frequency.setValueAtTime(freq, now);
        else voice.osc.frequency.setTargetAtTime(freq, now, 0.02);
        voice.x = x;
        const window_ = Math.sin((Math.PI * x) / VOICES) ** 2;
        voice.gain.gain.setTargetAtTime(window_ * 0.16, now, 0.03);
      }
      const quiet = mute ? 0 : 1;
      rise.gain.setTargetAtTime(quiet * (0.05 + 0.55 * drive) * Math.min(1, drive * 6), now, 0.12);
      rumble.gain.setTargetAtTime(quiet * (thrust * thrust * 0.75 + warp * 0.35), now, 0.1);
      rumbleFilter.frequency.setTargetAtTime(60 + 420 * thrust + 500 * warp, now, 0.1);
    },
    // One star lit. The note comes from its field, so a field passed whole is a repeated note.
    tick(field) {
      if (!ctx || !on) return;
      const now = ctx.currentTime;
      if (now - lastTick < 0.024) return;
      lastTick = now;
      const step = SCALE[field % SCALE.length] + 12 * (Math.floor(field / SCALE.length) % 3);
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.value = 523.25 * 2 ** (step / 12);
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0, now);
      gain.gain.linearRampToValueAtTime(0.05, now + 0.004);
      gain.gain.exponentialRampToValueAtTime(0.0005, now + 0.22);
      osc.connect(gain);
      gain.connect(master);
      gain.connect(echo);
      osc.start(now);
      osc.stop(now + 0.25);
    },
    // The page arrives.
    bell() {
      if (!ctx || !on) return;
      const now = ctx.currentTime;
      [392, 587.33, 880].forEach((freq, i) => {
        const osc = ctx.createOscillator();
        osc.frequency.value = freq;
        const gain = ctx.createGain();
        gain.gain.setValueAtTime(0, now);
        gain.gain.linearRampToValueAtTime(0.07 / (i + 1), now + 0.01);
        gain.gain.exponentialRampToValueAtTime(0.0004, now + 3.2);
        osc.connect(gain);
        gain.connect(master);
        osc.start(now);
        osc.stop(now + 3.3);
      });
    },
    dispose() {
      if (ctx) ctx.close();
      ctx = null;
      on = false;
    },
  };
}
