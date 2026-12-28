/* Camera feed post-processing: analog static, digital breakup, thermal (heat) vision, underwater tint. */
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

const FeedShader = {
  uniforms: {
    tDiffuse: { value: null },
    time: { value: 0 },
    res: { value: new THREE.Vector2(1, 1) },
    analog: { value: 0 },
    staticAmt: { value: 0 },
    pixelate: { value: 0 },
    thermal: { value: 0 },
    blackHot: { value: 0 },
    underwater: { value: 0 },
    damage: { value: 0 },
    bodycam: { value: 0 },
    tDepth: { value: null },
    dof: { value: 0 },
    camNear: { value: 0.05 },
    camFar: { value: 4000 },
    camDamage: { value: 0 },
    redVision: { value: 0 },
    hurt: { value: 0 },
    mvDither: { value: 0 },
    pxSize: { value: 3 },
    grade: { value: 0 },
    exposure: { value: 1 },
    night: { value: 0 },
    bcQuality: { value: 1 },
    // Sunbaked grade (grade 4): camera frame for rebuilding world rays from depth, the sun, the haze.
    camRot: { value: new THREE.Matrix3() },
    camPos: { value: new THREE.Vector3() },
    tanHalf: { value: new THREE.Vector2(1, 1) },
    sunDir: { value: new THREE.Vector3(0.9, 0.27, 0.34).normalize() },
    hazeCol: { value: new THREE.Color('#c9d6df') },
    sunCol: { value: new THREE.Color('#ffd49a') },
    hazeDen: { value: 0.0016 },
  },
  vertexShader: /* glsl */`
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */`
    uniform sampler2D tDiffuse;
    #include <packing>
    uniform float time, analog, staticAmt, pixelate, thermal, blackHot, underwater, damage, bodycam, dof, camNear, camFar, camDamage, redVision, hurt, mvDither, pxSize, grade, exposure, night, bcQuality;
    uniform sampler2D tDepth;
    uniform mat3 camRot; uniform vec3 camPos, sunDir, hazeCol, sunCol; uniform vec2 tanHalf; uniform float hazeDen;
    uniform vec2 res;
    varying vec2 vUv;
    float viewDepth(vec2 uv) {
      float z = texture2D(tDepth, uv).x;
      return -perspectiveDepthToViewZ(z, camNear, camFar);
    }
    float bayer2(vec2 a) { a = floor(a); return fract(dot(a, vec2(0.5, a.y * 0.75))); }
    float bayer4(vec2 a) { return bayer2(0.5 * a) * 0.25 + bayer2(a); }
    float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
    void main() {
      vec2 uv = vUv;
      float bcR = 0.0;
      if (bodycam > 0.5) {
        // Equidistant fisheye: angle off-axis grows evenly with distance from centre, so straight
        // door frames bow at the rim and the middle reads closer than a rectilinear camera.
        // Displayed half-angle at the side edge is 62 deg; the source camera is widened to match
        // (see updateCamera: bodycam fov 108, i.e. ~69 deg half-angle horizontally at 16:9).
        float aspect = res.x / res.y;
        vec2 p = vec2((uv.x - 0.5) * 2.0 * aspect, (uv.y - 0.5) * 2.0);
        bcR = length(p) / aspect; // 1.0 at the side edge, ~1.15 in the corners (16:9)
        float theta = bcR * 1.082; // 62 deg in radians
        float scale = bcR > 0.001 ? tan(theta) / (2.605 * bcR) : 0.416; // tan(69 deg) = 2.605
        vec2 sp = p * scale;
        uv = 0.5 + vec2(sp.x / aspect, sp.y) * 0.5;
      }
      if (pixelate > 0.001) {
        vec2 cells = res / mix(1.0, 48.0, pixelate);
        uv = (floor(uv * cells) + 0.5) / cells;
      }
      if (mvDither > 0.5) {
        // Machine vision samples a coarse grid: chunky pixels.
        vec2 cells = res / pxSize;
        uv = (floor(uv * cells) + 0.5) / cells;
      }
      if (analog > 0.5) {
        float line = floor(uv.y * 240.0);
        uv.x += (hash(vec2(line, floor(time * 30.0))) - 0.5) * 0.008 * staticAmt;
        float band = step(0.97 - staticAmt * 0.15, hash(vec2(floor(time * 9.0), floor(uv.y * 14.0))));
        uv.x += band * 0.04 * staticAmt;
      }
      vec4 c = texture2D(tDiffuse, uv);
      vec3 col = c.rgb;
      if (dof > 0.5) {
        // Distance blur: past ~35 m things soften, and by ~180 m a machine is a smear. Two rings of
        // taps whose radius grows with distance; the sky (far plane) gets the full blur.
        float d = viewDepth(uv);
        float k = smoothstep(35.0, 180.0, d);
        if (k > 0.01) {
          vec2 o = (1.0 + 2.5 * k) / res;
          vec3 b = vec3(0.0);
          for (int i = 0; i < 8; i++) {
            float a = float(i) * 0.785398;
            vec2 dv = vec2(cos(a), sin(a));
            b += texture2D(tDiffuse, uv + dv * o).rgb + texture2D(tDiffuse, uv + dv * o * 2.2).rgb;
          }
          col = mix(col, b / 16.0, min(1.0, k * 1.1));
        }
      }
      if (bodycam > 0.5) {
        // --- bodycam sensor chain (adapted from the Quarantine teardown) ---
        // Radial edge smear + chromatic fringing, both growing toward the rim. The centre keeps
        // the (possibly depth-blurred) sample above; the rim blends to the tapped average.
        if (bcQuality > 0.5 && bcR > 0.25) {
          vec2 radial = normalize(uv - 0.5 + vec2(1e-5));
          float spread = 0.016 * pow(bcR, 4.0);
          vec3 acc = vec3(0.0);
          for (int i = 0; i < 7; i++) {
            float k = (float(i) / 6.0 - 0.5) * 2.0;
            acc += texture2D(tDiffuse, uv + radial * spread * k).rgb;
          }
          col = mix(col, acc / 7.0, smoothstep(0.25, 1.0, bcR));
        }
        // Red is thrown wider than blue.
        float ca = 0.02 * bcR * bcR;
        col.r = texture2D(tDiffuse, 0.5 + (uv - 0.5) * (1.0 + ca)).r;
        col.b = texture2D(tDiffuse, 0.5 + (uv - 0.5) * (1.0 - ca)).b;
        // Crude in-camera sharpening: scale by brightness over the mean of 4 neighbours.
        if (bcQuality > 0.5) {
          vec2 e = 1.5 / res;
          float nb = 0.25 * (dot(texture2D(tDiffuse, uv + vec2(e.x, 0.0)).rgb, vec3(0.333))
                           + dot(texture2D(tDiffuse, uv - vec2(e.x, 0.0)).rgb, vec3(0.333))
                           + dot(texture2D(tDiffuse, uv + vec2(0.0, e.y)).rgb, vec3(0.333))
                           + dot(texture2D(tDiffuse, uv - vec2(0.0, e.y)).rgb, vec3(0.333)));
          float lum0 = dot(col, vec3(0.333));
          col *= clamp(pow(lum0 / max(nb, 1e-4), 0.9), 0.55, 1.8);
        }
        // Glow from clipped light only: bright taps spill a halo, pale walls do not.
        if (bcQuality > 0.5) {
          vec3 glow = vec3(0.0);
          for (int i = 0; i < 8; i++) {
            float a = float(i) * 0.785398;
            vec2 o = vec2(cos(a), sin(a)) * 14.0 / res;
            vec3 s = texture2D(tDiffuse, uv + o).rgb;
            glow += max(s - vec3(0.75), vec3(0.0));
          }
          col += glow / 8.0 * 0.9;
        }
        // Auto-exposure (metered on the CPU, see Feed.meter) then a small sensor's soft clip:
        // straight for most of the range, short knee, highlights roll off instead of blowing flat.
        col *= exposure;
        col = col / (1.0 + max(col - 0.55, vec3(0.0)) * 0.55);
        // Thin colour, cool cast, mild S-curve, crushed blacks.
        col = mix(col, vec3(dot(col, vec3(0.299, 0.587, 0.114))), 0.28);
        col *= vec3(0.965, 1.0, 1.04);
        col = mix(col, col * col * (3.0 - 2.0 * clamp(col, 0.0, 1.0)), 0.35);
        col = max(col - mix(0.025, 0.045, night), vec3(0.0));
        float lum = dot(col, vec3(0.299, 0.587, 0.114));
        // Coarse sensor grain: 1.6 px cells, re-rolled 30x/sec, strongest in the dark.
        float frame30 = floor(time * 30.0);
        vec2 cell = floor(gl_FragCoord.xy / 1.6);
        float grain = (hash(cell + frame30 * 17.0) - 0.5) * mix(0.09, 0.08, night) * mix(1.0, 0.35, clamp(lum, 0.0, 1.0));
        col += vec3(grain, grain * 0.9, grain * 1.1);
        // Rolling read-out rows, and 8 px recorder blocks that only show in the darks.
        col += (hash(vec2(floor(gl_FragCoord.y / 2.0), frame30)) - 0.5) * 0.018;
        col += (hash(floor(gl_FragCoord.xy / 8.0) + frame30 * 0.13) - 0.5) * 0.03 * (1.0 - clamp(lum, 0.0, 1.0));
        // The image circle: the lens does not cover the corners.
        col *= 1.0 - smoothstep(1.02, 1.17, bcR);
      }
      if (analog > 0.5) {
        col.r = texture2D(tDiffuse, uv + vec2(0.0018, 0.0)).r;
        col.b = texture2D(tDiffuse, uv - vec2(0.0018, 0.0)).b;
      }
      if (thermal > 0.5) {
        vec2 o = 1.5 / res;
        vec4 s = c * 0.4 + (texture2D(tDiffuse, uv + vec2(o.x, 0.0)) + texture2D(tDiffuse, uv - vec2(o.x, 0.0)) +
                            texture2D(tDiffuse, uv + vec2(0.0, o.y)) + texture2D(tDiffuse, uv - vec2(0.0, o.y))) * 0.15;
        float l = dot(s.rgb, vec3(0.299, 0.587, 0.114));
        float hot = 1.0 - smoothstep(0.25, 0.75, s.a);           // heat materials write alpha 0
        float v = mix(pow(l, 0.75) * 0.4 + 0.04, 0.6 + 0.4 * l, hot);
        v += (hash(uv * res + time) - 0.5) * 0.05;
        if (blackHot > 0.5) v = 1.0 - v;
        col = vec3(v);
      }
      if (underwater > 0.5) col = mix(col, vec3(0.03, 0.22, 0.26) * (0.5 + col), 0.6);
      if (analog > 0.5) {
        col *= 0.93 + 0.07 * sin(uv.y * res.y * 1.4);
        float snow = hash(uv * res + fract(time) * 91.7);
        col = mix(col, vec3(snow), clamp(staticAmt * 0.9, 0.0, 0.95));
        float roll = smoothstep(0.0, 0.08, fract(uv.y * 0.6 - time * 0.25)) * smoothstep(0.2, 0.08, fract(uv.y * 0.6 - time * 0.25));
        col *= 1.0 - roll * 0.25 * staticAmt;
        col = mix(col, vec3(dot(col, vec3(0.333))), 0.15);
      }
      if (redVision > 0.5) {
        // Machine vision: luminance pushed into reds, hard contrast, faint raster lines.
        float l = dot(col, vec3(0.299, 0.587, 0.114));
        l = pow(clamp(l * 1.35, 0.0, 1.0), 0.85);
        col = vec3(0.10 + l * 1.05, l * l * 0.35, l * l * 0.25);
        col *= 0.92 + 0.08 * sin(uv.y * res.y * 1.3 + time * 4.0);
      }
      if (mvDither > 0.5) {
        {
          float l = dot(col, vec3(0.299, 0.587, 0.114));
          l = pow(clamp(l * 1.35, 0.0, 1.0), 0.85);
          // 4-colour terminal palette (black, oxblood, crimson, bone) with ordered Bayer dither.
          float d = bayer4(gl_FragCoord.xy / pxSize) - 0.5;
          float v = clamp(l * 3.0 + d * 0.95, 0.0, 3.0);
          float k = floor(v + 0.5);
          vec3 c0 = vec3(0.02, 0.004, 0.008), c1 = vec3(0.29, 0.04, 0.055), c2 = vec3(0.89, 0.15, 0.18), c3 = vec3(0.92, 0.87, 0.78);
          col = k < 0.5 ? c0 : k < 1.5 ? c1 : k < 2.5 ? c2 : c3;
        }
      } else if (redVision < 0.5 && grade > 0.5 && thermal < 0.5) {
        // World poster grade. 1 = lite (tone curve + split tone + grain), 2 = riso poster (3 inks + halftone).
        float l = dot(col, vec3(0.299, 0.587, 0.114));
        if (grade > 3.5) {
          // Sunbaked: aerial perspective, a dry palette, warm lights over cool shadows, a soft glow.
          float d0 = viewDepth(uv);
          bool skyPx = texture2D(tDepth, uv).x > 0.99999;
          vec3 rv = normalize(vec3((uv * 2.0 - 1.0) * tanHalf, -1.0));
          vec3 rw = normalize(camRot * rv);
          float sunAmt = pow(max(dot(rw, sunDir), 0.0), 5.0);
          // Palette: greens dry toward straw and olive, cold greys warm toward sun-bleached concrete.
          float green = clamp((col.g - max(col.r, col.b)) / max(col.g, 0.02) * 2.2, 0.0, 1.0);
          col = mix(col, vec3(dot(col, vec3(0.62, 0.95, 0.2)), dot(col, vec3(0.5, 0.78, 0.18)), dot(col, vec3(0.25, 0.42, 0.12))), green * 0.7);
          // Split tone: shadows lean blue, lights lean warm; a gentle S-curve for contrast.
          // The contrast curve only bites in the mid-tones: on the darks it would crush shade to black.
          vec3 sc = col * col * (3.0 - 2.0 * col);
          col = mix(col, sc, 0.35 * smoothstep(0.12, 0.45, l));
          col += vec3(0.018, 0.026, 0.042) * (1.0 - smoothstep(0.0, 0.3, l)); // shadows lift to a cool blue, never black
          col *= mix(vec3(0.87, 0.95, 1.1), vec3(1.12, 1.0, 0.84), smoothstep(0.06, 0.55, l));
          if (!skyPx) {
            // Height haze: thick near the ground, thin up high; warm toward the sun, blue away from it.
            float dist = d0 / max(0.05, -rv.z);
            float hy = max(camPos.y, 0.0);
            float fall = 0.035;
            float dy = rw.y * dist;
            float hk = abs(dy) > 0.01 ? (1.0 - exp(-fall * dy)) / (fall * dy) : 1.0;
            float fogA = 1.0 - exp(-hazeDen * dist * exp(-fall * hy * 0.4) * hk);
            vec3 hz = mix(hazeCol, sunCol, sunAmt * 0.8);
            col = mix(col, hz, clamp(fogA, 0.0, 0.85));
            col = mix(col, vec3(dot(col, vec3(0.333))), fogA * 0.25);
          }
          // Glow: a cheap 12-tap ring around bright pixels, strongest toward the sun.
          // Skipped when frames run slow (bcQuality, the feed's auto quality): 12 taps cost on weak GPUs.
          vec2 px = 1.0 / res;
          vec3 bl = vec3(0.0);
          if (bcQuality > 0.5) for (int i = 0; i < 12; i++) {
            float a = float(i) * 0.5236;
            vec2 o = vec2(cos(a), sin(a)) * (float(i - (i / 2) * 2) * 10.0 + 8.0) * px * (res.y / 720.0);
            vec3 s = texture2D(tDiffuse, uv + o).rgb;
            bl += max(s - 0.78, 0.0);
          }
          col += bl * (0.09 + sunAmt * 0.12) * vec3(1.0, 0.86, 0.66);
          col += (hash(gl_FragCoord.xy + fract(time) * 100.0) - 0.5) * 0.012;
        } else if (grade > 2.5) {
          // Illuminated woodcut: ink outlines, tonal cross-hatching, vellum ground, thin hand-tinted washes.
          float px = max(1.0, res.y / 720.0);
          vec2 e = px / res;
          float d0 = viewDepth(uv);
          float dx = abs(viewDepth(uv + vec2(e.x, 0.0)) - viewDepth(uv - vec2(e.x, 0.0)));
          float dy = abs(viewDepth(uv + vec2(0.0, e.y)) - viewDepth(uv - vec2(0.0, e.y)));
          float dEdge = smoothstep(0.018, 0.05, (dx + dy) / max(d0, 0.5));
          vec3 w = vec3(0.299, 0.587, 0.114);
          float lx = dot(texture2D(tDiffuse, uv + vec2(e.x, 0.0)).rgb - texture2D(tDiffuse, uv - vec2(e.x, 0.0)).rgb, w);
          float ly = dot(texture2D(tDiffuse, uv + vec2(0.0, e.y)).rgb - texture2D(tDiffuse, uv - vec2(0.0, e.y)).rgb, w);
          float lEdge = smoothstep(0.07, 0.16, length(vec2(lx, ly)));
          float far = smoothstep(150.0, 420.0, d0);
          float edge = max(dEdge, lEdge * 0.8) * (1.0 - far * 0.6);
          // Paper: warm vellum, low-frequency mottling and foxing spots.
          vec2 pc = gl_FragCoord.xy / px;
          vec2 cell = floor(pc / 90.0); vec2 f = fract(pc / 90.0); f = f * f * (3.0 - 2.0 * f);
          float mott = mix(mix(hash(cell), hash(cell + vec2(1.0, 0.0)), f.x), mix(hash(cell + vec2(0.0, 1.0)), hash(cell + vec2(1.0, 1.0)), f.x), f.y);
          float fox = smoothstep(0.985, 1.0, hash(floor(pc / 7.0))) * 0.25;
          vec3 paper = vec3(0.93, 0.88, 0.76) * (0.93 + 0.07 * mott) - vec3(0.05, 0.08, 0.12) * fox;
          // Hatching: woodcut strokes. Paper carries the lights; strokes widen, cross, then go solid.
          float t = smoothstep(0.03, 0.42, l);
          float h1 = abs(fract((pc.x + pc.y * 0.55) / 7.0) - 0.5) * 2.0;
          float h2 = abs(fract((pc.x - pc.y * 0.8) / 7.0) - 0.5) * 2.0;
          float w1 = (1.0 - smoothstep(0.4, 0.95, t)) * 0.36;
          float w2 = (1.0 - smoothstep(0.15, 0.4, t)) * 0.3;
          float ink = 1.0 - smoothstep(w1 - 0.12, w1 + 0.12, h1);
          ink = max(ink, 1.0 - smoothstep(w2 - 0.12, w2 + 0.12, h2));
          ink = max(ink, 1.0 - smoothstep(0.04, 0.1, t));
          ink *= 1.0 - far * 0.6;
          ink = max(ink, edge);
          // Hand tint: flat, pale wash of the scene colour; reds and golds kept bright like rubric and leaf.
          vec3 hue = col / max(max(col.r, max(col.g, col.b)), 0.04);
          float sat = max(col.r, max(col.g, col.b)) - min(col.r, min(col.g, col.b));
          float rubric = smoothstep(0.25, 0.5, col.r - max(col.g, col.b)) + smoothstep(0.3, 0.5, min(col.r, col.g) - col.b) * 0.6;
          vec3 wash = mix(paper, paper * mix(vec3(1.0), hue, 0.55), clamp(sat * 2.6, 0.0, 0.75));
          wash = mix(wash, col * 1.15, clamp(rubric, 0.0, 0.75));
          vec3 inkCol = vec3(0.10, 0.075, 0.06);
          col = mix(wash, inkCol, ink * 0.92);
          col += (hash(gl_FragCoord.xy) - 0.5) * 0.035;
        } else {
        vec3 sh = vec3(0.06, 0.09, 0.13), hi = vec3(0.95, 0.91, 0.82);
        vec3 lite = col * col * (3.0 - 2.0 * col);
        lite = mix(lite, vec3(dot(lite, vec3(0.333))), 0.22);
        lite = mix(lite, lite * mix(sh * 6.0, hi * 1.05, l), 0.5);
        if (grade > 1.5) {
          vec2 q = gl_FragCoord.xy * 0.7071;
          vec2 g = vec2(q.x + q.y, q.x - q.y) / 6.0;
          float dotR = length(fract(g) - 0.5) * 1.414;
          float t = l * 2.0;
          vec3 i0 = vec3(0.07, 0.10, 0.15), i1 = vec3(0.31, 0.50, 0.58), i2 = vec3(0.91, 0.88, 0.80);
          vec3 a = t < 1.0 ? i0 : i1, b = t < 1.0 ? i1 : i2;
          float f = fract(min(t, 1.999));
          vec3 ink = mix(a, b, step(dotR, sqrt(f)));
          col = mix(ink, lite, 0.42);
        } else col = lite;
        col += (hash(gl_FragCoord.xy + fract(time) * 100.0) - 0.5) * 0.06;
        }
      }
      col *= 1.0 - 0.38 * pow(length(vUv - 0.5) * 1.25, 2.0);
      col = mix(col, vec3(1.0, 0.0, 0.0), damage * 0.45);
      if (hurt > 0.01) {
        // Weak Falconer: colour drains, vision tunnels and throbs with the heartbeat.
        float beat = pow(abs(sin(time * (2.6 + hurt * 2.0))), 8.0);
        col = mix(col, vec3(dot(col, vec3(0.299, 0.587, 0.114))), hurt * 0.65);
        float vig = pow(length(vUv - 0.5) * 1.5, 2.0);
        col *= 1.0 - clamp(vig * hurt * (0.9 + beat * 0.5), 0.0, 0.92);
        col = mix(col, col * vec3(1.15, 0.55, 0.5), vig * hurt * 0.8);
      }
      if (camDamage > 0.01) {
        // Cracked lens: a few bright fracture lines.
        float l1 = abs(uv.y - 0.62 - (uv.x - 0.7) * 0.8);
        float l2 = abs(uv.x - 0.35 + (uv.y - 0.3) * 0.5);
        float crack = (1.0 - smoothstep(0.0, 0.002, l1)) * step(0.55, uv.x) + (1.0 - smoothstep(0.0, 0.002, l2)) * step(uv.y, 0.55);
        col = mix(col, vec3(0.9), crack * camDamage);
      }
      if (bodycam > 0.5) col *= 1.0 / pow(1.0 + 0.42 * bcR * bcR, 2.0); // lens falloff toward the rim
      gl_FragColor = vec4(col, 1.0);
    }`,
};

export class Feed {
  constructor(renderer, scene, camera) {
    this.renderer = renderer;
    this.samples = 4;
    const rt = new THREE.WebGLRenderTarget(innerWidth, innerHeight, { type: THREE.HalfFloatType, samples: this.samples });
    rt.depthTexture = new THREE.DepthTexture(innerWidth, innerHeight);
    this.composer = new EffectComposer(renderer, rt);
    this.renderPass = new RenderPass(scene, camera);
    this.pass = new ShaderPass(FeedShader);
    this.composer.addPass(this.renderPass);
    this.composer.addPass(this.pass);
    this.composer.addPass(new OutputPass());
    this.u = this.pass.uniforms;
    this.frozen = false;
    // Bodycam auto-exposure meter: the feed output is downsampled to 32x18 log-luminance and read
    // back asynchronously (a frame or two late), so the CPU never waits on the GPU.
    this.meterRT = new THREE.WebGLRenderTarget(32, 18);
    this.meterBuf = new Uint8Array(32 * 18 * 4);
    this.meterPending = false;
    this.meterFrame = 0;
    this.exposure = 1;
    this.exposureWant = 1;
    this.lastT = null;
    this.slowT = 0;
    this.fastT = 0;
    this.meterMat = new THREE.ShaderMaterial({
      uniforms: { tSrc: { value: null } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: `uniform sampler2D tSrc; varying vec2 vUv;
        void main(){
          vec3 c = texture2D(tSrc, vUv).rgb;
          float l = max(dot(c, vec3(0.299, 0.587, 0.114)), 1e-4);
          gl_FragColor = vec4(vec3(clamp((log2(l) + 14.0) / 20.0, 0.0, 1.0)), 1.0);
        }`,
      depthTest: false, depthWrite: false,
    });
    this.meterScene = new THREE.Scene();
    this.meterScene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.meterMat));
    this.meterCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  }
  meter() {
    if (this.meterPending || !this.renderer.readRenderTargetPixelsAsync) return;
    const prevRT = this.renderer.getRenderTarget();
    this.meterMat.uniforms.tSrc.value = this.composer.readBuffer.texture;
    this.renderer.setRenderTarget(this.meterRT);
    this.renderer.render(this.meterScene, this.meterCam);
    this.renderer.setRenderTarget(prevRT);
    this.meterPending = true;
    this.renderer.readRenderTargetPixelsAsync(this.meterRT, 0, 0, 32, 18, this.meterBuf)
      .then(() => {
        this.meterPending = false;
        let sum = 0, wsum = 0;
        const lums = [];
        for (let y = 0; y < 18; y++) for (let x = 0; x < 32; x++) {
          const logL = (this.meterBuf[(y * 32 + x) * 4] / 255) * 20 - 14;
          const dx = x / 31 - 0.5, dy = y / 17 - 0.5;
          const w = Math.exp(-(dx * dx + dy * dy) * 5); // centre-weighted, like a real meter
          sum += logL * w; wsum += w;
          lums.push(Math.pow(2, logL));
        }
        const avg = Math.pow(2, sum / Math.max(wsum, 1e-6));
        let want = Math.min(2.8, Math.max(0.5, 0.35 / Math.max(avg, 1e-4)));
        if (this.u.night.value > 0.5) {
          // Protect the torch spot at night: hold the brightest samples just past white instead
          // of opening up until the lit pool burns out.
          lums.sort((a, b) => b - a);
          const hi = lums.slice(0, 10).reduce((a, b) => a + b, 0) / 10;
          want = Math.min(want, 1.5 / Math.max(hi, 1e-4));
          want = Math.min(2.8, Math.max(0.9, want)); // floor: never crush the whole night for one lamp
        }
        this.exposureWant = want;
      })
      .catch(() => { this.meterPending = false; });
  }
  setSize(w, h, dpr) {
    this.w = w; this.h = h; this.dpr = dpr;
    this.composer.setPixelRatio(dpr);
    this.composer.setSize(w, h);
    this.u.res.value.set(w * dpr, h * dpr);
  }
  // MSAA in the half-float composer target is the biggest GPU bandwidth cost on phones.
  // The bodycam lens + grain hide aliasing, so samples drop while it is on (see updateFeed).
  setSamples(n) {
    if (n === this.samples) return;
    this.samples = n;
    const rt = new THREE.WebGLRenderTarget(this.w || innerWidth, this.h || innerHeight, { type: THREE.HalfFloatType, samples: n });
    rt.depthTexture = new THREE.DepthTexture(this.w || innerWidth, this.h || innerHeight);
    this.composer.reset(rt);
    this.setSize(this.w || innerWidth, this.h || innerHeight, this.dpr || 1);
  }
  setScene(scene, camera) { this.renderPass.scene = scene; this.renderPass.camera = camera; }
  render(t, camera) {
    if (this.frozen) return;
    const dt = this.lastT === null ? 1 / 60 : Math.min(0.1, Math.max(0, t - this.lastT));
    this.lastT = t;
    // Auto quality for the sensor chain: sustained slow frames drop the radial taps and the
    // sharpening neighbours (the expensive part); headroom brings them back. Hysteresis both ways
    // so it does not flap.
    if (dt > 0.02) { this.slowT += dt; this.fastT = 0; } else if (dt < 0.014) { this.fastT += dt; this.slowT = 0; }
    if (this.slowT > 2 && this.u.bcQuality.value > 0.5) { this.u.bcQuality.value = 0; this.slowT = 0; }
    else if (this.fastT > 5 && this.u.bcQuality.value < 0.5) { this.u.bcQuality.value = 1; this.fastT = 0; }
    // Exposure hunt: a camera stops down fast when light floods in, opens slowly in the dark.
    if (this.u.bodycam.value > 0.5) {
      const rate = this.exposureWant < this.exposure ? 5.5 : 1.6;
      this.exposure *= Math.pow(this.exposureWant / this.exposure, 1 - Math.exp(-dt * rate));
    } else {
      this.exposure += (1 - this.exposure) * Math.min(1, dt * 4);
      this.exposureWant = 1;
    }
    this.u.exposure.value = this.exposure;
    this.u.time.value = t;
    this.u.tDepth.value = this.composer.readBuffer.depthTexture;
    if (camera) { this.u.camNear.value = camera.near; this.u.camFar.value = camera.far; }
    // Skip the feed pass (one full-screen shader) when no effect is showing.
    const u = this.u;
    this.pass.enabled = u.analog.value > 0.5 || u.pixelate.value > 0.001 || u.thermal.value > 0.5 || u.underwater.value > 0.5 || u.damage.value > 0.01
      || u.bodycam.value > 0.5 || u.dof.value > 0.5 || u.camDamage.value > 0.01 || u.redVision.value > 0.5 || u.mvDither.value > 0.5 || u.hurt.value > 0.01 || u.grade.value > 0.5 || this.vignette;
    this.composer.render();
    if (u.bodycam.value > 0.5 && (this.meterFrame++ % 4 === 0)) this.meter();
  }
}

/* Heat materials: hot objects are swapped to these while thermal is on. They write alpha 0 so the
   feed shader can tell them apart from the (cold) environment. */
const heatMats = new Map();
function heatMaterial(heat) {
  const key = Math.round(heat * 20);
  if (!heatMats.has(key)) heatMats.set(key, newHeatMaterial(key / 20));
  return heatMats.get(key);
}
export function newHeatMaterial(heat) {
  return new THREE.ShaderMaterial({
    uniforms: { heat: { value: heat } },
    vertexShader: `#include <skinning_pars_vertex>
      varying vec3 vN;
      void main() {
        vec3 transformed = position, objectNormal = normal;
        #include <skinbase_vertex>
        #include <skinnormal_vertex>
        #include <skinning_vertex>
        vec4 p = vec4(transformed, 1.0); vec3 n = objectNormal;
        #ifdef USE_INSTANCING
          p = instanceMatrix * p; n = mat3(instanceMatrix) * n;
        #endif
        vN = normalize(normalMatrix * n);
        gl_Position = projectionMatrix * modelViewMatrix * p;
      }`,
    fragmentShader: 'uniform float heat; varying vec3 vN; void main(){ float l = 0.7 + 0.3 * max(dot(normalize(vN), normalize(vec3(0.3, 0.8, 0.5))), 0.0); gl_FragColor = vec4(vec3(heat * l), 0.0); }',
    blending: THREE.NoBlending, side: THREE.DoubleSide, // open cloth (KORI's coat) shows its inside
  });
}
// A mesh with its own way of placing vertices (enemies/partMesh.js) brings its own: userData.heatMat.
const heatMatOf = (m) => m.userData.heatMat || heatMaterial(m.userData.heat);

export class Thermal {
  constructor() { this.on = false; this.items = new Set(); }
  // Register a hot object (all meshes beneath it). heat 0..1.
  add(root, heat) {
    root.traverse((m) => {
      if (!m.isMesh || m.userData.noHeat) return;
      m.userData.heat = m.userData.heat ?? heat;
      m.userData.baseMat = m.material;
      this.items.add(m);
      if (this.on) m.material = heatMatOf(m);
    });
  }
  remove(root) {
    root.traverse((m) => {
      if (!this.items.has(m)) return;
      m.material = m.userData.baseMat;
      this.items.delete(m);
    });
  }
  setHeat(mesh, heat) {
    mesh.userData.heat = heat;
    if (this.on && this.items.has(mesh)) mesh.material = heatMatOf(mesh);
  }
  set(on) {
    this.on = on;
    for (const m of this.items) m.material = on ? heatMatOf(m) : m.userData.baseMat;
  }
}
