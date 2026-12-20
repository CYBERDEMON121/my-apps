const canvas = document.getElementById('gl-canvas');
const loadingOverlay = document.getElementById('loading-overlay');
const loadingText = document.getElementById('loading-text');
const statMesh = document.getElementById('stat-mesh');
const statTex = document.getElementById('stat-tex');
const statFps = document.getElementById('stat-fps');

const gl = canvas.getContext('webgl2', { antialias: true, alpha: true, premultipliedAlpha: false, powerPreference: 'high-performance' });
const ctx2d = gl ? null : canvas.getContext('2d', { alpha: true });

if (!gl && !ctx2d) {
  loadingText.textContent = 'Neither WebGL2 nor 2D Canvas is available in this browser.';
  throw new Error('No rendering context available');
}

// ------------------------------------------------------------
// 4x4 Matrix & Quaternion Math (Column-Major glTF / WebGL2)
// ------------------------------------------------------------
function mat4Identity(out = new Float32Array(16)) {
  out.fill(0);
  out[0] = out[5] = out[10] = out[15] = 1;
  return out;
}

function mat4Perspective(fovRad, aspect, near, far) {
  const f = 1.0 / Math.tan(fovRad * 0.5);
  const nf = 1.0 / (near - far);
  return new Float32Array([
    f / aspect, 0, 0, 0,
    0, f, 0, 0,
    0, 0, (far + near) * nf, -1,
    0, 0, 2 * far * near * nf, 0
  ]);
}

function mat4LookAt(eye, target, up) {
  let zx = eye[0] - target[0], zy = eye[1] - target[1], zz = eye[2] - target[2];
  let len = Math.hypot(zx, zy, zz) || 1;
  zx /= len; zy /= len; zz /= len;
  let xx = up[1] * zz - up[2] * zy;
  let xy = up[2] * zx - up[0] * zz;
  let xz = up[0] * zy - up[1] * zx;
  len = Math.hypot(xx, xy, xz) || 1;
  xx /= len; xy /= len; xz /= len;
  const yx = zy * xz - zz * xy;
  const yy = zz * xx - zx * xz;
  const yz = zx * xy - zy * xx;
  return new Float32Array([
    xx, yx, zx, 0,
    xy, yy, zy, 0,
    xz, yz, zz, 0,
    -(xx * eye[0] + xy * eye[1] + xz * eye[2]),
    -(yx * eye[0] + yy * eye[1] + yz * eye[2]),
    -(zx * eye[0] + zy * eye[1] + zz * eye[2]),
    1
  ]);
}

function mat4Mul(a, b, out = new Float32Array(16)) {
  const a00 = a[0], a01 = a[1], a02 = a[2], a03 = a[3];
  const a10 = a[4], a11 = a[5], a12 = a[6], a13 = a[7];
  const a20 = a[8], a21 = a[9], a22 = a[10], a23 = a[11];
  const a30 = a[12], a31 = a[13], a32 = a[14], a33 = a[15];
  for (let c = 0; c < 4; c++) {
    const b0 = b[c * 4], b1 = b[c * 4 + 1], b2 = b[c * 4 + 2], b3 = b[c * 4 + 3];
    out[c * 4]     = a00 * b0 + a10 * b1 + a20 * b2 + a30 * b3;
    out[c * 4 + 1] = a01 * b0 + a11 * b1 + a21 * b2 + a31 * b3;
    out[c * 4 + 2] = a02 * b0 + a12 * b1 + a22 * b2 + a32 * b3;
    out[c * 4 + 3] = a03 * b0 + a13 * b1 + a23 * b2 + a33 * b3;
  }
  return out;
}

function mat4FromTRS(t, q, s, out = new Float32Array(16)) {
  const x = q[0], y = q[1], z = q[2], w = q[3];
  const x2 = x + x, y2 = y + y, z2 = z + z;
  const xx = x * x2, xy = x * y2, xz = x * z2;
  const yy = y * y2, yz = y * z2, zz = z * z2;
  const wx = w * x2, wy = w * y2, wz = w * z2;
  const sx = s[0], sy = s[1], sz = s[2];
  out[0] = (1 - (yy + zz)) * sx;
  out[1] = (xy + wz) * sx;
  out[2] = (xz - wy) * sx;
  out[3] = 0;
  out[4] = (xy - wz) * sy;
  out[5] = (1 - (xx + zz)) * sy;
  out[6] = (yz + wx) * sy;
  out[7] = 0;
  out[8] = (xz + wy) * sz;
  out[9] = (yz - wx) * sz;
  out[10] = (1 - (xx + yy)) * sz;
  out[11] = 0;
  out[12] = t[0];
  out[13] = t[1];
  out[14] = t[2];
  out[15] = 1;
  return out;
}

function quatMul(a, b, out) {
  const ax = a[0], ay = a[1], az = a[2], aw = a[3];
  const bx = b[0], by = b[1], bz = b[2], bw = b[3];
  out[0] = aw * bx + ax * bw + ay * bz - az * by;
  out[1] = aw * by - ax * bz + ay * bw + az * bx;
  out[2] = aw * bz + ax * by - ay * bx + az * bw;
  out[3] = aw * bw - ax * bx - ay * by - az * bz;
}

function quatFromEulerXYZ(rx, ry, rz, out) {
  const cx = Math.cos(rx * 0.5), sx = Math.sin(rx * 0.5);
  const cy = Math.cos(ry * 0.5), sy = Math.sin(ry * 0.5);
  const cz = Math.cos(rz * 0.5), sz = Math.sin(rz * 0.5);
  out[0] = sx * cy * cz + cx * sy * sz;
  out[1] = cx * sy * cz - sx * cy * sz;
  out[2] = cx * cy * sz + sx * sy * cz;
  out[3] = cx * cy * cz - sx * sy * sz;
}

function mat4SpeakTransform(tx, ty, tz, pitchRad, yawRad) {
  const cp = Math.cos(pitchRad), sp = Math.sin(pitchRad);
  const cy = Math.cos(yawRad), sy = Math.sin(yawRad);
  return new Float32Array([
    cy,       sp * sy,  -cp * sy, 0,
    0,        cp,        sp,      0,
    sy,      -sp * cy,   cp * cy, 0,
    tx,       ty,        tz,      1
  ]);
}

// ------------------------------------------------------------
// WebGL2 Setup (GPU Skinning + Physics + PBR)
// ------------------------------------------------------------
let pbrProg = null;
let gridProg = null;
let gridVAO = null;

if (gl) {
  const VS_SRC = `#version 300 es
  precision highp float;
  layout(location = 0) in vec3 aPos;
  layout(location = 1) in vec3 aNorm;
  layout(location = 2) in vec2 aUV;
  layout(location = 3) in uvec4 aJoints;
  layout(location = 4) in vec4 aWeights;
  layout(location = 5) in vec4 aPhysics; // x=wHair, y=wBust, z=wGlute, w=sideSign

  uniform mat4 uMVP;
  uniform mat4 uModel;
  uniform int uSkinned;
  uniform mat4 uJoints[54];
  uniform vec3 uHairDisp;
  uniform vec3 uBustLDisp;
  uniform vec3 uBustRDisp;
  uniform vec3 uGluteLDisp;
  uniform vec3 uGluteRDisp;

  out vec3 vWorldPos;
  out vec3 vNormal;
  out vec2 vUV;

  void main() {
    vec3 p = aPos;
    // Secondary anatomical spring physics in rest space
    float side = aPhysics.w * 0.5 + 0.5; // 0=left, 1=right
    vec3 bustDisp = mix(uBustLDisp, uBustRDisp, side);
    vec3 gluteDisp = mix(uGluteLDisp, uGluteRDisp, side);
    p += aPhysics.x * uHairDisp + aPhysics.y * bustDisp + aPhysics.z * gluteDisp;

    vec4 localPos = vec4(p, 1.0);
    vec3 localNrm = aNorm;
    if (uSkinned == 1) {
      mat4 skinMat =
        aWeights.x * uJoints[aJoints.x] +
        aWeights.y * uJoints[aJoints.y] +
        aWeights.z * uJoints[aJoints.z] +
        aWeights.w * uJoints[aJoints.w];
      localPos = skinMat * localPos;
      localNrm = mat3(skinMat) * localNrm;
    }

    vec4 wp = uModel * localPos;
    vWorldPos = wp.xyz;
    vNormal = mat3(uModel) * localNrm;
    vUV = aUV;
    gl_Position = uMVP * localPos;
  }`;

  const FS_SRC = `#version 300 es
  precision highp float;

  in vec3 vWorldPos;
  in vec3 vNormal;
  in vec2 vUV;

  uniform sampler2D uBaseColor;
  uniform sampler2D uORM;
  uniform sampler2D uNormalMap;
  uniform vec3 uCamPos;
  uniform int uLightMode;
  uniform int uInspectMode;

  out vec4 fragColor;
  const float PI = 3.14159265359;

  mat3 cotangentFrame(vec3 N, vec3 p, vec2 uv) {
    vec3 dp1 = dFdx(p);
    vec3 dp2 = dFdy(p);
    vec2 duv1 = dFdx(uv);
    vec2 duv2 = dFdy(uv);
    vec3 dp2perp = cross(dp2, N);
    vec3 dp1perp = cross(N, dp1);
    vec3 T = dp2perp * duv1.x + dp1perp * duv2.x;
    vec3 B = dp2perp * duv1.y + dp1perp * duv2.y;
    float invmax = inversesqrt(max(dot(T, T), dot(B, B)) + 1e-8);
    return mat3(T * invmax, B * invmax, N);
  }

  vec3 perturbNormal(vec3 N, vec3 V, vec2 uv) {
    vec3 mapN = texture(uNormalMap, uv).xyz * 2.0 - 1.0;
    mapN.xy *= 0.65;
    mat3 TBN = cotangentFrame(N, -V, uv);
    return normalize(TBN * mapN);
  }

  float distributionGGX(vec3 N, vec3 H, float roughness) {
    float a = roughness * roughness;
    float a2 = a * a;
    float NdotH = max(dot(N, H), 0.0);
    float denom = (NdotH * NdotH * (a2 - 1.0) + 1.0);
    return a2 / (PI * denom * denom + 1e-6);
  }

  float geometrySchlickGGX(float NdotV, float roughness) {
    float r = roughness + 1.0;
    float k = (r * r) / 8.0;
    return NdotV / (NdotV * (1.0 - k) + k + 1e-6);
  }

  float geometrySmith(vec3 N, vec3 V, vec3 L, float roughness) {
    return geometrySchlickGGX(max(dot(N, V), 0.0), roughness) *
           geometrySchlickGGX(max(dot(N, L), 0.0), roughness);
  }

  vec3 fresnelSchlick(float cosTheta, vec3 F0) {
    return F0 + (1.0 - F0) * pow(clamp(1.0 - cosTheta, 0.0, 1.0), 5.0);
  }

  vec3 evalDirLight(vec3 L, vec3 radiance, vec3 N, vec3 V, vec3 albedo, float metallic, float roughness, vec3 F0) {
    vec3 H = normalize(V + L);
    float NDF = distributionGGX(N, H, roughness);
    float G = geometrySmith(N, V, L, roughness);
    vec3 F = fresnelSchlick(max(dot(H, V), 0.0), F0);
    vec3 spec = (NDF * G * F) / (4.0 * max(dot(N, V), 0.0) * max(dot(N, L), 0.0) + 0.001);
    vec3 kD = (vec3(1.0) - F) * (1.0 - metallic);
    float NdotL = max(dot(N, L), 0.0);
    return (kD * albedo / PI + spec) * radiance * NdotL;
  }

  vec3 acesToneMap(vec3 x) {
    return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0);
  }

  void main() {
    vec3 albedo = texture(uBaseColor, vUV).rgb;
    vec3 orm = texture(uORM, vUV).rgb;
    float ao = mix(0.65, 1.0, orm.r);
    float roughness = clamp(orm.g, 0.06, 1.0);
    float metallic = clamp(orm.b, 0.0, 1.0);

    vec3 N = normalize(vNormal);
    if (!gl_FrontFacing) N = -N;
    vec3 V = normalize(uCamPos - vWorldPos);
    N = perturbNormal(N, V, vUV);

    if (uInspectMode == 1) { fragColor = vec4(pow(albedo, vec3(1.0 / 2.2)), 1.0); return; }
    if (uInspectMode == 2) { fragColor = vec4(N * 0.5 + 0.5, 1.0); return; }
    if (uInspectMode == 3) { fragColor = vec4(orm, 1.0); return; }
    if (uLightMode == 2)   { fragColor = vec4(pow(albedo, vec3(1.0 / 2.2)), 1.0); return; }

    vec3 F0 = mix(vec3(0.04), albedo, metallic);
    vec3 Lo = vec3(0.0);
    Lo += evalDirLight(normalize(vec3(0.25, 0.55, 1.0)), vec3(2.25), N, V, albedo, metallic, roughness, F0);
    Lo += evalDirLight(normalize(vec3(-0.2, 0.35, -1.0)), vec3(0.95), N, V, albedo, metallic, roughness, F0);

    if (uLightMode == 0) {
      Lo += evalDirLight(normalize(vec3(-1.0, 0.2, 0.2)), vec3(2.3, 0.25, 1.05), N, V, albedo, metallic, roughness, F0);
      Lo += evalDirLight(normalize(vec3(1.0, 0.2, 0.2)), vec3(0.15, 1.35, 2.5), N, V, albedo, metallic, roughness, F0);
    } else {
      Lo += evalDirLight(normalize(vec3(-1.0, 0.3, 0.3)), vec3(0.95), N, V, albedo, metallic, roughness, F0);
      Lo += evalDirLight(normalize(vec3(1.0, 0.3, 0.3)), vec3(0.95), N, V, albedo, metallic, roughness, F0);
    }

    vec3 skyCol = vec3(0.42, 0.44, 0.52);
    vec3 gndCol = vec3(0.18, 0.16, 0.22);
    vec3 ambient = mix(gndCol, skyCol, N.y * 0.5 + 0.5) * albedo * ao * (1.0 - 0.5 * metallic);
    vec3 color = pow(acesToneMap(ambient + Lo), vec3(1.0 / 2.2));
    fragColor = vec4(color, 1.0);
  }`;

  const GRID_VS = `#version 300 es
  precision highp float;
  layout(location = 0) in vec3 aPos;
  uniform mat4 uMVP;
  out vec3 vPos;
  void main() { vPos = aPos; gl_Position = uMVP * vec4(aPos, 1.0); }`;

  const GRID_FS = `#version 300 es
  precision highp float;
  in vec3 vPos;
  out vec4 fragColor;
  void main() {
    float r = length(vPos.xz);
    float fade = smoothstep(2.6, 0.3, r);
    vec2 g = abs(fract(vPos.xz * 4.0 - 0.5) - 0.5) / fwidth(vPos.xz * 4.0);
    float line = 1.0 - min(min(g.x, g.y), 1.0);
    vec3 col = mix(vec3(0.06, 0.06, 0.09), vec3(0.24, 0.25, 0.36), line * 0.55);
    fragColor = vec4(col, fade * (0.25 + 0.45 * line));
  }`;

  const compile = (type, src) => {
    const s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
    return s;
  };
  const prog = (vs, fs) => {
    const p = gl.createProgram();
    gl.attachShader(p, compile(gl.VERTEX_SHADER, vs));
    gl.attachShader(p, compile(gl.FRAGMENT_SHADER, fs));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    return p;
  };

  pbrProg = prog(VS_SRC, FS_SRC);
  gridProg = prog(GRID_VS, GRID_FS);

  gridVAO = gl.createVertexArray();
  gl.bindVertexArray(gridVAO);
  const gridVBO = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, gridVBO);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([
    -3, 0, -3,  3, 0, -3,  3, 0, 3,
    -3, 0, -3,  3, 0,  3, -3, 0, 3
  ]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
  statTex.textContent = 'Renderer: WebGL2 PBR';
} else {
  statTex.textContent = 'Renderer: Software 3D (Canvas2D)';
}

