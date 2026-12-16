// Hace rodar en 3D el interior de la esfera en la dirección del cursor o del dedo.
// El cristal (el borde) queda quieto y al soltar vuelve a su posición original.
const VERTEX = `attribute vec2 p; varying vec2 v;
void main() { v = p; gl_Position = vec4(p, 0.0, 1.0); }`;

const FRAGMENT = `precision mediump float;
varying vec2 v;
uniform sampler2D img;
uniform mat3 rot;
uniform vec2 center, radius;
vec3 pick(vec2 p) { return texture2D(img, center + vec2(p.x, -p.y) * radius).rgb; }
void main() {
  float d = length(v);
  if (d > 1.0) discard;
  vec3 n = vec3(v, sqrt(1.0 - d * d));
  vec3 r = n * rot;
  // La cara de atrás repite la de adelante sin verse en espejo
  vec3 turned = mix(pick(vec2(-r.x, r.y)), pick(r.xy), smoothstep(-0.25, 0.25, r.z));
  vec3 color = mix(turned, pick(v), smoothstep(0.96, 1.0, d));
  float alpha = 1.0 - smoothstep(0.98, 1.0, d);
  gl_FragColor = vec4(color * alpha, alpha);
}`;

export function initSphere(sphere, canvas) {
  const gl = canvas.getContext("webgl");
  if (!gl) return;
  const image = new Image();
  image.src = "/img/esfera-fuente.png";
  image.onload = () => start(sphere, canvas, gl, image);
}

function start(sphere, canvas, gl, image) {
  const program = gl.createProgram();
  for (const [type, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]]) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return;
  gl.useProgram(program);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

  // Las imágenes que no miden potencia de 2 necesitan estos parámetros
  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);

  // Dónde está la bola dentro de la imagen (mismo encuadre que el fondo en home.css)
  const height = 388 / 600;
  const imageHeight = (1.44 * image.height) / image.width;
  const x = (0.5 + 0.44 * 0.275) / 1.44;
  const y = (0.4066 * height - (height - imageHeight) * 0.98) / imageHeight;
  gl.uniform2f(gl.getUniformLocation(program, "center"), x, y);
  gl.uniform2f(gl.getUniformLocation(program, "radius"), 0.2185 / 1.44, 0.2185 / imageHeight);
  const rot = gl.getUniformLocation(program, "rot");

  let q = [1, 0, 0, 0]; // orientación (cuaternión)
  let vx = 0, vy = 0; // inercia
  let last = null, frame = 0, moved = 0;

  // Gira según un desplazamiento en pantalla (en radios de la bola)
  const roll = (dx, dy) => {
    const angle = Math.hypot(dx, dy);
    if (!angle) return;
    const s = Math.sin(angle / 2) / angle;
    const [a, b, c] = [Math.cos(angle / 2), dy * s, dx * s];
    const [w, i, j, k] = q;
    q = [a * w - b * i - c * j, a * i + b * w + c * k, a * j - b * k + c * w, a * k + b * j - c * i];
    const size = Math.hypot(...q);
    q = q.map((n) => n / size);
  };

  const draw = () => {
    const pixels = Math.round(canvas.clientWidth * Math.min(devicePixelRatio, 2));
    if (canvas.width !== pixels) canvas.width = canvas.height = pixels;
    gl.viewport(0, 0, pixels, pixels);
    const [w, i, j, k] = q;
    gl.uniformMatrix3fv(rot, false, [
      1 - 2 * (j * j + k * k), 2 * (i * j + w * k), 2 * (i * k - w * j),
      2 * (i * j - w * k), 1 - 2 * (i * i + k * k), 2 * (j * k + w * i),
      2 * (i * k + w * j), 2 * (j * k - w * i), 1 - 2 * (i * i + j * j),
    ]);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  };

  const tick = () => {
    frame = 0;
    roll(vx, vy);
    vx *= 0.92;
    vy *= 0.92;
    const still = Math.hypot(vx, vy) < 0.004;
    // Si el cursor se queda quieto, también vuelve
    const resting = still && performance.now() - moved > 700;
    if (resting) {
      // Vuelve de a poco a mirar de frente, por el camino más corto
      const front = q[0] < 0 ? -1 : 1;
      q = q.map((n, index) => n + ((index ? 0 : front) - n) * 0.05);
      const size = Math.hypot(...q);
      q = q.map((n) => n / size);
    }
    draw();
    if (!still || Math.abs(q[0]) < 0.99999) wake();
  };
  const wake = () => (frame ||= requestAnimationFrame(tick));

  canvas.addEventListener("pointerdown", (e) => {
    last = [e.clientX, e.clientY];
    vx = vy = 0;
  });
  canvas.addEventListener("pointermove", (e) => {
    moved = performance.now();
    if (last) {
      const radius = canvas.getBoundingClientRect().width / 2;
      const dx = (e.clientX - last[0]) / radius;
      const dy = (e.clientY - last[1]) / radius;
      roll(dx, dy);
      // Inercia: sigue un poco en la misma dirección
      vx = Math.max(-0.2, Math.min(dx * 0.6, 0.2));
      vy = Math.max(-0.2, Math.min(dy * 0.6, 0.2));
    }
    last = [e.clientX, e.clientY];
    wake();
  });
  const stop = () => {
    last = null;
    wake();
  };
  canvas.addEventListener("pointerleave", stop);
  canvas.addEventListener("pointercancel", stop);
  canvas.addEventListener("pointerup", (e) => e.pointerType !== "mouse" && stop());
  draw();
}
