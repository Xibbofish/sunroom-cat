document.addEventListener('DOMContentLoaded', async () => {
  'use strict';
  const stage = document.querySelector('#stage');
  const simulator = document.querySelector('#simulator');
  const scene = document.querySelector('#scene');
  const glCanvas = document.querySelector('#cat-gl');
  const fallbackCanvas = document.querySelector('#cat-fallback');
  const shadowCanvas = document.querySelector('#shadows');
  const windowPhoto = document.querySelector('#window');
  const context = scene.getContext('2d');
  const shadows = shadowCanvas.getContext('2d');
  const feedback = document.querySelector('#feedback');
  const status = document.querySelector('#scene-status');
  const sound = document.querySelector('#sound');
  const soundStatus = document.querySelector('#sound-status');
  const lighting = document.querySelector('#lighting');
  const pointerVisibility = document.querySelector('#pointer-visibility');
  const fullscreen = document.querySelector('#fullscreen');
  const coats = [...document.querySelectorAll('#coats button')];
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');

  // Tuning knobs. Distances scale with the cat's width.
  const feel = { press: 96, rebound: 16, tailSpring: 46, tailDamping: 13, maxTailTravel: .047 };
  const pointer = { x: 0, y: 0, dx: 0, dy: 0, speed: 0, time: 0, active: false, held: false, id: null, type: 'mouse', force: .5 };
  const keyboard = { active: false, held: false, x: 0, y: 0, pulse: 0 };
  const grab = { active: false, x: 0, y: 0 };
  const contact = { x: 0, y: 0, dx: 0, dy: 0 };
  const spring = () => ({ value: 0, velocity: 0 });
  const press = spring();
  const shearX = spring();
  const shearY = spring();
  const tailX = spring();
  const tailY = spring();
  const hand = { angle: -.12, alpha: 0 };
  const view = { width: 1, height: 1, dpr: 1 };
  const catRect = { x: 0, y: 0, width: 1, height: 1 };
  const light = { x: 0, y: 0, dx: 0, dy: 0, radius: 1, pressure: 0, ruffle: 0, shade: 1 };
  let texture, handArt, samplePixels, renderer, grid;
  let webGL = false;
  let purr = 0;
  let audio = null;
  let audioOn = false;
  let previousFrame = 0;
  let previousFallbackPaint = 0;
  let previousStatus = '';
  let previousMeter = -1;
  let moon = false;
  let fullViewport = false;

  const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
  const follow = (current, target, rate, dt) => current + (target - current) * (1 - Math.exp(-rate * dt));

  async function loadImage(source, output = new Image()) {
    output.src = source;
    await output.decode();
    return output;
  }

  function sampleCat(image) {
    const probe = document.createElement('canvas');
    probe.width = 240;
    probe.height = 160;
    const paint = probe.getContext('2d');
    paint.drawImage(image, 0, 0, probe.width, probe.height);
    return paint.getImageData(0, 0, probe.width, probe.height);
  }

  function sampleIndex(x, y) {
    const u = (x - catRect.x) / catRect.width;
    const v = (y - catRect.y) / catRect.height;
    if (u < 0 || u >= 1 || v < 0 || v >= 1) return -1;
    return (Math.floor(v * samplePixels.height) * samplePixels.width + Math.floor(u * samplePixels.width)) * 4;
  }

  function onFur(x, y) {
    const index = sampleIndex(x, y);
    return index >= 0 && samplePixels.data[index + 3] > 155;
  }

  function tailAtPoint(x, y) {
    if (!onFur(x, y)) return 0;
    return catTailAt((x - catRect.x) / catRect.width, (y - catRect.y) / catRect.height);
  }

  function useFallback() {
    renderer = createCanvasCatRenderer(fallbackCanvas);
    grid = createCatMesh(14, 10);
    webGL = false;
    stage.dataset.renderer = 'canvas2d';
    resize();
  }

  function selectRenderer() {
    if (location.hash !== '#canvas2d') {
      try { renderer = createWebGLCatRenderer(glCanvas); } catch { renderer = null; }
    }
    if (renderer) {
      webGL = true;
      stage.dataset.renderer = 'webgl';
      grid = createCatMesh(69, 47);
      glCanvas.addEventListener('webglcontextlost', event => {
        event.preventDefault();
        useFallback();
      }, {once: true});
    } else {
      useFallback();
    }
  }

  function resize() {
    const {width, height} = stage.getBoundingClientRect();
    if (!width || !height) return;
    const ratio = Math.min(window.devicePixelRatio || 1, webGL ? 1.75 : 1.35);
    Object.assign(view, {width, height, dpr: ratio});
    catRect.width = Math.min(width * .732, height * 1.26);
    catRect.height = catRect.width * texture.height / texture.width;
    catRect.x = width * .503 - catRect.width / 2;
    catRect.y = height * .555 - catRect.height / 2;
    const layers = [scene, shadowCanvas, webGL ? glCanvas : fallbackCanvas];
    for (const canvas of layers) {
      const backingWidth = Math.round(width * ratio);
      const backingHeight = Math.round(height * ratio);
      if (canvas.width !== backingWidth || canvas.height !== backingHeight) {
        canvas.width = backingWidth;
        canvas.height = backingHeight;
      }
    }
    keyboard.x = catRect.x + catRect.width * .52;
    keyboard.y = catRect.y + catRect.height * .49;
    paintGroundShadow();
  }

  function setScale(paint, canvas) {
    paint.setTransform(canvas.width / view.width, 0, 0, canvas.height / view.height, 0, 0);
  }

  function paintGroundShadow() {
    setScale(shadows, shadowCanvas);
    shadows.clearRect(0, 0, view.width, view.height);
    function shadowOval(u, v, rx, ry, angle, opacity) {
      shadows.save();
      shadows.translate(catRect.x + catRect.width * u, catRect.y + catRect.height * v);
      shadows.rotate(angle);
      shadows.scale(catRect.width * rx, catRect.height * ry);
      const fade = shadows.createRadialGradient(0, 0, 0, 0, 0, 1);
      fade.addColorStop(0, 'rgba(24,21,11,' + opacity + ')');
      fade.addColorStop(.65, 'rgba(29,24,13,' + opacity * .64 + ')');
      fade.addColorStop(1, 'rgba(29,24,13,0)');
      shadows.fillStyle = fade;
      shadows.fillRect(-1, -1, 2, 2);
      shadows.restore();
    }
    shadowOval(.50, .68, .51, .25, -.22, .51);
    shadowOval(.21, .80, .23, .17, -.15, .40);
    shadowOval(.75, .87, .27, .107, -.34, .36);
  }

  function mapPointer(event) {
    const rect = scene.getBoundingClientRect();
    const rawX = event.clientX - rect.left;
    const rawY = event.clientY - rect.top;
    const gap = event.pointerType === 'touch' ? clamp(catRect.width * .062, 15, 34) : 0;
    const x = rawX;
    const y = rawY - gap;
    const now = performance.now();
    const dx = x - pointer.x;
    const dy = y - pointer.y;
    const distance = Math.hypot(dx, dy);
    const dt = now - pointer.time;
    if (pointer.active && dt < 170 && distance > .02) {
      pointer.speed = clamp(distance / Math.max(6, dt) / (catRect.width / 620), 0, 1);
      pointer.dx = dx / distance;
      pointer.dy = dy / distance;
    } else if (!pointer.active || dt >= 170) {
      pointer.speed = 0;
    }
    if (event.pointerType !== 'mouse' && event.pressure > 0) pointer.force = event.pressure;
    Object.assign(pointer, { x, y, type: event.pointerType, time: now, active: true });
    keyboard.active = false;
  }

  function finishPointer(event) {
    if (event.pointerId !== pointer.id) return;
    pointer.id = null;
    pointer.held = false;
    grab.active = false;
    const rect = scene.getBoundingClientRect();
    if (event.pointerType !== 'mouse' || event.clientX < rect.left || event.clientX > rect.right ||
        event.clientY < rect.top || event.clientY > rect.bottom || event.type === 'pointercancel') {
      pointer.active = false;
    }
  }

  function listenForInput() {
    scene.addEventListener('pointerdown', event => {
      if (!event.isPrimary || event.button !== 0) return;
      mapPointer(event);
      pointer.id = event.pointerId;
      pointer.held = true;
      if (tailAtPoint(pointer.x, pointer.y) > .16) {
        Object.assign(grab, {active: true, x: pointer.x, y: pointer.y});
      }
      if (event.pointerType !== 'mouse' || grab.active) scene.setPointerCapture(event.pointerId);
    });
    scene.addEventListener('pointermove', event => {
      if (event.isPrimary && (event.pointerType === 'mouse' || pointer.id === event.pointerId)) mapPointer(event);
    });
    scene.addEventListener('pointerleave', () => {
      if (grab.active || (pointer.held && pointer.type !== 'mouse')) return;
      pointer.active = pointer.held = false;
      pointer.id = null;
    });
    for (const name of ['pointerup','pointercancel','lostpointercapture']) scene.addEventListener(name, finishPointer);
    window.addEventListener('blur', () => {
      pointer.active = pointer.held = keyboard.active = keyboard.held = grab.active = false;
      pointer.id = null;
    });

    const offsets = {ArrowLeft: [-1,0], ArrowRight: [1,0], ArrowUp: [0,-1], ArrowDown: [0,1]};
    scene.addEventListener('keydown', event => {
      const direction = offsets[event.key];
      if (!direction && event.code !== 'Space') return;
      event.preventDefault();
      keyboard.active = true;
      pointer.active = false;
      if (direction) {
        const stride = clamp(catRect.width * .022, 8, 17);
        keyboard.x = clamp(keyboard.x + stride * direction[0], 3, view.width - 3);
        keyboard.y = clamp(keyboard.y + stride * direction[1], 3, view.height - 3);
        pointer.dx = direction[0];
        pointer.dy = direction[1];
      } else {
        keyboard.held = true;
        keyboard.pulse = performance.now() + 250;
      }
    });
    scene.addEventListener('keyup', event => { if (event.code === 'Space') keyboard.held = false; });
    scene.addEventListener('blur', () => { keyboard.active = keyboard.held = false; keyboard.pulse = 0; });
  }

  function paintFlyaway(x, y, strength, angle, size) {
    const index = sampleIndex(x, y);
    if (index < 0 || samplePixels.data[index + 3] < 180) return;
    const pixels = samplePixels.data;
    const color = [pixels[index], pixels[index + 1], pixels[index + 2]];
    context.save();
    context.translate(x, y);
    context.rotate(angle);
    context.lineCap = 'round';
    // Small backlit fibers overlap the fingertips along the contact edge.
    for (let i = 0; i < 24; i++) {
      const startX = (i - 12) * size * .038;
      const startY = Math.cos(i * .28) * size * .038 - size * .063;
      const curl = Math.sin(i * .66) * size * .023;
      const length = size * (.049 + .036 * (Math.sin(i * 6.2) + 1) / 2) * strength;
      const delta = i % 3 === 0 ? 43 : 13;
      context.beginPath();
      context.moveTo(startX, startY);
      context.quadraticCurveTo(startX + curl, startY + length * .6, startX + curl * 2, startY + length);
      context.strokeStyle = 'rgba(' + color.map(value => Math.min(255, value + delta)).join(',') + ',.42)';
      context.lineWidth = Math.max(.35, size * .0068);
      context.stroke();
    }
    context.restore();
  }

  function paintInput(touching, pressure, showTip) {
    setScale(context, scene);
    context.clearRect(0, 0, view.width, view.height);
    const {x, y} = contact;
    if (hand.alpha > .008) paintHand(x, y, touching, pressure);
    if (showTip) {
      context.beginPath();
      context.arc(x, y, touching ? 5 : 4, 0, Math.PI * 2);
      context.lineWidth = 3;
      context.strokeStyle = '#262b21e6';
      context.stroke();
      context.lineWidth = 1.5;
      context.strokeStyle = '#fff8e5';
      context.stroke();
    }
  }

  function paintHand(x, y, touching, pressure) {
    const width = clamp(catRect.width * .32, 65, 246);
    const height = width * handArt.height / handArt.width;
    context.save();
    context.translate(x, y);
    context.rotate(hand.angle);
    context.globalAlpha = hand.alpha;
    const touchShadow = context.createRadialGradient(0, 7, 1, 0, 7, width * .245);
    touchShadow.addColorStop(0, touching ? 'rgba(24,19,13,.43)' : 'rgba(24,19,13,.2)');
    touchShadow.addColorStop(1, 'rgba(24,19,13,0)');
    context.scale(1, .55);
    context.fillStyle = touchShadow;
    context.fillRect(-width * .28, -width * .23, width * .56, width * .56);
    context.scale(1, 1 / .55);
    // The middle fingertip is the pivot, so turning the wrist cannot move the contact point.
    const left = -width * .498;
    const top = -height * .030;
    const sleeveSplit = Math.round(handArt.height * .64);
    const topHeight = height * sleeveSplit / handArt.height;
    const reach = (view.height - y + width * .22) / Math.cos(hand.angle);
    const sleeveHeight = Math.max(height - topHeight, reach - top - topHeight);
    // Stretch the sleeve below its cuff to the viewport edge, keeping the hand's proportions.
    context.drawImage(handArt, 0, 0, handArt.width, sleeveSplit, left, top, width, topHeight);
    context.drawImage(handArt, 0, sleeveSplit, handArt.width, handArt.height - sleeveSplit,
      left, top + topHeight - .4, width, sleeveHeight + .4);
    context.restore();
    if (touching && pressure > .13) {
      const head = catHeadAt((x - catRect.x) / catRect.width, (y - catRect.y) / catRect.height);
      const looseFur = pressure * (1 - head);
      if (looseFur > .13) paintFlyaway(x, y, looseFur, hand.angle, width * .53);
    }
  }

  function updateFeedback(touching, speed) {
    const purring = purr > .135;
    const nextStatus = grab.active ? '拖动尾巴' : purring ? '正在呼噜' : '小憩中';
    if (previousStatus !== nextStatus) {
      previousStatus = nextStatus;
      status.textContent = nextStatus;
    }
    if (stage.dataset.purring !== String(purring)) stage.dataset.purring = purring;
    const level = Math.round(purr * 32);
    if (level !== previousMeter) {
      previousMeter = level;
      feedback.style.setProperty('--purr', .23 + level / 32 * .77);
    }
    stage.toggleAttribute('data-contact', touching);
    stage.toggleAttribute('data-tail-grab', grab.active);
    audio?.setLevel(purr);
    audio?.setLightTouch(speed);
  }

  function frame(now) {
    const dt = Math.min(.027, (now - (previousFrame || now)) / 1000);
    previousFrame = now;
    const motion = reducedMotion.matches ? 0 : 1;
    const seen = keyboard.active || pointer.active;
    const input = keyboard.active ? keyboard : pointer;
    const touching = seen && onFur(input.x, input.y);
    const speed = keyboard.active
      ? (keyboard.held || now < keyboard.pulse ? .7 : 0)
      : pointer.speed * Math.exp(-(now - pointer.time) / 128);
    const f = pointer.type === 'mouse' || keyboard.active ? 1 : .7 + pointer.force * .55;
    const strength = touching ? clamp((.11 + speed * .78 + (pointer.held ? .20 : 0)) * f, 0, 1) : 0;

    // One position drives hit testing, the fingertip and the fur response. Only the wrist
    // and the cat's spring motion are eased, so fast moves don't pull the tip off target.
    if (seen) {
      contact.x = input.x;
      contact.y = input.y;
      contact.dx = follow(contact.dx, pointer.dx, 14, dt);
      contact.dy = follow(contact.dy, pointer.dy, 14, dt);
    }
    hand.angle = follow(hand.angle, -.12 + contact.dx * speed * .22 * motion, 13, dt);
    hand.alpha = seen && (touching || grab.active)
      ? follow(hand.alpha, 1, 23, dt) : 0;

    const softness = motion ? 1 : .64;
    stepSpring(press, strength * softness, dt, feel.press, feel.rebound);
    const shear = catRect.width * .033 * strength * speed * softness;
    stepSpring(shearX, contact.dx * shear, dt, feel.press, feel.rebound);
    stepSpring(shearY, contact.dy * shear, dt, feel.press, feel.rebound);
    const travel = catRect.width * feel.maxTailTravel * softness;
    const targetX = grab.active ? clamp((pointer.x - grab.x) * .76, -travel, travel) : 0;
    const targetY = grab.active ? clamp((pointer.y - grab.y) * .76, -travel, travel) : 0;
    stepSpring(tailX, targetX, dt, feel.tailSpring, feel.tailDamping);
    stepSpring(tailY, targetY, dt, feel.tailSpring, feel.tailDamping);
    const comfort = touching && !grab.active ? speed * .92 + (pointer.held ? .13 : .035) : 0;
    purr = follow(purr, Math.min(1, comfort), comfort > purr ? 5.5 : 2.4, dt);
    updateFeedback(touching, speed);

    if (webGL || now - previousFallbackPaint > 29) {
      previousFallbackPaint = now;
      const pressure = clamp(press.value, 0, 1);
      const pose = {x: contact.x, y: contact.y, pressure, shearX: shearX.value, shearY: shearY.value,
        tailX: tailX.value, tailY: tailY.value, motion};
      grid.update(catRect, pose, now / 1000);
      Object.assign(light, {x: contact.x, y: contact.y, dx: contact.dx, dy: contact.dy,
        radius: catRect.width * .14, pressure, ruffle: speed * softness, shade: 1});
      renderer.draw(texture, grid, view, light);
    }
    const showTip = seen && (keyboard.active || (pointer.type !== 'mouse' && hand.alpha < .4));
    paintInput(touching, press.value, showTip);
    requestAnimationFrame(frame);
  }

  sound.addEventListener('click', async () => {
    if (audioOn) {
      audio.mute();
      audioOn = false;
      sound.setAttribute('aria-pressed', 'false');
      sound.textContent = '开启声音';
      return;
    }
    sound.disabled = true;
    soundStatus.textContent = '';
    try {
      audio ??= createPurrAudio();
      await audio.resume();
      audioOn = true;
      sound.setAttribute('aria-pressed', 'true');
      sound.textContent = '关闭声音';
    } catch {
      sound.textContent = '重试声音';
      soundStatus.textContent = '暂时无法启动声音。';
    } finally {
      sound.disabled = false;
    }
  });

  lighting.addEventListener('click', () => {
    moon = !moon;
    document.documentElement.toggleAttribute('data-moon', moon);
    lighting.setAttribute('aria-pressed', moon);
    lighting.textContent = moon ? '切换日光' : '切换月光';
  });
  pointerVisibility.addEventListener('click', () => {
    const hidden = stage.toggleAttribute('data-pointer-hidden');
    pointerVisibility.setAttribute('aria-pressed', !hidden);
  });
  for (const choice of coats) {
    choice.addEventListener('click', () => {
      stage.dataset.tonal = choice.dataset.coat;
      for (const button of coats) button.setAttribute('aria-pressed', button === choice);
    });
  }

  function fullscreenState() {
    const active = fullViewport || document.fullscreenElement === simulator;
    fullscreen.setAttribute('aria-pressed', active);
    fullscreen.textContent = active ? '退出全屏' : '全屏';
  }

  function fillViewport(active) {
    fullViewport = active;
    simulator.classList.toggle('full-viewport', active);
    fullscreenState();
  }

  fullscreen.addEventListener('click', async () => {
    if (fullViewport) {
      fillViewport(false);
    } else if (document.fullscreenElement === simulator) {
      await document.exitFullscreen();
    } else {
      try {
        if (simulator.requestFullscreen) await simulator.requestFullscreen();
        else fillViewport(true);
      } catch {
        fillViewport(true);
      }
    }
  });
  document.addEventListener('fullscreenchange', fullscreenState);
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && fullViewport) fillViewport(false);
  });

  try {
    if (!context || !shadows) throw new Error('Canvas is unavailable.');
    const sources = JSON.parse(document.querySelector('#embedded-textures').textContent);
    const [catImage, handImage] = await Promise.all([
      loadImage(sources.cat), loadImage(sources.hand), loadImage(sources.room, windowPhoto)
    ]);
    texture = catImage;
    handArt = handImage;
    samplePixels = sampleCat(texture);
    selectRenderer();
    resize();
    new ResizeObserver(resize).observe(stage);
    listenForInput();
    stage.setAttribute('aria-busy', 'false');
    requestAnimationFrame(frame);
  } catch (error) {
    status.textContent = '画面加载失败，请重新打开文件。';
    stage.setAttribute('aria-busy', 'false');
    console.error(error);
  }
});