// ------------------------------------------------------------
// Facial Expression & Speaking Viseme Assets
// ------------------------------------------------------------
const EXPR_NAMES = [
  'Neutral', 'Happy', 'Moaning', 'Cute',
  'Sad', 'Angry', 'Surprised', 'Wink',
  'Smug', 'Shy', 'Love', 'Sleepy',
  'Playful', 'Crying', 'Yandere'
];
const VISEME_NAMES = ['Rest', 'Ah', 'Eh', 'Oh', 'Ih'];
const EXPR_MOOD_ROW = [0, 0, 2, 0, 1, 1, 2, 0, 0, 1, 0, 1, 0, 1, 2];
const TILE_RES = 390;
const MX0 = 147, MY0 = 150, MW = 96, MH = 54;

let faceAtlas = null;
let mouthAtlas = null;
let faceUVMap = null;
let currentExpr = 0;
let currentIntensity = 1.0;
let speakEnabled = false;
let activeViseme = 0;
let activeMouthOpen = 0.0;
let speakPhase = 0.0;
let lastSpeakSwTime = 0;

async function decodeImageBytesToRGBA(bytes, mimeType) {
  const blob = new Blob([bytes], { type: mimeType || 'image/png' });
  const bmp = await createImageBitmap(blob);
  const c = document.createElement('canvas');
  c.width = bmp.width;
  c.height = bmp.height;
  const cx = c.getContext('2d');
  cx.drawImage(bmp, 0, 0);
  const imgData = cx.getImageData(0, 0, bmp.width, bmp.height);
  bmp.close();
  return { data: imgData.data, width: imgData.width, height: imgData.height };
}

async function loadExpressionAssets() {
  if (faceAtlas && mouthAtlas && faceUVMap) return;
  const [atlasResp, mouthResp, mapResp] = await Promise.all([
    fetch('assets/face_atlas.png?v=5', { cache: 'no-store' }),
    fetch('assets/mouth_atlas.png?v=5', { cache: 'no-store' }),
    fetch('assets/face_uv_map.bin?v=5', { cache: 'no-store' })
  ]);
  const [atlasBuf, mouthBuf, mapBuf] = await Promise.all([
    atlasResp.arrayBuffer(),
    mouthResp.arrayBuffer(),
    mapResp.arrayBuffer()
  ]);
  [faceAtlas, mouthAtlas] = await Promise.all([
    decodeImageBytesToRGBA(new Uint8Array(atlasBuf), 'image/png'),
    decodeImageBytesToRGBA(new Uint8Array(mouthBuf), 'image/png')
  ]);
  faceUVMap = new Uint32Array(mapBuf);
}

// ------------------------------------------------------------
// Secondary Physics State (Hair, Boobs, Bums Spring-Dampers)
// ------------------------------------------------------------
function makeSpring(stiffness, damping, maxDisp) {
  return {
    px: 0, py: 0, pz: 0,
    vx: 0, vy: 0, vz: 0,
    stiffness,
    damping,
    maxDisp
  };
}

function stepSpring(sp, ax, ay, az, dt) {
  const fx = -sp.stiffness * sp.px - sp.damping * sp.vx + ax;
  const fy = -sp.stiffness * sp.py - sp.damping * sp.vy + ay;
  const fz = -sp.stiffness * sp.pz - sp.damping * sp.vz + az;
  sp.vx += fx * dt;
  sp.vy += fy * dt;
  sp.vz += fz * dt;
  sp.px += sp.vx * dt;
  sp.py += sp.vy * dt;
  sp.pz += sp.vz * dt;
  const mag = Math.hypot(sp.px, sp.py, sp.pz);
  if (mag > sp.maxDisp) {
    const s = sp.maxDisp / mag;
    sp.px *= s; sp.py *= s; sp.pz *= s;
    sp.vx *= 0.7; sp.vy *= 0.7; sp.vz *= 0.7;
  }
}

const hairSpring  = makeSpring(58.0, 5.2, 0.14);
const bustSpringL = makeSpring(140.0, 9.5, 0.022);
const bustSpringR = makeSpring(140.0, 9.5, 0.022);
const gluteSpringL = makeSpring(120.0, 10.0, 0.024);
const gluteSpringR = makeSpring(120.0, 10.0, 0.024);

let hairPhysMult = 1.0;
let boobsPhysMult = 1.0;
let bumsPhysMult = 1.0;

const hairDisp  = new Float32Array(3);
const bustLDisp = new Float32Array(3);
const bustRDisp = new Float32Array(3);
const gluteLDisp = new Float32Array(3);
const gluteRDisp = new Float32Array(3);

// Bone tracking for velocity/acceleration impulse
let prevBoneSampleValid = false;
const prevHeadPos = [0, 0, 0], prevHeadVel = [0, 0, 0];
const prevChestPos = [0, 0, 0], prevChestVel = [0, 0, 0];
const prevHipsPos = [0, 0, 0], prevHipsVel = [0, 0, 0];

function triggerBounceImpulse() {
  hairSpring.vx += 0.55; hairSpring.vy -= 0.40; hairSpring.vz -= 0.75;
  bustSpringL.vy -= 0.42; bustSpringL.vz += 0.34; bustSpringL.vx -= 0.12;
  bustSpringR.vy -= 0.38; bustSpringR.vz += 0.36; bustSpringR.vx += 0.12;
  gluteSpringL.vy -= 0.38; gluteSpringL.vz -= 0.32; gluteSpringL.vx -= 0.10;
  gluteSpringR.vy -= 0.36; gluteSpringR.vz -= 0.34; gluteSpringR.vx += 0.10;
  softwareDirty = true;
}

// ------------------------------------------------------------
// GLB Loader (Rigged + Animated + Physics)
// ------------------------------------------------------------
const modelCache = new Map();
let activeModel = null;
let activeModelKey = 'enhanced';
let softwareDirty = true;

let activeAnimIdx = -1; // -1 = Pose / Procedural Animation mode
let activePose = 'rest';
let animPlaying = true;
let animTime = 0.0;
let poseTime = 0.0;
let lastSwAnimTime = 0;
let roomPropsModel = null;
let showRoomProps = true;

// Room walk / roam navigation state
const HOME_POS = { x: 0.0, z: 0.25, yaw: 0.0 };
const PROP_POSES = new Set(['sit_bed', 'lean_bed', 'sleep_bed', 'work_pc', 'lounge_chair']);
const ROAM_TOUR = [
  { pose: 'sit_bed', anim: -1, hold: 3.2, label: '🛏 Sit on Bed' },
  { pose: 'wave', anim: -1, hold: 2.8, label: '👋 Wave Hello' },
  { pose: 'work_pc', anim: -1, hold: 3.4, label: '💻 Work at Computer' },
  { pose: 'lean_bed', anim: -1, hold: 3.2, label: '🛋 Lean on Bed' },
  { pose: 'heart', anim: -1, hold: 2.8, label: '🫶 Heart Pose' }
];
let charPosX = HOME_POS.x;
let charPosZ = HOME_POS.z;
let charYaw = HOME_POS.yaw;
let navState = 'idle'; // 'idle' | 'rising' | 'walking' | 'settling'
let navTimer = 0.0;
let navDuration = 0.4;
let walkAnimTime = 0.0;
let riseTargetX = HOME_POS.x, riseTargetZ = HOME_POS.z;
let navTargetX = HOME_POS.x, navTargetZ = HOME_POS.z;
let autoRoam = false;
let roamHoldTimer = 0.0;
let roamStep = 0;
let snapT = [0, 0.94, 0];
let snapR = null;
let lastCurPoseAtSeated = false;

function getApproachDest(poseName) {
  if (poseName === 'sit_bed' || poseName === 'lean_bed' || poseName === 'sleep_bed') {
    return { x: -1.66, z: 0.40, isProp: true };
  }
  if (poseName === 'work_pc' || poseName === 'lounge_chair') {
    return { x: 1.34, z: -0.05, isProp: true };
  }
  return { x: HOME_POS.x, z: HOME_POS.z, isProp: false };
}

function savePoseSnapshot(rig) {
  const hipsNode = rig.skinJoints[0];
  snapT = [...rig.curT[hipsNode]];
  snapR = rig.curR.map((q) => [...q]);
}

function slerpQuatArr(a, b, t, out) {
  let dot = a[0]*b[0] + a[1]*b[1] + a[2]*b[2] + a[3]*b[3];
  const s = dot < 0 ? -1 : 1;
  let x = a[0] * (1 - t) + b[0] * s * t;
  let y = a[1] * (1 - t) + b[1] * s * t;
  let z = a[2] * (1 - t) + b[2] * s * t;
  let w = a[3] * (1 - t) + b[3] * s * t;
  const len = Math.hypot(x, y, z, w) || 1;
  out[0] = x / len; out[1] = y / len; out[2] = z / len; out[3] = w / len;
}

function smoothstep01(t) {
  const u = Math.max(0, Math.min(1, t));
  return u * u * (3 - 2 * u);
}

function beginNavigateToTarget(nextPose, nextAnimIdx) {
  const dest = getApproachDest(nextAnimIdx >= 0 ? 'rest' : nextPose);
  const rig = activeModel && activeModel.rig;
  if (rig) savePoseSnapshot(rig);
  navTargetX = dest.x;
  navTargetZ = dest.z;

  const curFromProp = lastCurPoseAtSeated;
  const curSpot = curFromProp ? getApproachDest(lastCurPoseAtSeated) : { x: charPosX, z: charPosZ };
  const distFromDest = Math.hypot(dest.x - charPosX, dest.z - charPosZ);

  if (curFromProp && (curFromProp !== nextPose || nextAnimIdx >= 0)) {
    // Rise from current furniture onto its adjacent standing spot before walking
    riseTargetX = curSpot.x;
    riseTargetZ = curSpot.z;
    navState = 'rising';
    navTimer = 0.0;
    navDuration = 0.36;
  } else if (distFromDest > 0.08) {
    navState = 'walking';
    navTimer = 0.0;
    walkAnimTime = 0.0;
  } else {
    charPosX = dest.x;
    charPosZ = dest.z;
    if (dest.isProp) {
      navState = 'settling';
      navTimer = 0.0;
      navDuration = 0.45;
    } else {
      navState = 'idle';
    }
  }
  lastCurPoseAtSeated = (nextAnimIdx < 0 && PROP_POSES.has(nextPose)) ? nextPose : false;
}

