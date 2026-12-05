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
  const stiffness = new Float32Array(points);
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
      const head = Math.exp(-(((u - .21) / .17) ** 2 + ((v - .59) / .26) ** 2));
      stiffness[point] = 1 - .58 * head;
      tail[point] = catTailAt(u, v);
      lungs[point] = Math.exp(-(((u - .61) / .29) ** 2 + ((v - .41) / .37) ** 2)) * (1 - tail[point]);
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

    for (let point = 0; point < points; point++) {
      const offset = point * 2;
      const u = uvs[offset];
      const v = uvs[offset + 1];
      const px = x + u * width;
      const py = y + v * height;
      const dx = px - brushX;
      const dy = py - brushY;
      const radial = Math.max(0, 1 - (dx * dx + dy * dy) * inverseRadiusSq);
      const touch = radial * radial * pressure * stiffness[point];
      const breathing = breath * lungs[point];
      const tailWeight = tail[point];
      positions[offset] = px + (shearX - dx * .12) * touch +
        (u - .60) * breathing + tailWeight * tailX;
      positions[offset + 1] = py + (width * .021 + shearY * .6 - dy * .12) * touch +
        (v - .72) * breathing * 1.7 + tailWeight * (tailY + tailSway);
    }
  }

  return { columns, rows, uvs, positions, indices, update };
}
