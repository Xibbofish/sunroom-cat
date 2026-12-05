function createPurrAudio() {
  const Audio = window.AudioContext || window.webkitAudioContext;
  if (!Audio) throw new Error('Web Audio is unavailable.');

  const context = new Audio();
  const rate = context.sampleRate;
  const seconds = 8;
  const frames = seconds * rate;
  const buffer = context.createBuffer(1, frames, rate);
  const samples = buffer.getChannelData(0);
  const noise = new Float32Array(frames);
  let seed = 821627;
  for (let i = 0; i < frames; i++) {
    seed ^= seed << 13;
    seed ^= seed >>> 17;
    seed ^= seed << 5;
    noise[i] = (seed >>> 0) / 2147483648 - 1;
  }

  const tau = 2 * Math.PI;
  const chestRate = 1 - Math.exp(-tau * 145 / rate);
  const airRate = 1 - Math.exp(-tau * 1280 / rate);
  let chest = 0;
  let air = 0;
  // Let the filters settle using the end of the loop before rendering its start.
  for (let i = frames - Math.ceil(rate * .035); i < frames; i++) {
    chest += (noise[i] - chest) * chestRate;
    air += (noise[i] - air) * airRate;
  }

  for (let i = 0; i < frames; i++) {
    const cycle = tau * i / frames;
    const phase = 192 * cycle + .47 * Math.sin(19 * cycle)
      + .26 * Math.sin(13 * cycle + 1.4) + .12 * Math.sin(37 * cycle);
    const breath = .73 + .17 * Math.sin(4 * cycle - .7) + .08 * Math.sin(7 * cycle + .4);
    const pulse = .65 + .35 * Math.cos(phase - .28);
    chest += (noise[i] - chest) * chestRate;
    air += (noise[i] - air) * airRate;

    const voiced = .30 * Math.sin(phase)
      + .23 * Math.sin(2 * phase - .45)
      + .18 * Math.sin(3 * phase + .8)
      + .13 * Math.sin(4 * phase - 1.2)
      + .10 * Math.sin(6 * phase + .47)
      + .06 * Math.sin(9 * phase + .16);
    const breathNoise = .63 * chest + .47 * pulse * (air - chest);
    samples[i] = Math.tanh((voiced + breathNoise) * breath);
  }

  const source = context.createBufferSource();
  source.buffer = buffer;
  source.loop = true;
  const highpass = context.createBiquadFilter();
  highpass.type = 'highpass';
  highpass.frequency.value = 34;
  highpass.Q.value = .65;
  const tone = context.createBiquadFilter();
  tone.type = 'lowpass';
  tone.frequency.value = 500;
  tone.Q.value = .6;
  const gain = context.createGain();
  gain.gain.value = 0;
  source.connect(highpass).connect(tone).connect(gain).connect(context.destination);
  source.start();

  let enabled = false;
  let gainTarget = 0;
  let toneTarget = 500;
  function unit(value) {
    return Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : 0;
  }
  function setGain(target) {
    if (Math.abs(gainTarget - target) < .002 && (target !== 0 || gainTarget === 0)) return;
    gainTarget = target;
    gain.gain.setTargetAtTime(target, context.currentTime, target > gain.gain.value ? .075 : .14);
  }
  return {
    async resume() {
      await context.resume();
      enabled = true;
    },
    setLevel(value) {
      if (!enabled) return;
      const level = unit(value);
      setGain(.35 * level * (.7 + .3 * level));
    },
    setLightTouch(value) {
      if (!enabled) return;
      const target = 500 + 580 * unit(value);
      if (Math.abs(toneTarget - target) < 15) return;
      toneTarget = target;
      tone.frequency.setTargetAtTime(target, context.currentTime, .12);
    },
    mute() {
      enabled = false;
      setGain(0);
    }
  };
}