async function loadGLB(url, isEnhanced) {
  if (modelCache.has(url)) return modelCache.get(url);

  const resp = await fetch(url);
  if (!resp.ok) throw new Error(`Failed to fetch ${url}: ${resp.status}`);
  const buf = await resp.arrayBuffer();
  const dv = new DataView(buf);
  if (dv.getUint32(0, true) !== 0x46546c67) throw new Error('Invalid GLB magic');

  let offset = 12;
  let jsonObj = null;
  let binStart = 0;
  while (offset < buf.byteLength) {
    const chunkLen = dv.getUint32(offset, true);
    const chunkType = dv.getUint32(offset + 4, true);
    if (chunkType === 0x4e4f534a) {
      jsonObj = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, offset + 8, chunkLen)));
    } else if (chunkType === 0x004e4942) {
      binStart = offset + 8;
    }
    offset += 8 + chunkLen;
  }

  const prim = jsonObj.meshes[0].primitives[0];
  const getTyped = (accIdx) => {
    const acc = jsonObj.accessors[accIdx];
    const bv = jsonObj.bufferViews[acc.bufferView];
    const start = binStart + (bv.byteOffset || 0) + (acc.byteOffset || 0);
    const comps = acc.type === 'VEC4' ? 4 : acc.type === 'VEC3' ? 3 : acc.type === 'VEC2' ? 2 : acc.type === 'MAT4' ? 16 : 1;
    if (acc.componentType === 5126) return new Float32Array(buf, start, acc.count * comps);
    if (acc.componentType === 5125) return new Uint32Array(buf, start, acc.count * comps);
    if (acc.componentType === 5121) return new Uint8Array(buf, start, acc.count * comps);
    throw new Error('Unsupported componentType: ' + acc.componentType);
  };

  const posAcc = jsonObj.accessors[prim.attributes.POSITION];
  const basePositions = new Float32Array(getTyped(prim.attributes.POSITION));
  const positions = new Float32Array(basePositions);
  const normals = getTyped(prim.attributes.NORMAL);
  const uvs = getTyped(prim.attributes.TEXCOORD_0);
  const indices = getTyped(prim.indices);

  const hasRig = Boolean(jsonObj.skins && jsonObj.skins.length > 0 && prim.attributes.JOINTS_0 !== undefined);
  const jointsAttr = hasRig ? getTyped(prim.attributes.JOINTS_0) : null;
  const weightsAttr = hasRig ? getTyped(prim.attributes.WEIGHTS_0) : null;
  const physicsAttr = (prim.attributes._PHYSICS !== undefined) ? getTyped(prim.attributes._PHYSICS) : null;

  const minY = posAcc.min[1];
  const midX = 0.5 * (posAcc.min[0] + posAcc.max[0]);
  const midZ = 0.5 * (posAcc.min[2] + posAcc.max[2]);
  const modelOffset = hasRig ? [0, 0, 0] : [-midX, -minY, -midZ];

  // Collect face vertex indices in mu_rigged.glb rest coords (y in 1.40..1.63)
  const faceVertIndices = [];
  if (isEnhanced) {
    for (let i = 0; i < positions.length / 3; i++) {
      const x = basePositions[i * 3];
      const y = basePositions[i * 3 + 1];
      const z = basePositions[i * 3 + 2];
      if (y > 1.40 && y < 1.63 && Math.abs(x) < 0.085 && z > 0.09) {
        faceVertIndices.push(i);
      }
    }
  }

  // Parse skeleton & animations
  let rig = null;
  if (hasRig) {
    const nodes = jsonObj.nodes;
    const nodeCount = nodes.length;
    const parent = new Int32Array(nodeCount).fill(-1);
    for (let i = 0; i < nodeCount; i++) {
      for (const ch of (nodes[i].children || [])) parent[ch] = i;
    }
    const baseT = nodes.map((n) => n.translation ? [...n.translation] : [0, 0, 0]);
    const baseR = nodes.map((n) => n.rotation ? [...n.rotation] : [0, 0, 0, 1]);
    const baseS = nodes.map((n) => n.scale ? [...n.scale] : [1, 1, 1]);

    // Topological order from roots
    const topoOrder = [];
    const visit = (ni) => {
      topoOrder.push(ni);
      for (const ch of (nodes[ni].children || [])) visit(ch);
    };
    for (const root of jsonObj.scenes[0].nodes) visit(root);

    const skin = jsonObj.skins[0];
    const skinJoints = skin.joints;
    const ibmFlat = getTyped(skin.inverseBindMatrices);
    const ibms = [];
    for (let j = 0; j < skinJoints.length; j++) {
      ibms.push(ibmFlat.subarray(j * 16, (j + 1) * 16));
    }

    const animations = (jsonObj.animations || []).map((anim) => {
      let duration = 0;
      const tracks = anim.channels.map((ch) => {
        const samp = anim.samplers[ch.sampler];
        const times = getTyped(samp.input);
        const values = getTyped(samp.output);
        if (times.length > 0 && times[times.length - 1] > duration) {
          duration = times[times.length - 1];
        }
        return {
          node: ch.target.node,
          path: ch.target.path,
          times,
          values
        };
      });
      return { name: anim.name, duration: Math.max(duration, 0.01), tracks };
    });

    rig = {
      nodeCount,
      parent,
      topoOrder,
      baseT,
      baseR,
      baseS,
      skinJoints,
      ibms,
      animations,
      localMats: Array.from({ length: nodeCount }, () => mat4Identity()),
      worldMats: Array.from({ length: nodeCount }, () => mat4Identity()),
      jointMatsFlat: new Float32Array(skinJoints.length * 16),
      curT: baseT.map((v) => [...v]),
      curR: baseR.map((v) => [...v]),
      curS: baseS.map((v) => [...v])
    };
  }

  const getImgBytes = (i) => {
    const imgDef = jsonObj.images[i];
    const bv = jsonObj.bufferViews[imgDef.bufferView];
    return { bytes: new Uint8Array(buf, binStart + (bv.byteOffset || 0), bv.byteLength), mime: imgDef.mimeType };
  };

  const b0 = getImgBytes(0);
  const baseImgRGBA = await decodeImageBytesToRGBA(b0.bytes, b0.mime);
  const origBaseData = new Uint8ClampedArray(baseImgRGBA.data);
  const workBaseData = baseImgRGBA.data;

  const model = {
    isEnhanced,
    hasRig,
    rig,
    indexCount: indices.length,
    vertCount: positions.length / 3,
    offset: modelOffset,
    basePositions,
    positions,
    skinnedPositions: new Float32Array(positions.length),
    skinnedNormals: new Float32Array(normals.length),
    faceVertIndices: new Uint32Array(faceVertIndices),
    normals,
    uvs,
    indices,
    jointsAttr,
    weightsAttr,
    physicsAttr,
    origBaseData,
    workBaseData,
    texW: baseImgRGBA.width,
    texH: baseImgRGBA.height
  };

  if (gl) {
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);

    const posVBO = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, posVBO);
    gl.bufferData(gl.ARRAY_BUFFER, positions, gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);

    const bindStatic = (loc, arr, size) => {
      const b = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, b);
      gl.bufferData(gl.ARRAY_BUFFER, arr, gl.STATIC_DRAW);
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, size, gl.FLOAT, false, 0, 0);
    };
    bindStatic(1, normals, 3);
    bindStatic(2, uvs, 2);

    if (hasRig) {
      const jb = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, jb);
      gl.bufferData(gl.ARRAY_BUFFER, jointsAttr, gl.STATIC_DRAW);
      gl.enableVertexAttribArray(3);
      gl.vertexAttribIPointer(3, 4, gl.UNSIGNED_BYTE, 0, 0);

      bindStatic(4, weightsAttr, 4);
      bindStatic(5, physicsAttr, 4);
    } else {
      const zeroJ = new Uint8Array(model.vertCount * 4);
      const zeroF = new Float32Array(model.vertCount * 4);
      const jb = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, jb);
      gl.bufferData(gl.ARRAY_BUFFER, zeroJ, gl.STATIC_DRAW);
      gl.enableVertexAttribArray(3);
      gl.vertexAttribIPointer(3, 4, gl.UNSIGNED_BYTE, 0, 0);
      bindStatic(4, zeroF, 4);
      bindStatic(5, zeroF, 4);
    }

    const ibo = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ibo);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices, gl.STATIC_DRAW);

    const uploadRGBA = (rgba, w, h, srgb) => {
      const tex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texImage2D(gl.TEXTURE_2D, 0, srgb ? gl.SRGB8_ALPHA8 : gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, rgba);
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
      return tex;
    };

    const b1 = getImgBytes(1);
    const b2 = getImgBytes(2);
    const [ormRGBA, normRGBA] = await Promise.all([
      decodeImageBytesToRGBA(b1.bytes, b1.mime),
      decodeImageBytesToRGBA(b2.bytes, b2.mime)
    ]);

    model.vao = vao;
    model.posVBO = posVBO;
    model.texBase = uploadRGBA(workBaseData, model.texW, model.texH, true);
    model.texORM = uploadRGBA(ormRGBA.data, ormRGBA.width, ormRGBA.height, false);
    model.texNorm = uploadRGBA(normRGBA.data, normRGBA.width, normRGBA.height, false);
  } else {
    const b1 = getImgBytes(1);
    const swORM = await decodeImageBytesToRGBA(b1.bytes, b1.mime);
    model.swBase = { data: workBaseData, width: model.texW, height: model.texH };
    model.swORM = swORM;
  }

  modelCache.set(url, model);
  return model;
}

// ------------------------------------------------------------
// Evaluate Skeletal Animation + Hair/Boobs/Bums Spring Physics
// ------------------------------------------------------------
function sampleTrack(times, values, comps, t, isQuat, out) {
  const n = times.length;
  if (n === 0) return;
  if (n === 1 || t <= times[0]) {
    for (let k = 0; k < comps; k++) out[k] = values[k];
    return;
  }
  if (t >= times[n - 1]) {
    const off = (n - 1) * comps;
    for (let k = 0; k < comps; k++) out[k] = values[off + k];
    return;
  }
  // Binary search
  let lo = 0, hi = n - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >>> 1;
    if (times[mid] <= t) lo = mid; else hi = mid;
  }
  const span = Math.max(times[hi] - times[lo], 1e-6);
  const alpha = (t - times[lo]) / span;
  const o0 = lo * comps, o1 = hi * comps;

  if (isQuat) {
    let dot = values[o0]*values[o1] + values[o0+1]*values[o1+1] + values[o0+2]*values[o1+2] + values[o0+3]*values[o1+3];
    const s1 = dot < 0 ? -1 : 1;
    let x = values[o0] * (1 - alpha) + values[o1] * s1 * alpha;
    let y = values[o0+1] * (1 - alpha) + values[o1+1] * s1 * alpha;
    let z = values[o0+2] * (1 - alpha) + values[o1+2] * s1 * alpha;
    let w = values[o0+3] * (1 - alpha) + values[o1+3] * s1 * alpha;
    const len = Math.hypot(x, y, z, w) || 1;
    out[0] = x / len; out[1] = y / len; out[2] = z / len; out[3] = w / len;
  } else {
    for (let k = 0; k < comps; k++) {
      out[k] = values[o0 + k] * (1 - alpha) + values[o1 + k] * alpha;
    }
  }
}

const tmpQ = [0, 0, 0, 1];
const tmpQ2 = [0, 0, 0, 1];

function applyWorldRotDelta(rig, ni, wx, wy, wz, angle) {
  if (Math.abs(angle) < 1e-5) return;
  mat4FromTRS(rig.curT[ni], rig.curR[ni], rig.curS[ni], rig.localMats[ni]);
  const p = rig.parent[ni];
  const W = p >= 0 ? mat4Mul(rig.worldMats[p], rig.localMats[ni]) : rig.localMats[ni];
  const lx = W[0]*wx + W[1]*wy + W[2]*wz;
  const ly = W[4]*wx + W[5]*wy + W[6]*wz;
  const lz = W[8]*wx + W[9]*wy + W[10]*wz;
  const len = Math.hypot(lx, ly, lz) || 1;
  const half = angle * 0.5, s = Math.sin(half);
  const qd = [(lx/len)*s, (ly/len)*s, (lz/len)*s, Math.cos(half)];
  const qOut = [0, 0, 0, 1];
  quatMul(rig.curR[ni], qd, qOut);
  rig.curR[ni] = qOut;
}

