// Every surface goes through dress(): it adds the shared haze (thicker and golden towards the sun), wind, and small per-material patches.
import * as THREE from '../vendor/three.module.min.js';
import { GROUND_GLSL } from './world.js';

export const U = {                                    // shared by all shaders
  uTime: { value: 0 }, uSun: { value: new THREE.Vector3(1, 0.5, 0.3).normalize() }, uSunFog: { value: new THREE.Color(1, 0.8, 0.5) }, uSunCol: { value: new THREE.Color(1, 0.9, 0.7) }, uWind: { value: 1 }, uEye: { value: new THREE.Vector3() }, uAge: { value: 0 },
};
const FOG_V = `#include <fog_vertex>
#ifdef USE_FOG
 vHaze = transpose(mat3(viewMatrix)) * mvPosition.xyz;
#endif`;
const FOG_F = `#ifdef USE_FOG
 { float hz = 1. - exp(-pow(fogDensity * vFogDepth, 1.35)); float s = max(dot(normalize(vHaze), uSun), 0.);
   gl_FragColor.rgb = mix(gl_FragColor.rgb, fogColor + uSunFog * (.55 * pow(s, 5.) + .5 * pow(s, 28.)), hz); }
#endif`;
const LEAF_LIGHT = `
#define RE_Direct RE_Direct_Leaf
void RE_Direct_Leaf(const in IncidentLight directLight, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in LambertMaterial material, inout ReflectedLight reflectedLight) {
  float d = dot(geometryNormal, directLight.direction); vec3 c = material.diffuseColor;
  reflectedLight.directDiffuse += directLight.color * c * (saturate(d) + saturate(-d) * vec3(1.25, 1.35, .55) * 1.25 + .12) * RECIPROCAL_PI;
}`;

/** patch: { uniforms, vert, frag } source snippets keyed by the chunk they follow. */
export function dress(m, patch = {}) {
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, U, patch.uniforms || {});
    let v = s.vertexShader, f = s.fragmentShader;
    v = v.replace('#include <common>', `#include <common>\nuniform float uTime, uWind; uniform vec3 uEye;\n#ifdef USE_FOG\nvarying vec3 vHaze;\n#endif\n${patch.vertHead || ''}`).replace('#include <fog_vertex>', FOG_V);
    f = f.replace('#include <common>', `#include <common>\nuniform vec3 uSun, uSunFog, uSunCol, uEye; uniform float uTime, uAge;\n#ifdef USE_FOG\nvarying vec3 vHaze;\n#endif\n${patch.fragHead || ''}`).replace('#include <fog_fragment>', FOG_F);
    if (patch.leaf) f = f.replace('#include <lights_lambert_pars_fragment>', '#include <lights_lambert_pars_fragment>\n#undef RE_Direct' + LEAF_LIGHT);
    for (const [k, t] of Object.entries(patch.vert || {})) v = v.replace(`#include <${k}>`, `#include <${k}>\n${t}`);
    for (const [k, t] of Object.entries(patch.frag || {})) f = f.replace(`#include <${k}>`, `#include <${k}>\n${t}`);
    s.vertexShader = v; s.fragmentShader = f;
  };
  m.customProgramCacheKey = () => patch.key || m.type; return m;
}

const hash = `float h21(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float vnoise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f); return mix(mix(h21(i), h21(i+vec2(1,0)), f.x), mix(h21(i+vec2(0,1)), h21(i+vec2(1,1)), f.x), f.y); }`;

