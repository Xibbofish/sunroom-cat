function createWebGLCatRenderer(canvas) {
  const gl = canvas.getContext('webgl', {
    alpha: true, antialias: false, premultipliedAlpha: false, depth: false, stencil: false
  });
  if (!gl) return null;

  function compile(type, source) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      throw new Error(gl.getShaderInfoLog(shader));
    }
    return shader;
  }

  const vertex = compile(gl.VERTEX_SHADER, `
    attribute vec2 a_position;
    attribute vec2 a_uv;
    attribute vec2 a_surface;
    uniform vec2 u_view;
    varying vec2 v_uv;
    varying vec2 v_position;
    varying vec2 v_surface;
    void main(){
      vec2 clip = a_position / u_view * 2.0 - 1.0;
      gl_Position = vec4(clip.x, -clip.y, 0.0, 1.0);
      v_uv = a_uv;
      v_position = a_position;
      v_surface = a_surface;
    }
  `);
  const fragment = compile(gl.FRAGMENT_SHADER, `
    precision mediump float;
    uniform sampler2D u_fur;
    uniform vec2 u_contact;
    uniform vec2 u_direction;
    uniform float u_radius;
    uniform float u_pressure;
    uniform float u_ruffle;
    uniform float u_shade;
    varying vec2 v_uv;
    varying vec2 v_position;
    varying vec2 v_surface;
    void main(){
      vec2 fromHand = (v_position - u_contact) / u_radius;
      float radius = length(fromHand);
      float pressure = exp(-radius * radius * 1.65) * u_pressure;
      float strand = sin(v_uv.x * 165.0 + v_uv.y * 96.0);
      // The geometry and texture share the same head mask and compliance values.
      float curl = pressure * u_ruffle * (0.65 + strand * 0.35) * v_surface.y;
      vec2 dragged = v_uv - u_direction * curl * .006;
      vec4 fur = texture2D(u_fur, clamp(dragged, vec2(0.0), vec2(1.0)));
      float turn = dot(fromHand, vec2(-.43, -.55));
      float shade = .075 * clamp(turn, -.9, .9) - .045 + strand * curl * .045;
      fur.rgb *= 1.0 + shade * pressure * u_shade * (1.0 - .65 * v_surface.x);
      gl_FragColor = fur;
    }
  `);
  const program = gl.createProgram();
  gl.attachShader(program, vertex);
  gl.attachShader(program, fragment);
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    throw new Error(gl.getProgramInfoLog(program));
  }
  gl.deleteShader(vertex);
  gl.deleteShader(fragment);
  gl.useProgram(program);

  const uniforms = Object.fromEntries(['view','contact','direction','radius','pressure','ruffle','shade','fur']
    .map(name => [name, gl.getUniformLocation(program, 'u_' + name)]));
  const texture = gl.createTexture();
  const indices = gl.createBuffer();
  const position = gl.createBuffer();
  const uv = gl.createBuffer();
  const surface = gl.createBuffer();
  const aPosition = gl.getAttribLocation(program, 'a_position');
  const aUV = gl.getAttribLocation(program, 'a_uv');
  const aSurface = gl.getAttribLocation(program, 'a_surface');
  gl.enableVertexAttribArray(aPosition);
  gl.enableVertexAttribArray(aUV);
  gl.enableVertexAttribArray(aSurface);
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.uniform1i(uniforms.fur, 0);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.clearColor(0, 0, 0, 0);

  let currentImage;
  let currentGrid;
  function draw(image, grid, view, light) {
    if (gl.isContextLost()) return;
    if (image !== currentImage) {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
      currentImage = image;
    }
    if (grid !== currentGrid) {
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, indices);
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, grid.indices, gl.STATIC_DRAW);
      gl.bindBuffer(gl.ARRAY_BUFFER, uv);
      gl.bufferData(gl.ARRAY_BUFFER, grid.uvs, gl.STATIC_DRAW);
      gl.vertexAttribPointer(aUV, 2, gl.FLOAT, false, 0, 0);
      gl.bindBuffer(gl.ARRAY_BUFFER, surface);
      gl.bufferData(gl.ARRAY_BUFFER, grid.surface, gl.STATIC_DRAW);
      gl.vertexAttribPointer(aSurface, 2, gl.FLOAT, false, 0, 0);
      currentGrid = grid;
    }
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.bindBuffer(gl.ARRAY_BUFFER, position);
    gl.bufferData(gl.ARRAY_BUFFER, grid.positions, gl.DYNAMIC_DRAW);
    gl.vertexAttribPointer(aPosition, 2, gl.FLOAT, false, 0, 0);
    gl.uniform2f(uniforms.view, view.width, view.height);
    gl.uniform2f(uniforms.contact, light.x, light.y);
    gl.uniform2f(uniforms.direction, light.dx, light.dy);
    gl.uniform1f(uniforms.radius, light.radius);
    gl.uniform1f(uniforms.pressure, light.pressure);
    gl.uniform1f(uniforms.ruffle, light.ruffle);
    gl.uniform1f(uniforms.shade, light.shade);
    gl.drawElements(gl.TRIANGLES, grid.indices.length, gl.UNSIGNED_SHORT, 0);
  }

  return { draw };
}