function updateRigAndPhysics(dt, nowSec) {
  if (!activeModel || !activeModel.hasRig) return;
  const rig = activeModel.rig;

  // Reset TRS to bind pose
  for (let i = 0; i < rig.nodeCount; i++) {
    rig.curT[i][0] = rig.baseT[i][0]; rig.curT[i][1] = rig.baseT[i][1]; rig.curT[i][2] = rig.baseT[i][2];
    rig.curR[i][0] = rig.baseR[i][0]; rig.curR[i][1] = rig.baseR[i][1]; rig.curR[i][2] = rig.baseR[i][2]; rig.curR[i][3] = rig.baseR[i][3];
    rig.curS[i][0] = rig.baseS[i][0]; rig.curS[i][1] = rig.baseS[i][1]; rig.curS[i][2] = rig.baseS[i][2];
  }

  let wrapped = false;
  if (animPlaying && activeAnimIdx < 0 && activePose !== 'rest' && navState === 'idle') {
    poseTime += dt;
  }

  const evalDestinationPose = () => {
    const nodePoseDeltas = new Map();
    const queueDelta = (jointIdx, wx, wy, wz, ang) => {
      const ni = rig.skinJoints[jointIdx];
      if (!nodePoseDeltas.has(ni)) nodePoseDeltas.set(ni, []);
      nodePoseDeltas.get(ni).push([wx, wy, wz, ang]);
    };

    if (activeAnimIdx >= 0 && activeAnimIdx < rig.animations.length) {
      const anim = rig.animations[activeAnimIdx];
      if (animPlaying && navState === 'idle') {
        const nextT = animTime + dt;
        if (nextT >= anim.duration) wrapped = true;
        animTime = nextT % anim.duration;
      }
      for (let i = 0; i < anim.tracks.length; i++) {
        const tr = anim.tracks[i];
        if (tr.path === 'translation') sampleTrack(tr.times, tr.values, 3, animTime, false, rig.curT[tr.node]);
        else if (tr.path === 'rotation') sampleTrack(tr.times, tr.values, 4, animTime, true, rig.curR[tr.node]);
        else if (tr.path === 'scale') sampleTrack(tr.times, tr.values, 3, animTime, false, rig.curS[tr.node]);
      }
      const hipsNode = rig.skinJoints[0];
      rig.curT[hipsNode][0] = HOME_POS.x;
      rig.curT[hipsNode][2] = HOME_POS.z;
    } else if (activePose === 'sit_bed') {
      const hipsNode = rig.skinJoints[0];
      const yaw = -0.27;
      const rx = Math.cos(yaw), rz = -Math.sin(yaw);
      const fx = Math.sin(yaw), fz =  Math.cos(yaw);
      rig.curT[hipsNode] = [-1.84, 0.56, -0.02];
      queueDelta(0, 0, 1, 0, yaw);
      queueDelta(0, rx, 0, rz, 0.05);
      queueDelta(42, rx, 0, rz, -1.42); queueDelta(42, fx, 0, fz, -0.06);
      queueDelta(48, rx, 0, rz, -1.42); queueDelta(48, fx, 0, fz,  0.06);
      queueDelta(43, rx, 0, rz,  1.45);
      queueDelta(49, rx, 0, rz,  1.45);
      const breath = Math.sin(poseTime * 2.1);
      queueDelta(1, rx, 0, rz, 0.08 + breath * 0.015);
      queueDelta(5, 0, 1, 0, Math.sin(poseTime * 0.7) * 0.06);
      queueDelta(11, fx, 0, fz, -0.58); queueDelta(11, rx, 0, rz, 0.16);
      queueDelta(27, fx, 0, fz,  0.58); queueDelta(27, rx, 0, rz, 0.16);
      queueDelta(12, rx, 0, rz, -0.25);
      queueDelta(28, rx, 0, rz, -0.25);
    } else if (activePose === 'lean_bed') {
      const hipsNode = rig.skinJoints[0];
      const yaw = 1.30;
      const rx = Math.cos(yaw), rz = -Math.sin(yaw);
      const fx = Math.sin(yaw), fz =  Math.cos(yaw);
      rig.curT[hipsNode] = [-2.06, 0.58, -0.54];
      queueDelta(0, 0, 1, 0, yaw);
      queueDelta(0, rx, 0, rz, -0.50);
      const breath = Math.sin(poseTime * 1.9);
      queueDelta(1, rx, 0, rz, -0.10 + breath * 0.015);
      queueDelta(2, rx, 0, rz, -0.08);
      queueDelta(5, rx, 0, rz,  0.42);
      queueDelta(5, 0, 1, 0, Math.sin(poseTime * 0.6) * 0.08);
      queueDelta(42, rx, 0, rz, -1.02); queueDelta(42, fx, 0, fz, -0.08);
      queueDelta(43, rx, 0, rz,  0.30);
      queueDelta(48, rx, 0, rz, -1.24); queueDelta(48, fx, 0, fz,  0.08);
      queueDelta(49, rx, 0, rz,  0.68);
      queueDelta(11, fx, 0, fz, -0.52); queueDelta(11, rx, 0, rz, 0.30);
      queueDelta(27, fx, 0, fz,  0.52); queueDelta(27, rx, 0, rz, 0.30);
    } else if (activePose === 'sleep_bed') {
      const hipsNode = rig.skinJoints[0];
      const yaw = 1.30;
      const rx = Math.cos(yaw), rz = -Math.sin(yaw);
      const fx = Math.sin(yaw), fz =  Math.cos(yaw);
      const breath = Math.sin(poseTime * 1.4);
      rig.curT[hipsNode] = [-2.08, 0.56 + breath * 0.005, -0.55];
      queueDelta(0, 0, 1, 0, yaw);
      queueDelta(0, rx, 0, rz, -1.38);
      queueDelta(0, fx, 0, fz,  0.22);
      queueDelta(1, rx, 0, rz, -0.06 + breath * 0.02);
      queueDelta(5, rx, 0, rz,  0.20);
      queueDelta(5, 0, 1, 0,   0.26);
      queueDelta(42, rx, 0, rz, -0.42); queueDelta(42, fx, 0, fz, -0.06);
      queueDelta(43, rx, 0, rz,  0.58);
      queueDelta(48, rx, 0, rz, -0.62); queueDelta(48, fx, 0, fz,  0.06);
      queueDelta(49, rx, 0, rz,  0.86);
      queueDelta(11, fx, 0, fz, -0.46); queueDelta(11, rx, 0, rz, -0.35);
      queueDelta(12, rx, 0, rz, -0.55);
      queueDelta(27, fx, 0, fz,  0.42); queueDelta(27, rx, 0, rz, -0.45);
      queueDelta(28, rx, 0, rz, -0.75);
    } else if (activePose === 'work_pc') {
      const hipsNode = rig.skinJoints[0];
      const yaw = Math.PI - 1.30;
      const rx = Math.cos(yaw), rz = -Math.sin(yaw);
      const fx = Math.sin(yaw), fz =  Math.cos(yaw);
      rig.curT[hipsNode] = [1.76, 0.57, -0.18];
      queueDelta(0, 0, 1, 0, yaw);
      queueDelta(42, rx, 0, rz, -1.48); queueDelta(42, fx, 0, fz, -0.05);
      queueDelta(48, rx, 0, rz, -1.48); queueDelta(48, fx, 0, fz,  0.05);
      queueDelta(43, rx, 0, rz,  1.52);
      queueDelta(49, rx, 0, rz,  1.52);
      const breath = Math.sin(poseTime * 2.2);
      queueDelta(1, rx, 0, rz, 0.12 + breath * 0.012);
      queueDelta(2, rx, 0, rz, 0.08);
      queueDelta(5, 0, 1, 0, Math.sin(poseTime * 1.1) * 0.14);
      queueDelta(5, rx, 0, rz, -0.06);
      const typeL = Math.sin(poseTime * 13.5) * 0.06;
      const typeR = Math.cos(poseTime * 13.5) * 0.06;
      queueDelta(11, fx, 0, fz, -0.68); queueDelta(11, rx, 0, rz, -0.82);
      queueDelta(27, fx, 0, fz,  0.68); queueDelta(27, rx, 0, rz, -0.82);
      queueDelta(12, rx, 0, rz, -0.42 + typeL); queueDelta(12, 0, 1, 0, -0.22);
      queueDelta(28, rx, 0, rz, -0.42 + typeR); queueDelta(28, 0, 1, 0,  0.22);
    } else if (activePose === 'lounge_chair') {
      const hipsNode = rig.skinJoints[0];
      const yaw = Math.PI - 1.30;
      const rx = Math.cos(yaw), rz = -Math.sin(yaw);
      const fx = Math.sin(yaw), fz =  Math.cos(yaw);
      rig.curT[hipsNode] = [1.74, 0.56, -0.17];
      queueDelta(0, 0, 1, 0, yaw);
      queueDelta(0, rx, 0, rz, -0.14);
      const sway = Math.sin(poseTime * 2.0);
      queueDelta(1, rx, 0, rz, -0.12 + sway * 0.015);
      queueDelta(5, rx, 0, rz,  0.14);
      queueDelta(5, 0, 1, 0, sway * 0.10);
      queueDelta(42, rx, 0, rz, -1.24); queueDelta(42, fx, 0, fz, -0.07);
      queueDelta(48, rx, 0, rz, -1.32); queueDelta(48, fx, 0, fz,  0.07);
      queueDelta(43, rx, 0, rz,  0.88);
      queueDelta(49, rx, 0, rz,  1.05);
      queueDelta(11, fx, 0, fz, -0.54); queueDelta(11, rx, 0, rz, -0.15);
      queueDelta(12, rx, 0, rz, -0.65);
      queueDelta(27, fx, 0, fz,  0.62); queueDelta(27, rx, 0, rz, -0.78);
      queueDelta(28, rx, 0, rz, -0.45 + Math.sin(poseTime * 4.5) * 0.06);
    } else if (activePose === 'wave') {
      const hipsNode = rig.skinJoints[0];
      const sway = Math.sin(poseTime * 2.6);
      const wave = Math.sin(poseTime * 7.8);
      rig.curT[hipsNode][0] = HOME_POS.x + sway * 0.025;
      rig.curT[hipsNode][1] = rig.baseT[hipsNode][1] - Math.abs(sway) * 0.015;
      rig.curT[hipsNode][2] = HOME_POS.z;
      queueDelta(0, 0, 0, 1, sway * 0.05);
      queueDelta(1, 0, 0, 1, -0.06 + sway * 0.04);
      queueDelta(5, 0, 0, 1, 0.10);
      queueDelta(5, 0, 1, 0, sway * 0.08);
      // Left arm lowered with hand tucked neatly on waist
      queueDelta(11, 0, 0, 1, -0.48); queueDelta(11, 1, 0, 0, 0.10);
      queueDelta(12, 0, 0, 1, -0.72); queueDelta(12, 1, 0, 0, -0.45);
      // Right arm raised & elbow bent UP beside head, waving warmly
      queueDelta(27, 0, 0, 1, -1.48); queueDelta(27, 1, 0, 0, -0.22);
      queueDelta(28, 0, 0, 1, -1.05 + wave * 0.34); queueDelta(28, 1, 0, 0, -0.25);
      queueDelta(42, 0, 0, 1, -0.08);
      queueDelta(48, 0, 0, 1,  0.08);
    } else if (activePose === 'heart') {
      const hipsNode = rig.skinJoints[0];
      const sway = Math.sin(poseTime * 2.0);
      rig.curT[hipsNode][0] = HOME_POS.x;
      rig.curT[hipsNode][1] = rig.baseT[hipsNode][1] + Math.sin(poseTime * 4.0) * 0.008;
      rig.curT[hipsNode][2] = HOME_POS.z;
      queueDelta(0, 0, 0, 1, sway * 0.04);
      queueDelta(1, 1, 0, 0, -0.04);
      queueDelta(5, 0, 0, 1, -sway * 0.07);
      // Both upper arms lifted UP (+Z left, -Z right) and forearms arched INWARD OVER HEAD (+Z left, -Z right)!
      queueDelta(11, 0, 0, 1,  1.52); queueDelta(11, 1, 0, 0, -0.20);
      queueDelta(27, 0, 0, 1, -1.52); queueDelta(27, 1, 0, 0, -0.20);
      queueDelta(12, 0, 0, 1,  1.52); queueDelta(12, 1, 0, 0, -0.22);
      queueDelta(28, 0, 0, 1, -1.52); queueDelta(28, 1, 0, 0, -0.22);
      queueDelta(42, 0, 0, 1, -0.06);
      queueDelta(48, 0, 0, 1,  0.06);
    } else if (activePose === 'idol_dance') {
      const hipsNode = rig.skinJoints[0];
      const beat = poseTime * 4.6;
      const s1 = Math.sin(beat), s2 = Math.cos(beat), bounce = Math.abs(Math.sin(beat));
      rig.curT[hipsNode][0] = HOME_POS.x + s1 * 0.055;
      rig.curT[hipsNode][1] = rig.baseT[hipsNode][1] - bounce * 0.055;
      rig.curT[hipsNode][2] = HOME_POS.z;
      queueDelta(0, 0, 0, 1, s1 * 0.10);
      queueDelta(0, 0, 1, 0, s2 * 0.16);
      queueDelta(1, 0, 0, 1, -s1 * 0.12);
      queueDelta(2, 1, 0, 0, bounce * 0.08);
      queueDelta(5, 0, 0, 1, s1 * 0.10);
      queueDelta(5, 1, 0, 0, Math.sin(beat * 2) * 0.06);
      queueDelta(42, 1, 0, 0, -bounce * 0.30); queueDelta(43, 1, 0, 0, bounce * 0.52);
      queueDelta(48, 1, 0, 0, -bounce * 0.30); queueDelta(49, 1, 0, 0, bounce * 0.52);
      queueDelta(11, 0, 0, 1,  0.55 + s1 * 0.65); queueDelta(11, 1, 0, 0, -0.32);
      queueDelta(12, 0, 0, 1,  0.55); queueDelta(12, 1, 0, 0, -0.45 - s2 * 0.25);
      queueDelta(27, 0, 0, 1, -0.55 + s1 * 0.65); queueDelta(27, 1, 0, 0, -0.32);
      queueDelta(28, 0, 0, 1, -0.55); queueDelta(28, 1, 0, 0, -0.45 + s2 * 0.25);
    } else if (activePose === 'stretch') {
      const hipsNode = rig.skinJoints[0];
      const cyc = 0.5 + 0.5 * Math.sin(poseTime * 1.8 - 1.57);
      rig.curT[hipsNode][0] = HOME_POS.x;
      rig.curT[hipsNode][1] = rig.baseT[hipsNode][1] + cyc * 0.025;
      rig.curT[hipsNode][2] = HOME_POS.z;
      queueDelta(1, 1, 0, 0, -0.14 * cyc);
      queueDelta(2, 1, 0, 0, -0.10 * cyc);
      queueDelta(5, 1, 0, 0, -0.16 * cyc);
      queueDelta(5, 0, 0, 1, Math.sin(poseTime * 1.8) * 0.08);
      queueDelta(11, 0, 0, 1,  1.55 * cyc - 0.35 * (1 - cyc)); queueDelta(11, 1, 0, 0, -0.25 * cyc);
      queueDelta(27, 0, 0, 1, -1.55 * cyc + 0.35 * (1 - cyc)); queueDelta(27, 1, 0, 0, -0.25 * cyc);
      queueDelta(12, 0, 0, 1,  0.25 * cyc);
      queueDelta(28, 0, 0, 1, -0.25 * cyc);
    } else if (activePose === 'spin_pose') {
      const hipsNode = rig.skinJoints[0];
      const yaw = poseTime * 1.55;
      const rx = Math.cos(yaw), rz = -Math.sin(yaw);
      const fx = Math.sin(yaw), fz =  Math.cos(yaw);
      const bob = Math.abs(Math.sin(poseTime * 3.8));
      rig.curT[hipsNode][0] = HOME_POS.x;
      rig.curT[hipsNode][1] = rig.baseT[hipsNode][1] - bob * 0.03;
      rig.curT[hipsNode][2] = HOME_POS.z;
      queueDelta(0, 0, 1, 0, yaw);
      queueDelta(1, rx, 0, rz, 0.05);
      queueDelta(5, 0, 1, 0, Math.sin(poseTime * 2.0) * 0.14);
      queueDelta(11, fx, 0, fz, -0.44); queueDelta(11, rx, 0, rz, 0.14);
      queueDelta(12, fx, 0, fz, -0.58);
      queueDelta(27, fx, 0, fz, -1.25); queueDelta(27, rx, 0, rz, -0.35);
      queueDelta(28, fx, 0, fz, -0.85); queueDelta(28, rx, 0, rz, -0.25);
      queueDelta(42, rx, 0, rz, -0.10 * bob); queueDelta(43, rx, 0, rz, 0.22 * bob);
      queueDelta(48, rx, 0, rz, -0.10 * (1 - bob)); queueDelta(49, rx, 0, rz, 0.22 * (1 - bob));
    } else if (activePose === 'shy_fidget') {
      const hipsNode = rig.skinJoints[0];
      const sway = Math.sin(poseTime * 2.2);
      rig.curT[hipsNode][0] = HOME_POS.x;
      rig.curT[hipsNode][1] = rig.baseT[hipsNode][1] - 0.025;
      rig.curT[hipsNode][2] = HOME_POS.z;
      queueDelta(0, 0, 0, 1, sway * 0.045);
      queueDelta(1, 1, 0, 0, 0.08);
      queueDelta(5, 1, 0, 0, 0.16);
      queueDelta(5, 0, 1, 0, sway * 0.12);
      queueDelta(42, 0, 0, 1,  0.09); queueDelta(42, 1, 0, 0, -0.12); queueDelta(43, 1, 0, 0, 0.20);
      queueDelta(48, 0, 0, 1, -0.09); queueDelta(48, 1, 0, 0, -0.12); queueDelta(49, 1, 0, 0, 0.20);
      queueDelta(11, 0, 0, 1, -0.58); queueDelta(11, 1, 0, 0, -0.48);
      queueDelta(27, 0, 0, 1,  0.58); queueDelta(27, 1, 0, 0, -0.48);
      queueDelta(12, 0, 1, 0, -0.62); queueDelta(12, 1, 0, 0, -0.55);
      queueDelta(28, 0, 1, 0,  0.62); queueDelta(28, 1, 0, 0, -0.55);
    } else {
      const hipsNode = rig.skinJoints[0];
      rig.curT[hipsNode][0] = HOME_POS.x;
      rig.curT[hipsNode][2] = HOME_POS.z;
      const breath = Math.sin(nowSec * 2.1);
      quatFromEulerXYZ(breath * 0.015, 0, 0, tmpQ);
      quatMul(rig.curR[rig.skinJoints[2]], tmpQ, tmpQ2);
      rig.curR[rig.skinJoints[2]] = [...tmpQ2];
    }

    for (let k = 0; k < rig.topoOrder.length; k++) {
      const ni = rig.topoOrder[k];
      const deltas = nodePoseDeltas.get(ni);
      if (deltas) {
        for (let d = 0; d < deltas.length; d++) {
          applyWorldRotDelta(rig, ni, deltas[d][0], deltas[d][1], deltas[d][2], deltas[d][3]);
        }
      }
      mat4FromTRS(rig.curT[ni], rig.curR[ni], rig.curS[ni], rig.localMats[ni]);
      const p = rig.parent[ni];
      if (p >= 0) mat4Mul(rig.worldMats[p], rig.localMats[ni], rig.worldMats[ni]);
      else rig.worldMats[ni].set(rig.localMats[ni]);
    }
  };

  // Auto-Roam tour scheduler
  if (autoRoam && animPlaying && navState === 'idle') {
    roamHoldTimer += dt;
    if (roamHoldTimer >= ROAM_TOUR[roamStep].hold) {
      roamHoldTimer = 0.0;
      roamStep = (roamStep + 1) % ROAM_TOUR.length;
      const item = ROAM_TOUR[roamStep];
      activePose = item.pose;
      activeAnimIdx = item.anim;
      poseTime = 0.0;
      animBadge.textContent = item.label;
      beginNavigateToTarget(activePose, activeAnimIdx);
      setCameraGoal('room');
    }
  }

  // Evaluate walk/rise/settle navigation state machine
  const hipsNode = rig.skinJoints[0];
  if (navState === 'rising') {
    if (animPlaying) navTimer += dt;
    const u = smoothstep01(navTimer / navDuration);
    charPosX = snapT[0] * (1 - u) + riseTargetX * u;
    charPosZ = snapT[2] * (1 - u) + riseTargetZ * u;
    rig.curT[hipsNode][0] = charPosX;
    rig.curT[hipsNode][1] = snapT[1] * (1 - u) + rig.baseT[hipsNode][1] * u;
    rig.curT[hipsNode][2] = charPosZ;
    // Standing yaw pointing toward destination
    const dx = navTargetX - riseTargetX, dz = navTargetZ - riseTargetZ;
    if (Math.hypot(dx, dz) > 0.05) charYaw = Math.atan2(dx, dz);
    applyWorldRotDelta(rig, hipsNode, 0, 1, 0, charYaw);
    const standR = [...rig.curR[hipsNode]];
    if (snapR) {
      for (let i = 0; i < rig.nodeCount; i++) {
        const tgt = (i === hipsNode) ? standR : rig.baseR[i];
        slerpQuatArr(snapR[i], tgt, u, rig.curR[i]);
      }
    }
    for (let k = 0; k < rig.topoOrder.length; k++) {
      const ni = rig.topoOrder[k];
      mat4FromTRS(rig.curT[ni], rig.curR[ni], rig.curS[ni], rig.localMats[ni]);
      const p = rig.parent[ni];
      if (p >= 0) mat4Mul(rig.worldMats[p], rig.localMats[ni], rig.worldMats[ni]);
      else rig.worldMats[ni].set(rig.localMats[ni]);
    }
    if (navTimer >= navDuration) {
      charPosX = riseTargetX;
      charPosZ = riseTargetZ;
      const dist = Math.hypot(navTargetX - charPosX, navTargetZ - charPosZ);
      if (dist > 0.08) {
        navState = 'walking';
        walkAnimTime = 0.0;
      } else {
        savePoseSnapshot(rig);
        navState = 'settling';
        navTimer = 0.0;
        navDuration = PROP_POSES.has(activePose) ? 0.48 : 0.28;
      }
    }
  } else if (navState === 'walking') {
    const dx = navTargetX - charPosX;
    const dz = navTargetZ - charPosZ;
    const dist = Math.hypot(dx, dz);
    if (animPlaying) {
      const desiredYaw = Math.atan2(dx, dz);
      let dyaw = desiredYaw - charYaw;
      while (dyaw > Math.PI) dyaw -= Math.PI * 2;
      while (dyaw < -Math.PI) dyaw += Math.PI * 2;
      const maxTurn = 8.0 * dt;
      charYaw += Math.max(-maxTurn, Math.min(maxTurn, dyaw));

      const step = Math.min(dist, 1.35 * dt);
      if (dist > 1e-4) {
        charPosX += (dx / dist) * step;
        charPosZ += (dz / dist) * step;
      }
    }
    // Sample Mixamo Walking Woman (6) or Walking (1) across the room
    const walkAnim = rig.animations[6] || rig.animations[1];
    if (walkAnim) {
      if (animPlaying) walkAnimTime = (walkAnimTime + dt * 1.18) % walkAnim.duration;
      for (let i = 0; i < walkAnim.tracks.length; i++) {
        const tr = walkAnim.tracks[i];
        if (tr.path === 'translation') sampleTrack(tr.times, tr.values, 3, walkAnimTime, false, rig.curT[tr.node]);
        else if (tr.path === 'rotation') sampleTrack(tr.times, tr.values, 4, walkAnimTime, true, rig.curR[tr.node]);
        else if (tr.path === 'scale') sampleTrack(tr.times, tr.values, 3, walkAnimTime, false, rig.curS[tr.node]);
      }
    }
    rig.curT[hipsNode][0] = charPosX;
    rig.curT[hipsNode][2] = charPosZ;
    applyWorldRotDelta(rig, hipsNode, 0, 1, 0, charYaw);
    for (let k = 0; k < rig.topoOrder.length; k++) {
      const ni = rig.topoOrder[k];
      mat4FromTRS(rig.curT[ni], rig.curR[ni], rig.curS[ni], rig.localMats[ni]);
      const p = rig.parent[ni];
      if (p >= 0) mat4Mul(rig.worldMats[p], rig.localMats[ni], rig.worldMats[ni]);
      else rig.worldMats[ni].set(rig.localMats[ni]);
    }
    if (dist <= 0.06) {
      charPosX = navTargetX;
      charPosZ = navTargetZ;
      savePoseSnapshot(rig);
      navState = 'settling';
      navTimer = 0.0;
      navDuration = PROP_POSES.has(activePose) ? 0.50 : 0.30;
      if (!autoRoam && PROP_POSES.has(activePose) && CAM_PRESETS[activePose]) {
        setCameraGoal(activePose);
      }
    }
  } else if (navState === 'settling') {
    if (animPlaying) navTimer += dt;
    const u = smoothstep01(navTimer / navDuration);
    evalDestinationPose();
    const tgtHipsT = [...rig.curT[hipsNode]];
    rig.curT[hipsNode][0] = snapT[0] * (1 - u) + tgtHipsT[0] * u;
    rig.curT[hipsNode][1] = snapT[1] * (1 - u) + tgtHipsT[1] * u;
    rig.curT[hipsNode][2] = snapT[2] * (1 - u) + tgtHipsT[2] * u;
    if (snapR) {
      for (let i = 0; i < rig.nodeCount; i++) {
        slerpQuatArr(snapR[i], rig.curR[i], u, rig.curR[i]);
      }
    }
    for (let k = 0; k < rig.topoOrder.length; k++) {
      const ni = rig.topoOrder[k];
      mat4FromTRS(rig.curT[ni], rig.curR[ni], rig.curS[ni], rig.localMats[ni]);
      const p = rig.parent[ni];
      if (p >= 0) mat4Mul(rig.worldMats[p], rig.localMats[ni], rig.worldMats[ni]);
      else rig.worldMats[ni].set(rig.localMats[ni]);
    }
    if (navTimer >= navDuration) {
      navState = 'idle';
      charPosX = rig.curT[hipsNode][0];
      charPosZ = rig.curT[hipsNode][2];
    }
  } else {
    evalDestinationPose();
    charPosX = rig.curT[hipsNode][0];
    charPosZ = rig.curT[hipsNode][2];
  }

  const mHips = rig.worldMats[rig.skinJoints[0]];
  const mChest = rig.worldMats[rig.skinJoints[3]];
  const mHead = rig.worldMats[rig.skinJoints[5]];

  const hPos = [mHead[12], mHead[13], mHead[14]];
  const cPos = [mChest[12], mChest[13], mChest[14]];
  const pPos = [mHips[12], mHips[13], mHips[14]];

  let aHead = [0, 0, 0], aChest = [0, 0, 0], aHips = [0, 0, 0];
  if (prevBoneSampleValid && !wrapped && dt > 0.002) {
    const invDt = 1.0 / dt;
    const vh = [(hPos[0]-prevHeadPos[0])*invDt, (hPos[1]-prevHeadPos[1])*invDt, (hPos[2]-prevHeadPos[2])*invDt];
    const vc = [(cPos[0]-prevChestPos[0])*invDt, (cPos[1]-prevChestPos[1])*invDt, (cPos[2]-prevChestPos[2])*invDt];
    const vp = [(pPos[0]-prevHipsPos[0])*invDt, (pPos[1]-prevHipsPos[1])*invDt, (pPos[2]-prevHipsPos[2])*invDt];

    const clampAcc = (v) => Math.max(-18.0, Math.min(18.0, v));
    aHead  = [clampAcc((vh[0]-prevHeadVel[0])*invDt),  clampAcc((vh[1]-prevHeadVel[1])*invDt),  clampAcc((vh[2]-prevHeadVel[2])*invDt)];
    aChest = [clampAcc((vc[0]-prevChestVel[0])*invDt), clampAcc((vc[1]-prevChestVel[1])*invDt), clampAcc((vc[2]-prevChestVel[2])*invDt)];
    aHips  = [clampAcc((vp[0]-prevHipsVel[0])*invDt),  clampAcc((vp[1]-prevHipsVel[1])*invDt),  clampAcc((vp[2]-prevHipsVel[2])*invDt)];

    prevHeadVel[0]=vh[0]; prevHeadVel[1]=vh[1]; prevHeadVel[2]=vh[2];
    prevChestVel[0]=vc[0]; prevChestVel[1]=vc[1]; prevChestVel[2]=vc[2];
    prevHipsVel[0]=vp[0]; prevHipsVel[1]=vp[1]; prevHipsVel[2]=vp[2];
  }
  prevHeadPos[0]=hPos[0]; prevHeadPos[1]=hPos[1]; prevHeadPos[2]=hPos[2];
  prevChestPos[0]=cPos[0]; prevChestPos[1]=cPos[1]; prevChestPos[2]=cPos[2];
  prevHipsPos[0]=pPos[0]; prevHipsPos[1]=pPos[1]; prevHipsPos[2]=pPos[2];
  prevBoneSampleValid = true;

  // Transform chest/hips acceleration into local bone space via transpose of 3x3 rotation
  const toLocal = (m, a) => [
    m[0]*a[0] + m[1]*a[1] + m[2]*a[2],
    m[4]*a[0] + m[5]*a[1] + m[6]*a[2],
    m[8]*a[0] + m[9]*a[1] + m[10]*a[2]
  ];
  const locHeadA  = toLocal(mHead, aHead);
  const locChestA = toLocal(mChest, aChest);
  const locHipsA  = toLocal(mHips, aHips);

  // Subtle ambient breeze on hair
  const windX = Math.sin(nowSec * 1.9) * 0.22 + Math.sin(nowSec * 3.7) * 0.08;
  const windZ = Math.cos(nowSec * 1.4) * 0.16;

  // Step Spring-Damper Physics (sub-stepped for rock-solid stability)
  const subDt = Math.min(dt, 0.033) * 0.5;
  for (let s = 0; s < 2; s++) {
    stepSpring(hairSpring, -locHeadA[0]*0.32 + windX, -locHeadA[1]*0.22, -locHeadA[2]*0.36 + windZ, subDt);
    // Slight L/R asymmetry for natural organic chest & glute jiggle
    stepSpring(bustSpringL, -locChestA[0]*0.25, -locChestA[1]*0.42, -locChestA[2]*0.32, subDt);
    stepSpring(bustSpringR, -locChestA[0]*0.23, -locChestA[1]*0.40, -locChestA[2]*0.34, subDt);
    stepSpring(gluteSpringL, -locHipsA[0]*0.24, -locHipsA[1]*0.38, -locHipsA[2]*0.28, subDt);
    stepSpring(gluteSpringR, -locHipsA[0]*0.22, -locHipsA[1]*0.36, -locHipsA[2]*0.30, subDt);
  }

  // Apply Hair Physics rotation directly onto Bone_014 (joint 7) and Bone_013 (joint 8)!
  const b14Node = rig.skinJoints[7];
  const b13Node = rig.skinJoints[8];
  if (hairPhysMult > 0.001) {
    quatFromEulerXYZ(hairSpring.pz * 2.4 * hairPhysMult, 0, hairSpring.px * 2.2 * hairPhysMult, tmpQ);
    quatMul(rig.curR[b14Node], tmpQ, tmpQ2);
    rig.curR[b14Node] = [...tmpQ2];

    quatFromEulerXYZ(hairSpring.pz * 3.2 * hairPhysMult, 0, hairSpring.px * 2.8 * hairPhysMult, tmpQ);
    quatMul(rig.curR[b13Node], tmpQ, tmpQ2);
    rig.curR[b13Node] = [...tmpQ2];

    // Recompute affected hair bone world matrices
    mat4FromTRS(rig.curT[b14Node], rig.curR[b14Node], rig.curS[b14Node], rig.localMats[b14Node]);
    mat4Mul(rig.worldMats[rig.parent[b14Node]], rig.localMats[b14Node], rig.worldMats[b14Node]);
    mat4FromTRS(rig.curT[b13Node], rig.curR[b13Node], rig.curS[b13Node], rig.localMats[b13Node]);
    mat4Mul(rig.worldMats[rig.parent[b13Node]], rig.localMats[b13Node], rig.worldMats[b13Node]);
  }

  // Build final 54 joint matrices = world[joint] * inverseBindMatrix[joint]
  for (let j = 0; j < rig.skinJoints.length; j++) {
    mat4Mul(rig.worldMats[rig.skinJoints[j]], rig.ibms[j], rig.jointMatsFlat.subarray(j * 16, (j + 1) * 16));
  }

  // Pack vertex-level secondary displacement vectors scaled by user sliders
  hairDisp[0]   = hairSpring.px * 0.35 * hairPhysMult;
  hairDisp[1]   = hairSpring.py * 0.25 * hairPhysMult;
  hairDisp[2]   = hairSpring.pz * 0.35 * hairPhysMult;
  bustLDisp[0]  = bustSpringL.px * boobsPhysMult;
  bustLDisp[1]  = bustSpringL.py * boobsPhysMult;
  bustLDisp[2]  = bustSpringL.pz * boobsPhysMult;
  bustRDisp[0]  = bustSpringR.px * boobsPhysMult;
  bustRDisp[1]  = bustSpringR.py * boobsPhysMult;
  bustRDisp[2]  = bustSpringR.pz * boobsPhysMult;
  gluteLDisp[0] = gluteSpringL.px * bumsPhysMult;
  gluteLDisp[1] = gluteSpringL.py * bumsPhysMult;
  gluteLDisp[2] = gluteSpringL.pz * bumsPhysMult;
  gluteRDisp[0] = gluteSpringR.px * bumsPhysMult;
  gluteRDisp[1] = gluteSpringR.py * bumsPhysMult;
  gluteRDisp[2] = gluteSpringR.pz * bumsPhysMult;
}