export function makeMaterials(tex, quality) {
  const hi = quality !== 'low', M = {};
  // bark: Squirrel View's relief, with moss that likes upward faces and the foot of the trunk
  const barkPatch = (near) => ({
    key: 'bark' + near + hi, uniforms: { tMicro: { value: tex.micro } }, vertHead: 'varying vec3 vW, vWN;',
    vert: { project_vertex: `vec4 wq = vec4(transformed, 1.);\n#ifdef USE_INSTANCING\nwq = instanceMatrix * wq;\n#endif\nvW = (modelMatrix * wq).xyz; vec3 wn = objectNormal;\n#ifdef USE_INSTANCING\nwn = mat3(instanceMatrix) * wn;\n#endif\nvWN = normalize(mat3(modelMatrix) * wn);` },
    fragHead: `varying vec3 vW, vWN; uniform sampler2D tMicro; float mossK;\n${hash}\n${GROUND_GLSL}`,
    frag: {
      map_fragment: `
        float big = vnoise(vW.xz * 3.1 + vW.y * 2.3), fine = clamp((vnoise(vW.xz * 160.) + vnoise(vW.xy * 130. + 4.) + vnoise(vW.zy * 145. + 9.)) * .9 - .85, 0., 1.);
        ${near ? 'vec3 mic = texture2D(tMicro, vMapUv * vec2(8., 16.)).rgb; diffuseColor.rgb *= .45 + 1.1 * mic.r;' : ''}
        diffuseColor.rgb *= mix(1.75, 1.1, smoothstep(.25, .75, big));
        float foot = exp(-max(vW.y - groundH(vW.xz), 0.) / .5);
        mossK = smoothstep(.40, .72, .62 * smoothstep(.15, .95, vWN.y) + .55 * foot + .34 * big - .08 + (fine - .5) * .5);
        vec3 mossC = mix(vec3(.022, .032, .006), vec3(.135, .155, .028), fine * .8 + .2 * big);
        diffuseColor.rgb = mix(diffuseColor.rgb, mossC, mossK);`,
      ...(near ? { normal_fragment_maps: `normal = normalize(normal + (tbn[0] * (mic.b - .5) + tbn[1] * (mic.g - .5)) * .9);` } : {}),
    },
  });
  M.bark = dress(new THREE.MeshStandardMaterial({ map: tex.bark, normalMap: tex.barkN, normalScale: new THREE.Vector2(1.15, 1.15), roughness: 0.92, metalness: 0 }), barkPatch(true));
  M.barkFar = dress(new THREE.MeshLambertMaterial({ map: tex.bark }), barkPatch(false));

  M.ground = dress(new THREE.MeshStandardMaterial({ map: tex.humus, normalMap: tex.humusN, normalScale: new THREE.Vector2(0.42, 0.42), roughness: 0.95 }), {
    key: 'ground', vertHead: `varying vec3 vW;\n${GROUND_GLSL}`,
    vert: { beginnormal_vertex: `vec2 gp = position.xz + uEye.xz; objectNormal = groundN(gp); objectTangent = vec4(1., 0., 0., 1.);`.replace('objectTangent = vec4(1., 0., 0., 1.);', ''), begin_vertex: `transformed = vec3(gp.x, groundH(gp), gp.y); vW = transformed;\n#ifdef USE_MAP\nvMapUv = gp * vec2(1., -1.);\n#endif\n#ifdef USE_NORMALMAP\nvNormalMapUv = gp * vec2(1., -1.);\n#endif` },
    fragHead: `varying vec3 vW;\n${hash}`,
    frag: { map_fragment: `
      float d0 = distance(vW, uEye), n1 = vnoise(vW.xz * 1.7), n2 = vnoise(vW.xz * 9.) * .6 + vnoise(vW.xz * 23.) * .4, n3 = vnoise(vW.xz * .35 + 7.);
      diffuseColor.rgb *= mix(1.2, 1.9, n1);
      vec3 carpet = mix(mix(vec3(.075, .034, .012), vec3(.24, .110, .034), n2), mix(vec3(.05, .055, .012), vec3(.13, .13, .025), n2), .75 * smoothstep(.45, .62, n3));
      diffuseColor.rgb = mix(diffuseColor.rgb, carpet, .35 + .6 * smoothstep(1.5, 9., d0));` },
  });

  // leaves of every kind share one lit-from-behind model
  const sway = (k) => `{ float ph = dot(instanceMatrix[3].xyz, vec3(1.7, 2.3, 1.1)); float amp = ${k} * uWind * length(position); transformed += amp * vec3(sin(uTime * 1.7 + ph), .6 * sin(uTime * 2.3 + ph * 1.3 + position.x * 9.), cos(uTime * 1.4 + ph)); }`;
  const tint = `diffuseColor.rgb *= mix(vec3(.95, .82, .9), vec3(1.35, 1.25, 1.05), vTint);`;
  const age = `{ float g = diffuseColor.g - max(diffuseColor.r, diffuseColor.b); float turn = clamp(uAge * 1.4 - fract(vTint * 7.31) * .9, 0., 1.); float l = dot(diffuseColor.rgb, vec3(.4, .55, .05)); diffuseColor.rgb = mix(diffuseColor.rgb, l * mix(vec3(2.1, 1.25, .12), vec3(2.3, .75, .14), fract(vTint * 3.7)), turn * step(.0, g)); }`;
  const tintV = { vertHead: 'attribute float tint; varying float vTint;' }, tintF = 'varying float vTint;';
  M.spray = dress(new THREE.MeshLambertMaterial({ map: tex.leaf, alphaTest: 0.5, side: THREE.DoubleSide }), { key: 'spray', leaf: true, ...tintV, vert: { begin_vertex: `vTint = fract(tint + instanceMatrix[3].x * 3.1); ${sway('.05')}` }, fragHead: tintF, frag: { map_fragment: `diffuseColor.rgb *= 1.2; ${tint} ${age}` } });
  M.sprayWood = dress(new THREE.MeshLambertMaterial({ color: 0x5a4430 }), { key: 'sprayW', vert: { begin_vertex: sway('.05') } });
  M.crown = dress(new THREE.MeshLambertMaterial({ map: tex.cluster, alphaTest: 0.42, side: THREE.DoubleSide }), { key: 'crown', leaf: true, ...tintV, vert: { begin_vertex: `vTint = fract(tint + instanceMatrix[3].x * 3.1); transformed += uWind * .03 * vec3(sin(uTime * 1.1 + position.x * 2. + position.y), sin(uTime * 1.6 + position.z * 2.), cos(uTime * 1.2 + position.y * 2.));` }, fragHead: tintF, frag: { map_fragment: `diffuseColor.rgb *= 1.7; ${tint} ${age}` } });
  const herb = (key, a, b, s) => dress(new THREE.MeshLambertMaterial({ side: THREE.DoubleSide }), { key, leaf: true, vertHead: 'attribute float tint; attribute vec2 herbUv; varying float vTint; varying vec2 vH;', vert: { begin_vertex: `vTint = tint; vH = herbUv; ${sway(s)}` }, fragHead: 'varying float vTint; varying vec2 vH;', frag: { color_fragment: `diffuseColor.rgb = mix(vec3(${a}), vec3(${b}), clamp(vH.y, 0., 1.)) * (.7 + .6 * fract(vTint));` } });
  M.fern = herb('fern', '.05,.13,.02', '.20,.36,.06', '.06'); M.moss = herb('moss', '.03,.045,.008', '.19,.225,.035', '.0');
  M.solid = dress(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55 }), { key: 'solid' });
  M.twig = new THREE.MeshLambertMaterial({ color: 0x6b5138 });

  /** Small things that fill the floor around the squirrel: their places repeat, so a few thousand serve the whole wood. */
  M.field = (key, tile, base, { leaf = false, lift = 0.004, patch = '1.', colour = '', sway: sw = 0 } = {}) => dress(base, {
    key: 'field' + key, leaf, vertHead: `attribute vec4 spot; attribute vec4 pose; attribute float tint; ${leaf === 'herb' ? 'attribute vec2 herbUv; varying vec2 vH;' : ''} varying float vTint;\n${GROUND_GLSL}\n${hash}`,
    vert: {
      beginnormal_vertex: `
        vec2 c0 = spot.xy + floor((uEye.xz - spot.xy) / ${tile.toFixed(2)} + .5) * ${tile.toFixed(2)}; float rim = smoothstep(.5, .42, length(c0 - uEye.xz) / ${tile.toFixed(2)});
        float ca = cos(spot.z), sa = sin(spot.z); mat3 R = mat3(ca, 0., -sa, 0., 1., 0., sa, 0., ca); float tx = pose.x, tz = pose.y;
        mat3 Rx = mat3(1., 0., 0., 0., cos(tx), sin(tx), 0., -sin(tx), cos(tx)), Rz = mat3(cos(tz), sin(tz), 0., -sin(tz), cos(tz), 0., 0., 0., 1.);
        float cell = ${patch}; float sc = spot.w * rim * cell; mat3 T3 = R * Rx * Rz; objectNormal = T3 * objectNormal;`,
      begin_vertex: `vTint = fract(tint + pose.w); ${leaf === 'herb' ? 'vH = herbUv;' : ''}
        float nr = smoothstep(.08, .30, distance(vec3(c0.x, groundH(c0), c0.y), uEye)); vec3 q = T3 * position * sc; q.y *= mix(.25, 1., nr);
        ${sw ? `q.xz += ${sw.toFixed(3)} * q.y * uWind * vec2(sin(uTime * 2.1 + c0.x * 3.), cos(uTime * 1.7 + c0.y * 3.));` : ''}
        transformed = q + vec3(c0.x, groundH(c0) + ${lift.toFixed(4)} + pose.z, c0.y); if (sc < .002) transformed = vec3(0., -50., 0.);`,
    },
    fragHead: `varying float vTint; ${leaf === 'herb' ? 'varying vec2 vH;' : ''}`, frag: { [leaf === true ? 'map_fragment' : 'color_fragment']: colour },
  });
  M.tint = tint; return M;
}
