// The cat texture's tail centerline, from the fixed root to the free tip.
const catTailJoints = [
  [.945, .47], [.93, .64], [.86, .76], [.76, .85], [.66, .90], [.55, .917]
];

function catTailAt(u, v) {
  // Account for the texture's 3:2 aspect ratio when measuring distances.
  const y = v * 2 / 3;
  let nearest = Infinity;
  let along = 0;
  for (let i = 0; i < catTailJoints.length - 1; i++) {
    const [ax, av] = catTailJoints[i];
    const [bx, bv] = catTailJoints[i + 1];
    const ay = av * 2 / 3;
    const dx = bx - ax;
    const dy = bv * 2 / 3 - ay;
    const t = Math.max(0, Math.min(1, ((u - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy)));
    const dxNear = u - ax - dx * t;
    const dyNear = y - ay - dy * t;
    const distanceSq = dxNear * dxNear + dyNear * dyNear;
    if (distanceSq < nearest) {
      nearest = distanceSq;
      along = (i + t) / (catTailJoints.length - 1);
    }
  }
  const radius = .088 - .008 * along;
  const proximity = Math.max(0, 1 - nearest / (radius * radius));
  return along * along * proximity * proximity * (3 - 2 * proximity);
}

function catSmoothstep(min, max, value) {
  const t = Math.max(0, Math.min(1, (value - min) / (max - min)));
  return t * t * (3 - 2 * t);
}

// This mask stays flat across the eyes, muzzle and whiskers, then blends
// across the lower jaw into the forelegs and along the neck into the shoulder.
function catHeadAt(u, v) {
  const crown = catSmoothstep(.23, .35, v);
  const jaw = 1 - catSmoothstep(.775, .91, v);
  const whiskers = catSmoothstep(.47, .60, v) * (1 - catSmoothstep(.65, .80, v));
  const neck = .337 + .065 * whiskers;
  return crown * jaw * (1 - catSmoothstep(neck, neck + .145, u));
}

function stepSpring(spring, target, dt, stiffness, damping) {
  // Small semi-implicit steps keep the handle stable after a skipped frame.
  const elapsed = Math.min(Math.max(0, dt), 1 / 15);
  if (!elapsed) return spring.value;
  const steps = Math.ceil(elapsed * 120);
  const step = elapsed / steps;
  for (let i = 0; i < steps; i++) {
    spring.velocity += (stiffness * (target - spring.value) - damping * spring.velocity) * step;
    spring.value += spring.velocity * step;
  }
  return spring.value;
}

/**
 * Rectangular texture mesh with a local contact field and a separate tail field.
 * columns and rows are quad counts. UV (0, 0) is the image's top-left.
 * Cat and brush geometry are CSS pixels. The requested `time` is seconds.
 */
function createCatMesh(columns, rows) {
  const stride = columns + 1;
  const points = stride * (rows + 1);
  const uvs = new Float32Array(points * 2);
  const positions = new Float32Array(points * 2);
  const indices = new Uint16Array(columns * rows * 6);
  const surface = new Float32Array(points * 2);
  const lungs = new Float32Array(points);
  const tail = new Float32Array(points);
  let index = 0;

  for (let row = 0; row <= rows; row++) {
    for (let column = 0; column <= columns; column++) {
      const point = row * stride + column;
      const u = column / columns;
      const v = row / rows;
      uvs[point * 2] = u;
      uvs[point * 2 + 1] = v;
      const head = catHeadAt(u, v);
      const crownFlex = .18 * (1 - catSmoothstep(.48, .58, v));
      surface[point * 2] = head;
      surface[point * 2 + 1] = 1 - head * (1 - crownFlex);
      tail[point] = catTailAt(u, v);
      lungs[point] = Math.exp(-(((u - .61) / .29) ** 2 + ((v - .41) / .37) ** 2)) *
        (1 - tail[point]) * (1 - head);
      if (column < columns && row < rows) {
        indices.set([point, point + 1, point + stride, point + 1, point + stride + 1, point + stride], index);
        index += 6;
      }
    }
  }

  function update(catRect, pose, time) {
    const { x, y, width, height } = catRect;
    const {
      x: brushX = x, y: brushY = y, pressure: brushPressure = 0,
      shearX: brushShearX = 0, shearY: brushShearY = 0,
      tailX: tailDragX = 0, tailY: tailDragY = 0, motion = 1
    } = pose;
    const radius = .16 * width;
    const inverseRadiusSq = 1 / (radius * radius);
    const tailLength = Math.hypot(tailDragX, tailDragY);
    // Ease off the pressure field during a strong grab to keep the tail patch smooth.
    const pressure = Math.max(0, Math.min(1, brushPressure)) * (1 - .5 * Math.min(1, tailLength / (width * .027)));
    const followLimit = width * .024;
    const shearX = Math.max(-followLimit, Math.min(followLimit, brushShearX));
    const shearY = Math.max(-followLimit, Math.min(followLimit, brushShearY));
    // The free tip can shift, while the root remains anchored to the torso.
    const tailScale = tailLength > 0 ? Math.min(1, width * .030 / tailLength) : 0;
    const tailX = tailDragX * tailScale;
    const tailY = tailDragY * tailScale;
    const breath = width * .010 * Math.sin(time * 1.7) * motion;
    const tailSway = width * .0025 * Math.sin(time * 1.3) * motion;
    const brushU = (brushX - x) / width;
    const brushV = (brushY - y) / height;
    const headTouch = pressure * catHeadAt(brushU, brushV) *
      catSmoothstep(-.10, -.02, brushU) * (1 - catSmoothstep(.293, .408, brushU));
    // Brush pressure nudges the skull as a unit around its attachment to the neck.
    const lift = 1 - catSmoothstep(.48, .66, brushV);
    const nuzzleX = headTouch * width * ((brushU - .23) * .019 + shearX / width * .19);
    const nuzzleY = headTouch * (width * (.0015 - .006 * lift) + shearY * .12);
    const turn = headTouch * (.005 + (brushU - .25) * .064 + .55 * shearX / width);
    const cosDelta = Math.cos(turn) - 1;
    const sin = Math.sin(turn);
    const hingeX = x + .34 * width;
    const hingeY = y + .66 * height;

    for (let point = 0; point < points; point++) {
      const offset = point * 2;
      const u = uvs[offset];
      const v = uvs[offset + 1];
      const px = x + u * width;
      const py = y + v * height;
      const dx = px - brushX;
      const dy = py - brushY;
      const radial = Math.max(0, 1 - (dx * dx + dy * dy) * inverseRadiusSq);
      const head = surface[offset];
      const touch = radial * radial * pressure * surface[offset + 1];
      const breathing = breath * lungs[point];
      const tailWeight = tail[point];
      const headX = px - hingeX;
      const headY = py - hingeY;
      positions[offset] = px + (shearX - dx * .12) * touch +
        (u - .60) * breathing + tailWeight * tailX +
        head * (nuzzleX + cosDelta * headX - sin * headY);
      positions[offset + 1] = py + (width * .021 + shearY * .6 - dy * .12) * touch +
        (v - .72) * breathing * 1.7 + tailWeight * (tailY + tailSway) +
        head * (nuzzleY + sin * headX + cosDelta * headY);
    }
  }

  return { columns, rows, uvs, positions, surface, indices, update };
}