// ------------------------------------------------------------
// Apply Expression + Speaking Viseme (UV Blend + 3D Face Morph)
// ------------------------------------------------------------
function applyExpression(exprIdx, intensity, visemeIdx = -1, mouthOpen = 0.0) {
  if (!activeModel || !activeModel.isEnhanced || !faceAtlas || !faceUVMap) return;

  const atlas = faceAtlas.data;
  const atlasW = faceAtlas.width;
  const cols = Math.max(3, Math.round(atlasW / TILE_RES));
  const row = Math.floor(exprIdx / cols);
  const col = exprIdx % cols;
  const offX = col * TILE_RES;
  const offY = row * TILE_RES;

  const useMouth = visemeIdx >= 0 && mouthAtlas;
  const mData = useMouth ? mouthAtlas.data : null;
  const mAtlasW = useMouth ? mouthAtlas.width : 0;
  const moodRow = EXPR_MOOD_ROW[exprIdx] || 0;
  const mOffX = useMouth ? visemeIdx * MW : 0;
  const mOffY = useMouth ? moodRow * MH : 0;

  const orig = activeModel.origBaseData;
  const work = activeModel.workBaseData;
  const nPairs = faceUVMap.length;

  for (let i = 0; i < nPairs; i += 2) {
    const texelIdx = faceUVMap[i];
    const meta = faceUVMap[i + 1];
    const fx = (meta >>> 18) & 0x3ff;
    const fy = (meta >>> 8) & 0x3ff;
    const baseW = (meta & 0xff) / 255.0;
    const w = baseW * intensity;

    const dst = texelIdx * 4;
    let r, g, b;
    if (exprIdx === 0 || intensity <= 0.001) {
      r = orig[dst]; g = orig[dst + 1]; b = orig[dst + 2];
    } else {
      const src = ((offY + fy) * atlasW + (offX + fx)) * 4;
      const invW = 1.0 - w;
      r = orig[dst] * invW + atlas[src] * w;
      g = orig[dst + 1] * invW + atlas[src + 1] * w;
      b = orig[dst + 2] * invW + atlas[src + 2] * w;
    }

    if (useMouth && fx >= MX0 && fx < MX0 + MW && fy >= MY0 && fy < MY0 + MH) {
      const mx = fx - MX0;
      const my = fy - MY0;
      const mSrc = ((mOffY + my) * mAtlasW + (mOffX + mx)) * 4;
      const ma = (mData[mSrc + 3] / 255.0) * baseW;
      const invMa = 1.0 - ma;
      r = r * invMa + mData[mSrc] * ma;
      g = g * invMa + mData[mSrc + 1] * ma;
      b = b * invMa + mData[mSrc + 2] * ma;
    }

    work[dst] = r | 0; work[dst + 1] = g | 0; work[dst + 2] = b | 0;
  }

  // 3D Vertex Morphing in mu_rigged.glb rest coords (Mouth y=1.502, Cheek y=1.524, Brow y=1.563)
  const bp = activeModel.basePositions;
  const pos = activeModel.positions;
  const fvi = activeModel.faceVertIndices;
  for (let k = 0; k < fvi.length; k++) {
    const vi = fvi[k] * 3;
    const bx = bp[vi], by = bp[vi + 1], bz = bp[vi + 2];
    let dx = 0, dy = 0, dz = 0;

    const dm2 = (bx / 0.025) ** 2 + ((by - 1.497) / 0.020) ** 2;
    const wMouth = Math.exp(-dm2 * 1.8);

    if (intensity > 0.001 && exprIdx !== 0) {
      const dcL = ((bx + 0.042) / 0.022) ** 2 + ((by - 1.524) / 0.018) ** 2;
      const dcR = ((bx - 0.041) / 0.022) ** 2 + ((by - 1.524) / 0.018) ** 2;
      const wCheek = Math.exp(-dcL * 2.0) + Math.exp(-dcR * 2.0);
      const dbL = ((bx + 0.037) / 0.024) ** 2 + ((by - 1.563) / 0.013) ** 2;
      const dbR = ((bx - 0.037) / 0.024) ** 2 + ((by - 1.563) / 0.013) ** 2;
      const wBrow = Math.exp(-dbL * 2.0) + Math.exp(-dbR * 2.0);

      if (exprIdx === 1 || exprIdx === 3 || exprIdx === 7 || exprIdx === 10 || exprIdx === 12) {
        dy += (0.0034 * wCheek + 0.0016 * wMouth) * intensity;
        dz += (0.0028 * wCheek) * intensity;
        if (exprIdx === 12) dy -= (0.0020 * wMouth * (by < 1.502 ? 1.0 : 0.25)) * intensity;
      } else if (exprIdx === 2 || exprIdx === 6 || exprIdx === 11) {
        const lower = by < 1.502 ? 1.0 : 0.25;
        const openScale = exprIdx === 11 ? 0.0034 : 0.0044;
        dy -= (openScale * wMouth * lower) * intensity;
        dz -= (0.0032 * wMouth * lower) * intensity;
        if (exprIdx === 6) dy += (0.0034 * wBrow) * intensity;
        if (exprIdx === 11) dy -= (0.0016 * wBrow) * intensity;
      } else if (exprIdx === 4 || exprIdx === 9 || exprIdx === 13) {
        dy += ((exprIdx === 9 ? 0.0016 : 0.0026) * wBrow - (exprIdx === 13 ? 0.0026 : 0.0016) * wMouth) * intensity;
        if (exprIdx === 9) dz += (0.0020 * wCheek) * intensity;
      } else if (exprIdx === 5 || exprIdx === 14) {
        dy -= ((exprIdx === 14 ? 0.0020 : 0.0038) * wBrow) * intensity;
        dz += (0.0028 * wBrow) * intensity;
        if (exprIdx === 14) dy += (0.0022 * wCheek) * intensity;
      } else if (exprIdx === 8) {
        dy += (0.0022 * Math.exp(-dcR * 2.0)) * intensity;
      }
    }

    if (mouthOpen > 0.001) {
      const jawWeight = by < 1.502 ? 1.0 : 0.22;
      dy -= 0.0062 * mouthOpen * wMouth * jawWeight;
      dz -= 0.0038 * mouthOpen * wMouth * jawWeight;
    }

    pos[vi] = bx + dx; pos[vi + 1] = by + dy; pos[vi + 2] = bz + dz;
  }

  if (gl) {
    gl.bindTexture(gl.TEXTURE_2D, activeModel.texBase);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.SRGB8_ALPHA8, activeModel.texW, activeModel.texH, 0, gl.RGBA, gl.UNSIGNED_BYTE, work);
    gl.generateMipmap(gl.TEXTURE_2D);

    gl.bindBuffer(gl.ARRAY_BUFFER, activeModel.posVBO);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, pos);
  } else {
    softwareDirty = true;
  }
}

