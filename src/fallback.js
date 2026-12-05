/**
 * Canvas fallback for a texture mesh with fixed UVs.
 * `positions` contains x/y pairs in CSS pixels and `uvs` contains u/v pairs
 * measured from the texture's top-left, normalized to [0, 1].
 * `indices` contains three vertex indices per triangle.
 * `view.width` and `view.height` are the canvas size in CSS pixels. Its
 * backing store is resized by the caller. draw() clears and paints the layer.
 */
function createCanvasCatRenderer(canvas) {
  const context = canvas.getContext('2d', { alpha: true });
  if (!context) throw new Error('Canvas 2D is unavailable');

  let cachedUVs;
  let cachedIndices;
  let cachedWidth;
  let cachedHeight;
  let triangles = [];

  function prepareTriangles(grid, imageWidth, imageHeight) {
    if (cachedUVs === grid.uvs && cachedIndices === grid.indices &&
        cachedWidth === imageWidth && cachedHeight === imageHeight) return;

    cachedUVs = grid.uvs;
    cachedIndices = grid.indices;
    cachedWidth = imageWidth;
    cachedHeight = imageHeight;
    triangles = [];
    const { uvs, indices } = grid;
    const padding = Math.max(3, Math.ceil(Math.max(imageWidth, imageHeight) / 240));

    for (let i = 0; i < indices.length; i += 3) {
      const first = indices[i] * 2;
      const second = indices[i + 1] * 2;
      const third = indices[i + 2] * 2;
      const sx0 = uvs[first] * imageWidth;
      const sy0 = uvs[first + 1] * imageHeight;
      const sx1 = uvs[second] * imageWidth;
      const sy1 = uvs[second + 1] * imageHeight;
      const sx2 = uvs[third] * imageWidth;
      const sy2 = uvs[third + 1] * imageHeight;
      const u1 = sx1 - sx0;
      const v1 = sy1 - sy0;
      const u2 = sx2 - sx0;
      const v2 = sy2 - sy0;
      const determinant = u1 * v2 - u2 * v1;
      if (Math.abs(determinant) < 1e-6) continue;

      // Bound source draws to the triangle plus a few texels for filtering.
      const left = Math.max(0, Math.floor(Math.min(sx0, sx1, sx2)) - padding);
      const top = Math.max(0, Math.floor(Math.min(sy0, sy1, sy2)) - padding);
      const right = Math.min(imageWidth, Math.ceil(Math.max(sx0, sx1, sx2)) + padding);
      const bottom = Math.min(imageHeight, Math.ceil(Math.max(sy0, sy1, sy2)) + padding);
      if (right <= left || bottom <= top) continue;

      triangles.push({
        first, second, third, sx0, sy0, left, top,
        width: right - left, height: bottom - top,
        inverse00: v2 / determinant, inverse01: -u2 / determinant,
        inverse10: -v1 / determinant, inverse11: u1 / determinant
      });
    }
  }

  function draw(texture, grid, view) {
    context.setTransform(1, 0, 0, 1, 0, 0);
    context.clearRect(0, 0, canvas.width, canvas.height);
    const imageWidth = texture.naturalWidth ?? texture.width;
    const imageHeight = texture.naturalHeight ?? texture.height;
    if (!imageWidth || !imageHeight || !view.width || !view.height) return;
    prepareTriangles(grid, imageWidth, imageHeight);

    const scaleX = canvas.width / view.width;
    const scaleY = canvas.height / view.height;
    const overlap = .8 / Math.max(scaleX, scaleY);
    const { positions } = grid;
    context.imageSmoothingEnabled = true;
    // The slightly overlapping clips remove hairline cracks. Replacing the
    // covered pixels keeps translucent fur from building up at each edge.
    context.globalCompositeOperation = 'copy';

    for (const triangle of triangles) {
      const { first, second, third, sx0, sy0, left, top, width, height,
        inverse00, inverse01, inverse10, inverse11 } = triangle;
      const x0 = positions[first];
      const y0 = positions[first + 1];
      const x1 = positions[second];
      const y1 = positions[second + 1];
      const x2 = positions[third];
      const y2 = positions[third + 1];
      const dx1 = x1 - x0;
      const dy1 = y1 - y0;
      const dx2 = x2 - x0;
      const dy2 = y2 - y0;
      const doubleArea = Math.abs(dx1 * dy2 - dx2 * dy1);
      if (doubleArea < .01) continue;

      const a = dx1 * inverse00 + dx2 * inverse10;
      const b = dy1 * inverse00 + dy2 * inverse10;
      const c = dx1 * inverse01 + dx2 * inverse11;
      const d = dy1 * inverse01 + dy2 * inverse11;
      const centerX = (x0 + x1 + x2) / 3;
      const centerY = (y0 + y1 + y2) / 3;
      const longestEdge = Math.max(Math.hypot(dx1, dy1), Math.hypot(dx2, dy2), Math.hypot(x2 - x1, y2 - y1));
      const padding = Math.min(.18, 3 * overlap * longestEdge / doubleArea);

      context.save();
      context.setTransform(scaleX, 0, 0, scaleY, 0, 0);
      context.beginPath();
      context.moveTo(x0 + (x0 - centerX) * padding, y0 + (y0 - centerY) * padding);
      context.lineTo(x1 + (x1 - centerX) * padding, y1 + (y1 - centerY) * padding);
      context.lineTo(x2 + (x2 - centerX) * padding, y2 + (y2 - centerY) * padding);
      context.closePath();
      context.clip();
      context.setTransform(scaleX * a, scaleY * b, scaleX * c, scaleY * d,
        scaleX * (x0 - a * sx0 - c * sy0), scaleY * (y0 - b * sx0 - d * sy0));
      context.drawImage(texture, left, top, width, height, left, top, width, height);
      context.restore();
    }

    context.globalCompositeOperation = 'source-over';
  }

  return { draw };
}