// ------------------------------------------------------------
// Software 3D Rasterizer (CPU Skinning + Physics + Canvas2D)
// ------------------------------------------------------------
let swBuf = null;
let swZ = null;
let swImgData = null;

function renderSoftware3D(eye, vp, modelMat) {
  const W = canvas.width;
  const H = canvas.height;
  if (W <= 0 || H <= 0) return;

  if (!swImgData || swImgData.width !== W || swImgData.height !== H) {
    swImgData = ctx2d.createImageData(W, H);
    swBuf = new Uint32Array(swImgData.data.buffer);
    swZ = new Float32Array(W * H);
  }

  swBuf.fill(0);
  swZ.fill(1e9);

  if (!activeModel) {
    ctx2d.putImageData(swImgData, 0, 0);
    return;
  }

  const vCount = activeModel.vertCount;
  const basePos = activeModel.positions;
  const baseNrm = activeModel.normals;
  let pos = basePos;
  let nrm = baseNrm;

  // CPU skinning + physics when rigged & animated or physics active
  const physMag = Math.hypot(hairDisp[0], hairDisp[1], hairDisp[2], bustLDisp[1], gluteLDisp[1]);
  if (activeModel.hasRig && (activeAnimIdx >= 0 || activePose !== 'rest' || physMag > 0.0005)) {
    const sPos = activeModel.skinnedPositions;
    const sNrm = activeModel.skinnedNormals;
    const jA = activeModel.jointsAttr;
    const wA = activeModel.weightsAttr;
    const pA = activeModel.physicsAttr;
    const jm = activeModel.rig.jointMatsFlat;
    const useSkin = activeAnimIdx >= 0 || activePose !== 'rest' || hairPhysMult > 0.001;

    for (let i = 0; i < vCount; i++) {
      const i3 = i * 3, i4 = i * 4;
      const wh = pA[i4], wb = pA[i4+1], wg = pA[i4+2];
      const side = pA[i4+3] * 0.5 + 0.5;
      const px = basePos[i3]   + wh*hairDisp[0] + wb*(bustLDisp[0]*(1-side)+bustRDisp[0]*side) + wg*(gluteLDisp[0]*(1-side)+gluteRDisp[0]*side);
      const py = basePos[i3+1] + wh*hairDisp[1] + wb*(bustLDisp[1]*(1-side)+bustRDisp[1]*side) + wg*(gluteLDisp[1]*(1-side)+gluteRDisp[1]*side);
      const pz = basePos[i3+2] + wh*hairDisp[2] + wb*(bustLDisp[2]*(1-side)+bustRDisp[2]*side) + wg*(gluteLDisp[2]*(1-side)+gluteRDisp[2]*side);

      if (!useSkin) {
        sPos[i3] = px; sPos[i3+1] = py; sPos[i3+2] = pz;
        sNrm[i3] = baseNrm[i3]; sNrm[i3+1] = baseNrm[i3+1]; sNrm[i3+2] = baseNrm[i3+2];
        continue;
      }

      let m0=0,m1=0,m2=0, m4=0,m5=0,m6=0, m8=0,m9=0,m10=0, m12=0,m13=0,m14=0;
      for (let k = 0; k < 4; k++) {
        const w = wA[i4 + k];
        if (w <= 0.001) continue;
        const jo = jA[i4 + k] * 16;
        m0 += jm[jo]*w;   m1 += jm[jo+1]*w; m2 += jm[jo+2]*w;
        m4 += jm[jo+4]*w; m5 += jm[jo+5]*w; m6 += jm[jo+6]*w;
        m8 += jm[jo+8]*w; m9 += jm[jo+9]*w; m10 += jm[jo+10]*w;
        m12 += jm[jo+12]*w; m13 += jm[jo+13]*w; m14 += jm[jo+14]*w;
      }
      sPos[i3]   = m0*px + m4*py + m8*pz  + m12;
      sPos[i3+1] = m1*px + m5*py + m9*pz  + m13;
      sPos[i3+2] = m2*px + m6*py + m10*pz + m14;

      const nx = baseNrm[i3], ny = baseNrm[i3+1], nz = baseNrm[i3+2];
      sNrm[i3]   = m0*nx + m4*ny + m8*nz;
      sNrm[i3+1] = m1*nx + m5*ny + m9*nz;
      sNrm[i3+2] = m2*nx + m6*ny + m10*nz;
    }
    pos = sPos;
    nrm = sNrm;
  }

  function rasterizeSoftwareMesh(meshObj, posArr, nrmArr, mvpMat, cullBack = false) {
    const vCnt = meshObj.vertCount;
    const uvs = meshObj.uvs;
    const idx = meshObj.indices;
    const sx = new Float32Array(vCnt);
    const sy = new Float32Array(vCnt);
    const sz = new Float32Array(vCnt);
    const m0 = mvpMat[0], m1 = mvpMat[1], m2 = mvpMat[2], m3 = mvpMat[3];
    const m4 = mvpMat[4], m5 = mvpMat[5], m6 = mvpMat[6], m7 = mvpMat[7];
    const m8 = mvpMat[8], m9 = mvpMat[9], m10 = mvpMat[10], m11 = mvpMat[11];
    const m12 = mvpMat[12], m13 = mvpMat[13], m14 = mvpMat[14], m15 = mvpMat[15];
    const hw = W * 0.5, hh = H * 0.5;

    for (let i = 0; i < vCnt; i++) {
      const i3 = i * 3;
      const x = posArr[i3], y = posArr[i3 + 1], z = posArr[i3 + 2];
      const cw = m3 * x + m7 * y + m11 * z + m15;
      if (cw > 0.01) {
        const invw = 1.0 / cw;
        sx[i] = ((m0 * x + m4 * y + m8 * z + m12) * invw + 1.0) * hw;
        sy[i] = (1.0 - (m1 * x + m5 * y + m9 * z + m13) * invw) * hh;
        sz[i] = (m2 * x + m6 * y + m10 * z + m14) * invw;
      } else {
        sz[i] = 1e9;
      }
    }

    const tex = meshObj.swBase.data;
    const tw = meshObj.swBase.width;
    const th = meshObj.swBase.height;
    const orm = meshObj.swORM.data;
    const ow = meshObj.swORM.width;
    const oh = meshObj.swORM.height;
    const triCount = idx.length / 3;

    for (let t = 0; t < triCount; t++) {
      const t3 = t * 3;
      const i0 = idx[t3], i1 = idx[t3 + 1], i2 = idx[t3 + 2];
      const z0 = sz[i0], z1 = sz[i1], z2 = sz[i2];
      if (z0 > 1.0 || z1 > 1.0 || z2 > 1.0 || z0 < -1.0 || z1 < -1.0 || z2 < -1.0) continue;

      const x0 = sx[i0], y0 = sy[i0];
      const x1 = sx[i1], y1 = sy[i1];
      const x2 = sx[i2], y2 = sy[i2];
      const denom = (y1 - y2) * (x0 - x2) + (x2 - x1) * (y0 - y2);
      if (denom > -0.001 && denom < 0.001) continue;
      const invDen = 1.0 / denom;

      const minX = Math.max(0, Math.floor(Math.min(x0, x1, x2)));
      const maxX = Math.min(W - 1, Math.ceil(Math.max(x0, x1, x2)));
      const minY = Math.max(0, Math.floor(Math.min(y0, y1, y2)));
      const maxY = Math.min(H - 1, Math.ceil(Math.max(y0, y1, y2)));
      if (minX > maxX || minY > maxY) continue;

      const n0 = i0 * 3, n1 = i1 * 3, n2 = i2 * 3;
      let nx = nrmArr[n0] + nrmArr[n1] + nrmArr[n2];
      let ny = nrmArr[n0 + 1] + nrmArr[n1 + 1] + nrmArr[n2 + 1];
      let nz = nrmArr[n0 + 2] + nrmArr[n1 + 2] + nrmArr[n2 + 2];
      const nl = Math.hypot(nx, ny, nz) || 1.0;
      nx /= nl; ny /= nl; nz /= nl;

      const camDot = nx * (eye[0] - posArr[i0 * 3]) + ny * (eye[1] - posArr[i0 * 3 + 1]) + nz * (eye[2] - posArr[i0 * 3 + 2]);
      if (cullBack && camDot <= 0) continue;
      if (camDot < 0) { nx = -nx; ny = -ny; nz = -nz; }

      let lr = 1.0, lg = 1.0, lb = 1.0;
      if (lightMode !== 2 && inspectMode === 0) {
        const key = Math.max(0, nx * 0.22 + ny * 0.48 + nz * 0.85);
        const fill = Math.max(0, -nx * 0.18 + ny * 0.32 - nz * 0.92);
        const hemi = 0.50 + 0.16 * ny;
        lr = hemi + 0.55 * key + 0.22 * fill;
        lg = hemi + 0.55 * key + 0.22 * fill;
        lb = hemi + 0.55 * key + 0.22 * fill;
        if (lightMode === 0) {
          const rimL = Math.max(0, -nx * 0.94 + ny * 0.18 + nz * 0.28);
          const rimR = Math.max(0,  nx * 0.94 + ny * 0.18 + nz * 0.28);
          lr += rimL * 0.36 + rimR * 0.02;
          lg += rimL * 0.04 + rimR * 0.22;
          lb += rimL * 0.16 + rimR * 0.38;
        }
      }

      const u0 = uvs[i0 * 2], v0 = uvs[i0 * 2 + 1];
      const u1 = uvs[i1 * 2], v1 = uvs[i1 * 2 + 1];
      const u2 = uvs[i2 * 2], v2 = uvs[i2 * 2 + 1];

      for (let py = minY; py <= maxY; py++) {
        const pyf = py + 0.5;
        const rowOff = py * W;
        for (let px = minX; px <= maxX; px++) {
          const pxf = px + 0.5;
          const w0 = ((y1 - y2) * (pxf - x2) + (x2 - x1) * (pyf - y2)) * invDen;
          if (w0 < -0.002) continue;
          const w1 = ((y2 - y0) * (pxf - x2) + (x0 - x2) * (pyf - y2)) * invDen;
          if (w1 < -0.002) continue;
          const w2 = 1.0 - w0 - w1;
          if (w2 < -0.002) continue;

          const z = w0 * z0 + w1 * z1 + w2 * z2;
          const pidx = rowOff + px;
          if (z >= swZ[pidx]) continue;
          swZ[pidx] = z;

          if (inspectMode === 2) {
            const r = Math.max(0, Math.min(255, ((nx * 0.5 + 0.5) * 255) | 0));
            const g = Math.max(0, Math.min(255, ((ny * 0.5 + 0.5) * 255) | 0));
            const b = Math.max(0, Math.min(255, ((nz * 0.5 + 0.5) * 255) | 0));
            swBuf[pidx] = 0xff000000 | (b << 16) | (g << 8) | r;
            continue;
          }

          let u = w0 * u0 + w1 * u1 + w2 * u2;
          let v = w0 * v0 + w1 * v1 + w2 * v2;
          u = u - Math.floor(u);
          v = v - Math.floor(v);

          if (inspectMode === 3) {
            const ox = Math.min(ow - 1, (u * ow) | 0);
            const oy = Math.min(oh - 1, (v * oh) | 0);
            const oi = (oy * ow + ox) * 4;
            swBuf[pidx] = 0xff000000 | (orm[oi + 2] << 16) | (orm[oi + 1] << 8) | orm[oi];
            continue;
          }

          const tx = Math.min(tw - 1, (u * tw) | 0);
          const ty = Math.min(th - 1, (v * th) | 0);
          const ti = (ty * tw + tx) * 4;
          const r = Math.min(255, (tex[ti] * lr) | 0);
          const g = Math.min(255, (tex[ti + 1] * lg) | 0);
          const b = Math.min(255, (tex[ti + 2] * lb) | 0);
          swBuf[pidx] = 0xff000000 | (b << 16) | (g << 8) | r;
        }
      }
    }
  }

  if (showRoomProps && roomPropsModel) {
    rasterizeSoftwareMesh(roomPropsModel, roomPropsModel.positions, roomPropsModel.normals, vp, true);
  }
  rasterizeSoftwareMesh(activeModel, pos, nrm, mat4Mul(vp, modelMat), false);

  ctx2d.putImageData(swImgData, 0, 0);
}

// ------------------------------------------------------------
// Orbit Camera & UI Controls
// ------------------------------------------------------------
const cam = {
  yaw: 0.0,
  pitch: 0.06,
  dist: 2.95,
  target: [0, 0.85, 0.25]
};
let camGoal = null;
let turntable = false;
let lightMode = 0;
let inspectMode = 0;

const CAM_PRESETS = {
  front: { yaw: 0.0, pitch: 0.06, dist: 2.95, target: [0, 0.85, 0.25] },
  room:  { yaw: 0.0, pitch: 0.14, dist: 5.15, target: [0.0, 0.92, -0.35] },
  head:  { yaw: 0.0, pitch: 0.04, dist: 0.72, target: [0, 1.44, 0.25] },
  '34l': { yaw: -0.62, pitch: 0.06, dist: 2.95, target: [0, 0.85, 0.25] },
  '34r': { yaw: 0.62, pitch: 0.06, dist: 2.95, target: [0, 0.85, 0.25] },
  back:  { yaw: Math.PI, pitch: 0.04, dist: 2.95, target: [0, 0.85, 0.25] },
  sit_bed:  { yaw: -0.08, pitch: 0.16, dist: 2.25, target: [-1.84, 0.68, -0.08] },
  lean_bed: { yaw: 0.25, pitch: 0.20, dist: 2.40, target: [-1.92, 0.72, -0.50] },
  sleep_bed: { yaw: 0.25, pitch: 0.42, dist: 2.30, target: [-1.95, 0.60, -0.52] },
  work_pc:  { yaw: -0.68, pitch: 0.18, dist: 2.35, target: [1.94, 0.80, -0.24] },
  lounge_chair: { yaw: -0.72, pitch: 0.18, dist: 2.35, target: [1.90, 0.78, -0.22] }
};

function setCameraGoal(name) {
  const p = CAM_PRESETS[name];
  if (!p) return;
  camGoal = { yaw: p.yaw, pitch: p.pitch, dist: p.dist, target: [...p.target] };
  softwareDirty = true;
}

function applyPreset(name) {
  const p = CAM_PRESETS[name];
  if (!p) return;
  camGoal = null;
  cam.yaw = p.yaw;
  cam.pitch = p.pitch;
  cam.dist = p.dist;
  cam.target = [...p.target];
  softwareDirty = true;
}

let dragMode = null;
let lastX = 0, lastY = 0;
const activePointers = new Map();
let lastPinchDist = 0;
let lastPinchMidX = 0, lastPinchMidY = 0;

function pinchMetrics() {
  const pts = [...activePointers.values()];
  const dx = pts[1].x - pts[0].x;
  const dy = pts[1].y - pts[0].y;
  return {
    dist: Math.hypot(dx, dy) || 1,
    midX: (pts[0].x + pts[1].x) * 0.5,
    midY: (pts[0].y + pts[1].y) * 0.5,
  };
}

canvas.addEventListener('contextmenu', (e) => e.preventDefault());
canvas.addEventListener('pointerdown', (e) => {
  camGoal = null;
  canvas.setPointerCapture(e.pointerId);
  activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (activePointers.size === 2) {
    const m = pinchMetrics();
    lastPinchDist = m.dist;
    lastPinchMidX = m.midX;
    lastPinchMidY = m.midY;
    dragMode = 'pinch';
  } else if (activePointers.size === 1) {
    lastX = e.clientX;
    lastY = e.clientY;
    dragMode = (e.button === 2 || e.shiftKey) ? 'pan' : 'orbit';
  }
});
canvas.addEventListener('pointermove', (e) => {
  if (!activePointers.has(e.pointerId)) return;
  activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (activePointers.size === 2) {
    const m = pinchMetrics();
    const scaleFactor = lastPinchDist / (m.dist || 1);
    cam.dist = Math.max(0.35, Math.min(8.0, cam.dist * scaleFactor));
    const mdx = m.midX - lastPinchMidX;
    const mdy = m.midY - lastPinchMidY;
    const panScale = cam.dist * 0.0014;
    cam.target[0] -= Math.cos(cam.yaw) * mdx * panScale;
    cam.target[2] += Math.sin(cam.yaw) * mdx * panScale;
    cam.target[1] += mdy * panScale;
    lastPinchDist = m.dist;
    lastPinchMidX = m.midX;
    lastPinchMidY = m.midY;
    softwareDirty = true;
    return;
  }
  if (!dragMode || activePointers.size !== 1) return;
  const dx = e.clientX - lastX;
  const dy = e.clientY - lastY;
  lastX = e.clientX;
  lastY = e.clientY;
  if (dragMode === 'orbit') {
    cam.yaw -= dx * 0.0075;
    cam.pitch = Math.max(-1.25, Math.min(1.25, cam.pitch + dy * 0.0075));
  } else {
    const panScale = cam.dist * 0.0014;
    cam.target[0] -= Math.cos(cam.yaw) * dx * panScale;
    cam.target[2] += Math.sin(cam.yaw) * dx * panScale;
    cam.target[1] += dy * panScale;
  }
  softwareDirty = true;
});
function releasePointer(e) {
  activePointers.delete(e.pointerId);
  if (activePointers.size === 1) {
    const [rem] = activePointers.values();
    lastX = rem.x;
    lastY = rem.y;
    dragMode = 'orbit';
  } else if (activePointers.size === 0 && dragMode) {
    dragMode = null;
    softwareDirty = true;
  }
}
canvas.addEventListener('pointerup', releasePointer);
canvas.addEventListener('pointercancel', releasePointer);
canvas.addEventListener('dblclick', () => {
  setCameraGoal('front');
  softwareDirty = true;
});
canvas.addEventListener('wheel', (e) => {
  e.preventDefault();
  camGoal = null;
  cam.dist = Math.max(0.35, Math.min(8.0, cam.dist * (1 + e.deltaY * 0.001)));
  softwareDirty = true;
}, { passive: false });

async function switchModel(which) {
  activeModelKey = which;
  const isEnh = which !== 'original';
  const url = isEnh ? 'assets/mu_rigged.glb' : 'assets/mu_original.glb';
  loadingText.textContent = `Loading ${url.split('/').pop()}...`;
  loadingOverlay.classList.remove('hidden');
  try {
    const [m] = await Promise.all([
      loadGLB(url, isEnh),
      isEnh ? loadExpressionAssets() : Promise.resolve()
    ]);
    activeModel = m;
    statMesh.textContent = `${activeModel.vertCount.toLocaleString()} verts · ${(activeModel.indexCount / 3).toLocaleString()} tris`;
    if (isEnh) {
      applyExpression(currentExpr, currentIntensity, speakEnabled ? activeViseme : -1, activeMouthOpen);
    }
    softwareDirty = true;
  } catch (err) {
    loadingText.textContent = `Error: ${err.message}`;
    return;
  }
  loadingOverlay.classList.add('hidden');
}

document.querySelectorAll('[data-model]').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('[data-model]').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    switchModel(btn.dataset.model);
  });
});

document.querySelectorAll('[data-cam]').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('[data-cam]').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    applyPreset(btn.dataset.cam);
  });
});

const LIGHT_MAP = { neon: 0, studio: 1, flat: 2 };
document.querySelectorAll('[data-light]').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('[data-light]').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    lightMode = LIGHT_MAP[btn.dataset.light];
    softwareDirty = true;
  });
});

const MODE_MAP = { pbr: 0, albedo: 1, normal: 2, orm: 3 };
document.querySelectorAll('[data-mode]').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('[data-mode]').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    inspectMode = MODE_MAP[btn.dataset.mode];
    softwareDirty = true;
  });
});

const exprBadge = document.getElementById('expr-active-label');
const exprSlider = document.getElementById('expr-intensity');
const exprValLabel = document.getElementById('expr-intensity-val');
const btnSpeakTop = document.getElementById('btn-speak');
const btnSpeakDock = document.getElementById('btn-speak-dock');
const visemeStatus = document.getElementById('viseme-status');

const SPEECH_SEQ = [
  [1, 0.95], [2, 0.55], [3, 0.78], [0, 0.05],
  [4, 0.35], [1, 1.00], [3, 0.72], [2, 0.52],
  [1, 0.88], [0, 0.00], [0, 0.00],
  [2, 0.62], [3, 0.85], [4, 0.40], [1, 0.92],
  [2, 0.48], [0, 0.00]
];

function setSpeakEnabled(on) {
  speakEnabled = on;
  btnSpeakTop.classList.toggle('active', on);
  btnSpeakTop.textContent = on ? 'Speak: On' : 'Speak: Off';
  btnSpeakDock.classList.toggle('active', on);
  btnSpeakDock.textContent = on ? 'Speak Animation: On' : 'Speak Animation: Off';
  if (on && activeModelKey !== 'enhanced') {
    document.getElementById('btn-enhanced').click();
    return;
  }
  if (!on) {
    activeViseme = 0;
    activeMouthOpen = 0.0;
    visemeStatus.textContent = 'Mouth: Rest';
    applyExpression(currentExpr, currentIntensity, -1, 0.0);
  } else {
    speakPhase = 0.0;
    lastSpeakSwTime = 0;
  }
}

btnSpeakTop.addEventListener('click', () => setSpeakEnabled(!speakEnabled));
btnSpeakDock.addEventListener('click', () => setSpeakEnabled(!speakEnabled));

document.querySelectorAll('.expr-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.expr-btn').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    currentExpr = parseInt(btn.dataset.expr, 10);
    exprBadge.textContent = EXPR_NAMES[currentExpr];
    if (activeModelKey !== 'enhanced') {
      document.getElementById('btn-enhanced').click();
      return;
    }
    applyExpression(currentExpr, currentIntensity, speakEnabled ? activeViseme : -1, activeMouthOpen);
  });
});

exprSlider.addEventListener('input', () => {
  const pct = parseInt(exprSlider.value, 10);
  currentIntensity = pct / 100.0;
  exprValLabel.textContent = `${pct}%`;
  if (activeModelKey === 'enhanced') {
    applyExpression(currentExpr, currentIntensity, speakEnabled ? activeViseme : -1, activeMouthOpen);
  }
});

// Animation & Physics UI
const animBadge = document.getElementById('anim-active-label');
const animTimeLabel = document.getElementById('anim-time-label');
const btnAnimPlay = document.getElementById('btn-anim-play');
const physStatus = document.getElementById('physics-status');

document.querySelectorAll('.anim-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.anim-btn').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    const reqPose = btn.dataset.pose || 'rest';
    if (reqPose === 'roam') {
      autoRoam = true;
      roamHoldTimer = 0.0;
      roamStep = 0;
      activeAnimIdx = ROAM_TOUR[0].anim;
      activePose = ROAM_TOUR[0].pose;
      animTime = 0.0;
      poseTime = 0.0;
      animBadge.textContent = `🚶 ${ROAM_TOUR[0].label}`;
      showRoomProps = true;
      const bp = document.getElementById('btn-props-toggle');
      if (bp) { bp.classList.add('active'); bp.textContent = '3D Props: On'; }
      beginNavigateToTarget(activePose, activeAnimIdx);
      setCameraGoal('room');
      animPlaying = true;
      btnAnimPlay.classList.add('active');
      btnAnimPlay.textContent = 'Pause';
      softwareDirty = true;
      return;
    }

    autoRoam = false;
    activeAnimIdx = parseInt(btn.dataset.anim, 10);
    activePose = reqPose;
    animTime = 0.0;
    poseTime = 0.0;
    prevBoneSampleValid = false;
    animBadge.textContent = btn.textContent;
    if (activeModelKey !== 'enhanced') {
      document.getElementById('btn-enhanced').click();
      return;
    }
    const isRoomPose = PROP_POSES.has(activePose);
    if (isRoomPose) {
      showRoomProps = true;
      const bp = document.getElementById('btn-props-toggle');
      if (bp) { bp.classList.add('active'); bp.textContent = '3D Props: On'; }
    }
    beginNavigateToTarget(activePose, activeAnimIdx);
    if (navState === 'walking' || navState === 'rising') {
      // Frame the room while she walks over; render() zooms into activePose on arrival
      setCameraGoal('room');
    } else if (isRoomPose) {
      setCameraGoal(activePose);
    } else {
      setCameraGoal('front');
    }
    if (activeAnimIdx >= 0 || activePose !== 'rest') {
      animPlaying = true;
      btnAnimPlay.classList.add('active');
      btnAnimPlay.textContent = 'Pause';
    }
    softwareDirty = true;
  });
});

btnAnimPlay.addEventListener('click', () => {
  animPlaying = !animPlaying;
  btnAnimPlay.classList.toggle('active', animPlaying);
  btnAnimPlay.textContent = animPlaying ? 'Pause' : 'Play';
  softwareDirty = true;
});

document.getElementById('btn-physics-bounce').addEventListener('click', triggerBounceImpulse);

const bindPhysSlider = (id, valId, setter) => {
  const el = document.getElementById(id);
  const lbl = document.getElementById(valId);
  el.addEventListener('input', () => {
    const pct = parseInt(el.value, 10);
    lbl.textContent = `${pct}%`;
    setter(pct / 100.0);
    softwareDirty = true;
  });
};
bindPhysSlider('phys-hair', 'phys-hair-val', (v) => { hairPhysMult = v; });
bindPhysSlider('phys-boobs', 'phys-boobs-val', (v) => { boobsPhysMult = v; });
bindPhysSlider('phys-bums', 'phys-bums-val', (v) => { bumsPhysMult = v; });

const btnProps = document.getElementById('btn-props-toggle');
btnProps?.addEventListener('click', () => {
  showRoomProps = !showRoomProps;
  btnProps.classList.toggle('active', showRoomProps);
  btnProps.textContent = showRoomProps ? '3D Props: On' : '3D Props: Off';
  softwareDirty = true;
});

const btnBg = document.getElementById('btn-bg-toggle');
const viewportPane = document.getElementById('viewport-pane');
btnBg.addEventListener('click', () => {
  const dark = viewportPane.classList.toggle('dark-bg');
  btnBg.classList.toggle('active', !dark);
  btnBg.textContent = dark ? 'BG: Dark' : 'BG: Room';
});

const btnRef = document.getElementById('btn-ref-toggle');
const refPane = document.getElementById('ref-pane') || document.getElementById('studio-sidebar');
btnRef?.addEventListener('click', () => {
  if (!refPane) return;
  const hidden = refPane.classList.toggle('hidden');
  btnRef.classList.toggle('active', !hidden);
  btnRef.textContent = hidden ? 'Reference: Off' : 'Reference: On';
  resize();
  softwareDirty = true;
});

const btnTurn = document.getElementById('btn-turntable');
btnTurn.addEventListener('click', () => {
  turntable = !turntable;
  btnTurn.classList.toggle('active', turntable);
  btnTurn.textContent = turntable ? 'Turntable: On' : 'Turntable: Off';
  softwareDirty = true;
});

const burgerBtn = document.getElementById('burgerBtn');
const burgerDrawer = document.getElementById('burgerDrawer');
const burgerBackdrop = document.getElementById('burgerBackdrop');
const burgerCloseBtn = document.getElementById('burgerCloseBtn');
const mobileViewBadge = document.getElementById('mobileViewBadge');
const drawerModelToggle = document.getElementById('drawerModelToggle');
const drawerBgToggle = document.getElementById('drawerBgToggle');
const drawerPropsToggle = document.getElementById('drawerPropsToggle');
const drawerTurntableToggle = document.getElementById('drawerTurntableToggle');

const VIEW_LABELS = {
  studio: '3D Studio',
  chat: 'Ammu Chat',
  expressions: 'Expressions',
  animations: 'Animations',
  ops: 'Status & Ops',
  ref: 'Reference',
};

function setBurgerOpen(open) {
  burgerDrawer?.classList.toggle('open', open);
  burgerBackdrop?.classList.toggle('hidden', !open);
  burgerBtn?.setAttribute('aria-expanded', open ? 'true' : 'false');
}

function syncDrawerToggles() {
  if (drawerModelToggle) drawerModelToggle.textContent = `🧬 Model: ${activeModelKey === 'enhanced' ? 'Enhanced' : 'Original'}`;
  if (drawerBgToggle) drawerBgToggle.textContent = `🏠 BG: ${viewportPane?.classList.contains('dark-bg') ? 'Dark' : 'Room'}`;
  if (drawerPropsToggle) drawerPropsToggle.textContent = `🪑 3D Props: ${showRoomProps ? 'On' : 'Off'}`;
  if (drawerTurntableToggle) drawerTurntableToggle.textContent = `🔄 Turntable: ${turntable ? 'On' : 'Off'}`;
}

function setMobileView(view) {
  const next = VIEW_LABELS[view] ? view : 'studio';
  document.body.dataset.mobileView = next;
  if (mobileViewBadge) mobileViewBadge.textContent = VIEW_LABELS[next];
  document.querySelectorAll('.drawer-item[data-nav]').forEach((item) => {
    item.classList.toggle('active', item.dataset.nav === next);
  });
  setBurgerOpen(false);

  if (next === 'chat' || next === 'ops' || next === 'ref') {
    window.AmmuApp?.activateTab?.(next);
  } else if (next === 'expressions') {
    applyPreset('head');
  } else if (next === 'studio') {
    if (cam.dist < 1.2) applyPreset('front');
  }
  syncDrawerToggles();
  requestAnimationFrame(() => {
    resize();
    softwareDirty = true;
  });
}

window.setMobileView = setMobileView;
window.__handleAndroidBack = () => {
  if (burgerDrawer?.classList.contains('open')) {
    setBurgerOpen(false);
    return true;
  }
  if (document.body.dataset.mobileView && document.body.dataset.mobileView !== 'studio') {
    setMobileView('studio');
    return true;
  }
  return false;
};

burgerBtn?.addEventListener('click', () => {
  syncDrawerToggles();
  setBurgerOpen(!burgerDrawer?.classList.contains('open'));
});
burgerCloseBtn?.addEventListener('click', () => setBurgerOpen(false));
burgerBackdrop?.addEventListener('click', () => setBurgerOpen(false));
document.querySelectorAll('.drawer-item[data-nav]').forEach((btn) => {
  btn.addEventListener('click', () => setMobileView(btn.dataset.nav));
});

document.getElementById('mobQuickChatBtn')?.addEventListener('click', () => {
  const cur = document.body.dataset.mobileView || 'studio';
  setMobileView(cur === 'chat' ? 'studio' : 'chat');
});
document.getElementById('mobQuickHookBtn')?.addEventListener('click', () => {
  setMobileView('chat');
  window.AmmuApp?.openHookBar?.();
});
document.getElementById('drawerHookIpBtn')?.addEventListener('click', () => {
  setMobileView('chat');
  window.AmmuApp?.openHookBar?.();
});
drawerModelToggle?.addEventListener('click', () => {
  const target = activeModelKey === 'enhanced' ? 'original' : 'enhanced';
  document.querySelector(`[data-model="${target}"]`)?.click();
  setTimeout(syncDrawerToggles, 50);
});
drawerBgToggle?.addEventListener('click', () => {
  btnBg?.click();
  syncDrawerToggles();
});
drawerPropsToggle?.addEventListener('click', () => {
  btnProps?.click();
  syncDrawerToggles();
});
drawerTurntableToggle?.addEventListener('click', () => {
  btnTurn?.click();
  syncDrawerToggles();
});
document.getElementById('drawerResetCam')?.addEventListener('click', () => {
  setCameraGoal('front');
  setMobileView('studio');
});

function resize() {
  const dpr = gl ? Math.min(window.devicePixelRatio || 1, 2) : 1.0;
  const w = Math.max(1, Math.floor(canvas.clientWidth * dpr));
  const h = Math.max(1, Math.floor(canvas.clientHeight * dpr));
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w;
    canvas.height = h;
    softwareDirty = true;
  }
}
window.addEventListener('resize', resize);

// ------------------------------------------------------------
// Render Loop
// ------------------------------------------------------------
let frames = 0;
let lastFpsTime = performance.now();
let lastTime = lastFpsTime;

function render(now) {
  const dt = Math.min((now - lastTime) * 0.001, 0.05);
  lastTime = now;
  const nowSec = now * 0.001;

  if (turntable && !dragMode) {
    cam.yaw += dt * 0.55;
    softwareDirty = true;
  }

  // Smooth camera glide toward camGoal
  if (camGoal && !dragMode) {
    const k = 1.0 - Math.exp(-5.0 * dt);
    cam.yaw += (camGoal.yaw - cam.yaw) * k;
    cam.pitch += (camGoal.pitch - cam.pitch) * k;
    cam.dist += (camGoal.dist - cam.dist) * k;
    cam.target[0] += (camGoal.target[0] - cam.target[0]) * k;
    cam.target[1] += (camGoal.target[1] - cam.target[1]) * k;
    cam.target[2] += (camGoal.target[2] - cam.target[2]) * k;
    const rem = Math.abs(camGoal.yaw - cam.yaw) + Math.abs(camGoal.pitch - cam.pitch) + Math.abs(camGoal.dist - cam.dist)
      + Math.hypot(camGoal.target[0] - cam.target[0], camGoal.target[1] - cam.target[1], camGoal.target[2] - cam.target[2]);
    if (rem < 0.004) {
      cam.yaw = camGoal.yaw; cam.pitch = camGoal.pitch; cam.dist = camGoal.dist;
      cam.target = [...camGoal.target];
      camGoal = null;
    }
    softwareDirty = true;
  }

  // Update Skeletal Animations & Secondary Physics
  if (activeModel && activeModel.hasRig) {
    updateRigAndPhysics(dt, nowSec);
    const shownTime = navState === 'walking' ? walkAnimTime : (activeAnimIdx >= 0 ? animTime : poseTime);
    animTimeLabel.textContent = `${shownTime.toFixed(2)}s`;

    const hE = Math.hypot(hairSpring.px, hairSpring.pz) * hairPhysMult;
    const bE = Math.hypot(bustSpringL.py, bustSpringL.pz) * boobsPhysMult;
    const gE = Math.hypot(gluteSpringL.py, gluteSpringL.pz) * bumsPhysMult;
    const activeE = hE + bE + gE;
    physStatus.textContent = navState === 'walking'
      ? 'Walking...'
      : activeE > 0.004
        ? `H:${(hE*100).toFixed(0)} B:${(bE*1000).toFixed(0)} G:${(gE*1000).toFixed(0)}`
        : 'Spring: Ready';

    const animating = (activeAnimIdx >= 0 || activePose !== 'rest' || navState !== 'idle' || autoRoam) && animPlaying;
    const swInterval = navState !== 'idle' ? 85 : 120;
    if (!gl && (animating || activeE > 0.002) && (now - lastSwAnimTime > swInterval)) {
      softwareDirty = true;
      lastSwAnimTime = now;
    }
  }

  let speakPitch = 0.0, speakYaw = 0.0, speakBob = 0.0;
  if (speakEnabled && activeModel && activeModel.isEnhanced) {
    speakPhase += dt * 6.8;
    const seqIdx = Math.floor(speakPhase) % SPEECH_SEQ.length;
    const [vis, targetOpen] = SPEECH_SEQ[seqIdx];
    activeMouthOpen += (targetOpen - activeMouthOpen) * Math.min(1.0, dt * 18.0);
    if (activeAnimIdx < 0) {
      speakPitch = Math.sin(speakPhase * 0.85) * 0.018;
      speakYaw = Math.sin(speakPhase * 0.42) * 0.022;
      speakBob = Math.abs(Math.sin(speakPhase * 0.85)) * 0.004;
    }

    const shouldUpdateSw = gl || (now - lastSpeakSwTime > 170);
    if (vis !== activeViseme || (gl && activeMouthOpen > 0.01) || (!gl && shouldUpdateSw)) {
      activeViseme = vis;
      visemeStatus.textContent = `Mouth: ${VISEME_NAMES[vis]}`;
      applyExpression(currentExpr, currentIntensity, activeViseme, activeMouthOpen);
      lastSpeakSwTime = now;
    }
  }

  resize();
  const aspect = canvas.width / Math.max(canvas.height, 1);
  const proj = mat4Perspective(Math.PI / 4.3, aspect, 0.05, 30.0);
  const cp = Math.cos(cam.pitch);
  const eye = [
    cam.target[0] + cam.dist * cp * Math.sin(cam.yaw),
    cam.target[1] + cam.dist * Math.sin(cam.pitch),
    cam.target[2] + cam.dist * cp * Math.cos(cam.yaw)
  ];
  const view = mat4LookAt(eye, cam.target, [0, 1, 0]);
  const vp = mat4Mul(proj, view);

  const modelMat = activeModel
    ? (speakEnabled && activeAnimIdx < 0 && activePose === 'rest'
        ? mat4SpeakTransform(activeModel.offset[0], activeModel.offset[1] + speakBob, activeModel.offset[2], speakPitch, speakYaw)
        : new Float32Array([1,0,0,0, 0,1,0,0, 0,0,1,0, activeModel.offset[0], activeModel.offset[1], activeModel.offset[2], 1]))
    : mat4Identity();

  if (gl) {
    frames++;
    if (now - lastFpsTime >= 500) {
      statFps.textContent = `FPS: ${Math.round((frames * 1000) / (now - lastFpsTime))}`;
      frames = 0;
      lastFpsTime = now;
    }

    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clearColor(0.0, 0.0, 0.0, 0.0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST);

    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.depthMask(false);
    gl.useProgram(gridProg);
    gl.uniformMatrix4fv(gl.getUniformLocation(gridProg, 'uMVP'), false, vp);
    gl.bindVertexArray(gridVAO);
    gl.drawArrays(gl.TRIANGLES, 0, 6);
    gl.depthMask(true);
    gl.disable(gl.BLEND);

    const drawGlMesh = (meshObj, mMat, skinned, cullBack = false) => {
      if (cullBack) { gl.enable(gl.CULL_FACE); gl.cullFace(gl.BACK); }
      else { gl.disable(gl.CULL_FACE); }
      const mvp = mat4Mul(vp, mMat);
      gl.useProgram(pbrProg);
      gl.uniformMatrix4fv(gl.getUniformLocation(pbrProg, 'uMVP'), false, mvp);
      gl.uniformMatrix4fv(gl.getUniformLocation(pbrProg, 'uModel'), false, mMat);
      gl.uniform3fv(gl.getUniformLocation(pbrProg, 'uCamPos'), new Float32Array(eye));
      gl.uniform1i(gl.getUniformLocation(pbrProg, 'uLightMode'), lightMode);
      gl.uniform1i(gl.getUniformLocation(pbrProg, 'uInspectMode'), inspectMode);
      gl.uniform1i(gl.getUniformLocation(pbrProg, 'uSkinned'), skinned ? 1 : 0);

      if (skinned) {
        gl.uniformMatrix4fv(gl.getUniformLocation(pbrProg, 'uJoints'), false, meshObj.rig.jointMatsFlat);
        gl.uniform3fv(gl.getUniformLocation(pbrProg, 'uHairDisp'), hairDisp);
        gl.uniform3fv(gl.getUniformLocation(pbrProg, 'uBustLDisp'), bustLDisp);
        gl.uniform3fv(gl.getUniformLocation(pbrProg, 'uBustRDisp'), bustRDisp);
        gl.uniform3fv(gl.getUniformLocation(pbrProg, 'uGluteLDisp'), gluteLDisp);
        gl.uniform3fv(gl.getUniformLocation(pbrProg, 'uGluteRDisp'), gluteRDisp);
      } else {
        gl.uniform3f(gl.getUniformLocation(pbrProg, 'uHairDisp'), 0, 0, 0);
        gl.uniform3f(gl.getUniformLocation(pbrProg, 'uBustLDisp'), 0, 0, 0);
        gl.uniform3f(gl.getUniformLocation(pbrProg, 'uBustRDisp'), 0, 0, 0);
        gl.uniform3f(gl.getUniformLocation(pbrProg, 'uGluteLDisp'), 0, 0, 0);
        gl.uniform3f(gl.getUniformLocation(pbrProg, 'uGluteRDisp'), 0, 0, 0);
      }

      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, meshObj.texBase);
      gl.uniform1i(gl.getUniformLocation(pbrProg, 'uBaseColor'), 0);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, meshObj.texORM);
      gl.uniform1i(gl.getUniformLocation(pbrProg, 'uORM'), 1);
      gl.activeTexture(gl.TEXTURE2);
      gl.bindTexture(gl.TEXTURE_2D, meshObj.texNorm);
      gl.uniform1i(gl.getUniformLocation(pbrProg, 'uNormalMap'), 2);

      gl.bindVertexArray(meshObj.vao);
      gl.drawElements(gl.TRIANGLES, meshObj.indexCount, gl.UNSIGNED_INT, 0);
    };

    if (showRoomProps && roomPropsModel) {
      drawGlMesh(roomPropsModel, mat4Identity(), false, true);
    }
    if (activeModel) {
      drawGlMesh(activeModel, modelMat, activeModel.hasRig, false);
    }
  } else if (softwareDirty && activeModel) {
    const tStart = performance.now();
    renderSoftware3D(eye, vp, modelMat);
    const ms = Math.round(performance.now() - tStart);
    statFps.textContent = `SW Frame: ${ms}ms`;
    softwareDirty = false;
  }

  requestAnimationFrame(render);
}

window.modelsAvatar = {
  setExpression(nameOrIdx, intensity = 1.0) {
    if (activeModelKey !== 'enhanced') return;
    let idx = typeof nameOrIdx === 'number'
      ? nameOrIdx
      : EXPR_NAMES.findIndex((n) => n.toLowerCase() === String(nameOrIdx).toLowerCase());
    if (idx < 0) idx = 0;
    currentExpr = idx;
    currentIntensity = Math.max(0, Math.min(1, Number(intensity)));
    exprBadge.textContent = EXPR_NAMES[idx];
    const pct = Math.round(currentIntensity * 100);
    exprSlider.value = String(pct);
    exprValLabel.textContent = `${pct}%`;
    document.querySelectorAll('.expr-btn').forEach((b) => {
      b.classList.toggle('active', parseInt(b.dataset.expr, 10) === idx);
    });
    applyExpression(currentExpr, currentIntensity, speakEnabled ? activeViseme : -1, activeMouthOpen);
  },
  setSpeak(on) {
    setSpeakEnabled(Boolean(on));
  },
  setPose(poseName) {
    const btn = document.querySelector(`.anim-btn[data-pose="${poseName}"]`);
    if (btn) btn.click();
  },
  bounce() {
    triggerBounceImpulse();
  }
};

const [, loadedProps] = await Promise.all([
  switchModel('enhanced'),
  loadGLB('assets/room_props.glb?v=6', false).catch((err) => {
    console.warn('room_props.glb load skipped:', err);
    return null;
  })
]);
roomPropsModel = loadedProps;
softwareDirty = true;
requestAnimationFrame(render);
