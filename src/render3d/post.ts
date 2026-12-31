import * as THREE from 'three';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { HALF_D, HALF_W } from './space';
import { bakeWindowCookie } from './textures';

export interface PostQuality {
  samples: number;
  bloom: boolean;
  dofTaps: number;
  shaftSteps: number;
  shaftOcclusion: boolean;
}

export interface GradeState {
  time: number;
  /** World-space focus point (the hero) and blur strength 0..1. */
  focus: THREE.Vector3;
  blur: number;
  flash: THREE.Color;
  flashAmount: number;
  edge: THREE.Color;
  edgeAmount: number;
  desaturate: number;
  aberration: number;
  fade: number;
  haze: THREE.Color;
  shaft: THREE.Color;
  shaftPower: number;
}

const VERT = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';

const WORLD_POS = /* glsl */ `
  uniform sampler2D tDepth; uniform mat4 uInvViewProj; uniform vec3 uCam;
  vec3 worldAt(vec2 uv){ float d = texture2D(tDepth, uv).x; vec4 p = uInvViewProj*vec4(vec3(uv, d)*2.0-1.0, 1.0); return p.xyz/p.w; }`;

// Moonlight enters through broken windows projected onto a virtual roof plane
const COOKIE = /* glsl */ `
  uniform sampler2D tCookie, tNoise; uniform vec3 uMoon; uniform vec4 uPillars[6];
  float cookieAt(vec3 p){
    vec2 q = p.xz + uMoon.xz*((6.0 - p.y)/uMoon.y);
    vec2 uv = vec2((q.x - uMoon.x*0.9)/26.0 + 0.5, (q.y + 1.0)/15.0 + 0.5);
    if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) return 0.0;
    return texture2D(tCookie, uv).r;
  }
  float pillarShade(vec3 p){
    float s = 1.0; vec3 inv = 1.0/uMoon;
    for (int i=0;i<6;i++){
      vec4 b = uPillars[i];
      vec3 t0 = (vec3(b.x,0.0,b.y)-p)*inv, t1 = (vec3(b.z,1.8,b.w)-p)*inv;
      vec3 a = min(t0,t1), c = max(t0,t1);
      if (min(min(c.x,c.y),c.z) > max(max(max(a.x,a.y),a.z),0.0)) s = 0.0;
    }
    return s;
  }`;

function target(samples = 0): THREE.WebGLRenderTarget {
  const rt = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples });
  rt.texture.generateMipmaps = false;
  return rt;
}

/** Scene -> light shafts -> haze -> depth of field -> bloom -> grade. */
export class PostPipeline {
  readonly sceneRT: THREE.WebGLRenderTarget;
  private readonly shaftRT = target();
  private readonly mixRT = target();
  private readonly dofRT = target();
  private readonly quad: THREE.Mesh;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly cookie = bakeWindowCookie();
  private readonly shaftMat: THREE.ShaderMaterial;
  private readonly mixMat: THREE.ShaderMaterial;
  private readonly dofMat: THREE.ShaderMaterial;
  private readonly gradeMat: THREE.ShaderMaterial;
  private readonly bloom: UnrealBloomPass | null;

  constructor(private readonly renderer: THREE.WebGLRenderer, noise: THREE.Texture, pillars: THREE.Vector4[], moon: THREE.Vector3, readonly quality: PostQuality) {
    this.sceneRT = target(quality.samples);
    this.sceneRT.depthTexture = new THREE.DepthTexture(4, 4, THREE.UnsignedIntType);

    const world = {
      tDepth: { value: this.sceneRT.depthTexture },
      uInvViewProj: { value: new THREE.Matrix4() },
      uCam: { value: new THREE.Vector3() },
      tCookie: { value: this.cookie },
      tNoise: { value: noise },
      uMoon: { value: moon },
      uPillars: { value: pillars },
      uTime: { value: 0 },
      uShaft: { value: new THREE.Color() },
    };
    const make = (uniforms: Record<string, THREE.IUniform>, fragmentShader: string): THREE.ShaderMaterial =>
      new THREE.ShaderMaterial({ uniforms, vertexShader: VERT, fragmentShader, depthTest: false, depthWrite: false });

    this.shaftMat = make(world, /* glsl */ `
      varying vec2 vUv; uniform float uTime; uniform vec3 uShaft; ${WORLD_POS} ${COOKIE}
      void main(){
        vec3 end = worldAt(vUv); vec3 dir = normalize(end - uCam); float len = distance(end, uCam);
        float t0 = max((4.6 - uCam.y)/min(dir.y,-0.001), 0.0); float t1 = min(len, (-0.2 - uCam.y)/min(dir.y,-0.001));
        float jitter = fract(52.9829189*fract(dot(gl_FragCoord.xy, vec2(0.06711056,0.00583715))));
        float stepLen = max(t1-t0,0.0)/float(${quality.shaftSteps}); float sum = 0.0;
        for (int i=0;i<${quality.shaftSteps};i++){
          vec3 p = uCam + dir*(t0 + (float(i)+jitter)*stepLen);
          float c = cookieAt(p); if (c < 0.01) continue;
          ${quality.shaftOcclusion ? 'c *= pillarShade(p);' : ''}
          float mist = 0.35 + 1.3*texture2D(tNoise, p.xz*0.07 + vec2(uTime*0.013, p.y*0.12 - uTime*0.01)).r;
          sum += c*mist*mix(1.0, 0.45, clamp(p.y/4.6,0.0,1.0));
        }
        gl_FragColor = vec4(uShaft*sum*stepLen*0.05, 1.0);
      }`);

    this.mixMat = make({ ...world, tScene: { value: this.sceneRT.texture }, tShaft: { value: this.shaftRT.texture }, uHaze: { value: new THREE.Color() }, uFocus: { value: new THREE.Vector3() }, uFwd: { value: new THREE.Vector3() } }, /* glsl */ `
      varying vec2 vUv; uniform sampler2D tScene, tShaft; uniform float uTime; uniform vec3 uHaze, uFocus, uFwd, uShaft; ${WORLD_POS} ${COOKIE}
      void main(){
        vec3 col = texture2D(tScene, vUv).rgb; float raw = texture2D(tDepth, vUv).x; vec3 p = worldAt(vUv);
        // Pools of moonlight where the shafts land
        if (p.y > -0.3 && p.y < 3.6) col += min(col, vec3(0.6))*uShaft*cookieAt(p)*${quality.shaftOcclusion ? 'pillarShade(p + vec3(0.0,0.05,0.0))' : '1.0'}*1.5;
        // Aerial perspective: distance lowers saturation and contrast, then adds blue-grey haze
        float outside = max(max(abs(p.x)-${HALF_W.toFixed(1)}, abs(p.z)-${HALF_D.toFixed(1)}), 0.0);
        float far = 1.0 - exp(-(outside*0.13 + max(-p.y,0.0)*0.2));
        far = max(far, clamp((-p.z-2.5)*0.028, 0.0, 0.16));
        if (raw >= 0.99999) far = 1.0;
        float low = texture2D(tNoise, p.xz*0.05 + uTime*0.008).r;
        float ground = exp(-max(p.y,0.0)*2.2)*step(-0.3,p.y)*(low*low)*0.11;
        float l = dot(col, vec3(0.2126,0.7152,0.0722));
        col = mix(col, vec3(l), far*0.6);
        vec3 haze = uHaze*(0.55 + 0.7*low*far);
        col = mix(col, haze, clamp(far*0.94 + ground, 0.0, 1.0));
        col += texture2D(tShaft, vUv).rgb;
        float coc = (dot(p - uCam, uFwd) - dot(uFocus - uCam, uFwd));
        coc = raw >= 0.99999 ? 1.0 : clamp((abs(coc)-1.6)/9.0, 0.0, 1.0)*sign(coc);
        gl_FragColor = vec4(min(col, vec3(40.0)), coc);
      }`);

    this.dofMat = make({ tMix: { value: this.mixRT.texture }, uRadius: { value: 0 }, uPx: { value: new THREE.Vector2() } }, /* glsl */ `
      varying vec2 vUv; uniform sampler2D tMix; uniform float uRadius; uniform vec2 uPx;
      void main(){
        vec4 c = texture2D(tMix, vUv); float own = abs(c.a)*uRadius;
        if (uRadius < 0.3) { gl_FragColor = vec4(c.rgb,1.0); return; }
        vec3 sum = c.rgb; float w = 1.0;
        for (int i=1;i<${quality.dofTaps};i++){
          float r = sqrt(float(i)/${quality.dofTaps.toFixed(1)}); float a = float(i)*2.39996;
          vec2 o = vec2(cos(a),sin(a))*r*uRadius; vec4 s = texture2D(tMix, vUv + o*uPx);
          // Sharp foreground must not leak into the blurred background
          float reach = s.a > c.a ? min(abs(s.a)*uRadius, own) : abs(s.a)*uRadius;
          float k = smoothstep(r*uRadius-1.0, r*uRadius+1.0, reach);
          k *= 1.0 + min(dot(s.rgb, vec3(0.33)), 4.0)*0.5;
          sum += s.rgb*k; w += k;
        }
        gl_FragColor = vec4(sum/w, 1.0);
      }`);

    this.gradeMat = make({
      tIn: { value: null }, uTime: { value: 0 }, uFlash: { value: new THREE.Color() }, uFlashA: { value: 0 }, uEdge: { value: new THREE.Color() }, uEdgeA: { value: 0 },
      uDesat: { value: 0 }, uAb: { value: 0 }, uFade: { value: 0 }, uExposure: { value: 1.15 },
    }, /* glsl */ `
      varying vec2 vUv; uniform sampler2D tIn; uniform float uTime,uFlashA,uEdgeA,uDesat,uAb,uFade,uExposure; uniform vec3 uFlash,uEdge;
      vec3 aces(vec3 v){
        v = mat3(0.59719,0.07600,0.02840, 0.35458,0.90834,0.13383, 0.04823,0.01566,0.83777)*v;
        v = (v*(v+0.0245786)-0.000090537)/(v*(0.983729*v+0.4329510)+0.238081);
        return clamp(mat3(1.60475,-0.10208,-0.00327, -0.53108,1.10813,-0.07276, -0.07367,-0.00605,1.07602)*v, 0.0, 1.0); }
      void main(){
        vec2 d = vUv-0.5; float r2 = dot(d,d); vec3 c;
        if (uAb > 0.0005) { vec2 o = d*r2*uAb; c = vec3(texture2D(tIn,vUv+o).r, texture2D(tIn,vUv).g, texture2D(tIn,vUv-o).b); }
        else c = texture2D(tIn,vUv).rgb;
        c = aces(c*uExposure*1.6);
        float l = dot(c, vec3(0.2126,0.7152,0.0722));
        c = mix(c, vec3(l), uDesat);
        c += mix(vec3(-0.004,0.002,0.008), vec3(0.012,0.004,-0.008), l);       // cool shadows, warm highlights
        c *= 1.0 - smoothstep(0.16,0.62,r2)*0.6;
        c = mix(c, uEdge, clamp(smoothstep(0.12,0.55,r2)*uEdgeA, 0.0, 0.7));
        c = mix(c, uFlash, uFlashA);
        c *= 1.0-uFade;
        c = mix(c*12.92, 1.055*pow(max(c,vec3(0.0031308)),vec3(1.0/2.4))-0.055, step(0.0031308,c));
        c += (fract(sin(dot(gl_FragCoord.xy+fract(uTime)*61.0, vec2(12.9898,78.233)))*43758.5453)-0.5)*0.016;
        gl_FragColor = vec4(c,1.0);
      }`);

    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.mixMat);
    this.quad.frustumCulled = false;
    this.scene.add(this.quad);
    this.bloom = quality.bloom ? new UnrealBloomPass(new THREE.Vector2(4, 4), 0.32, 0.5, 1.0) : null;
  }

  setSize(w: number, h: number): void {
    this.sceneRT.setSize(w, h);
    this.mixRT.setSize(w, h);
    this.dofRT.setSize(w, h);
    this.shaftRT.setSize(Math.max(1, w >> 1), Math.max(1, h >> 1));
    this.bloom?.setSize(w, h);
    this.dofMat.uniforms.uPx.value.set(1 / w, 1 / h);
  }

  private pass(mat: THREE.ShaderMaterial, out: THREE.WebGLRenderTarget | null): void {
    this.quad.material = mat;
    this.renderer.setRenderTarget(out);
    this.renderer.render(this.scene, this.camera);
  }

  /** Starts compiling every pass; the driver works on them in parallel. */
  compile(): Promise<unknown> {
    const jobs: Promise<unknown>[] = [];
    const queue = (mat: THREE.Material, out: THREE.WebGLRenderTarget | null) => {
      this.quad.material = mat;
      this.renderer.setRenderTarget(out);
      jobs.push(this.renderer.compileAsync(this.scene, this.camera));
    };
    queue(this.shaftMat, this.shaftRT);
    queue(this.mixMat, this.mixRT);
    if (this.quality.dofTaps > 0) queue(this.dofMat, this.dofRT);
    queue(this.gradeMat, null);
    // The bloom pass draws a triangle without normals, which selects another shader variant
    const quad = this.quad.geometry;
    this.quad.geometry = quad.clone().deleteAttribute('normal');
    for (const value of Object.values(this.bloom ?? {}).flat()) {
      if (value instanceof THREE.ShaderMaterial) queue(value, this.mixRT);
    }
    this.quad.geometry.dispose();
    this.quad.geometry = quad;
    return Promise.all(jobs);
  }

  render(camera: THREE.PerspectiveCamera, g: GradeState): void {
    const m = this.mixMat.uniforms;
    m.uInvViewProj.value.multiplyMatrices(camera.matrixWorld, camera.projectionMatrixInverse);
    m.uCam.value.copy(camera.position);
    camera.getWorldDirection(m.uFwd.value);
    m.uFocus.value.copy(g.focus);
    m.uTime.value = g.time; // shared with the shaft pass
    m.uHaze.value.copy(g.haze);
    m.uShaft.value.copy(g.shaft).multiplyScalar(g.shaftPower);
    this.pass(this.shaftMat, this.shaftRT);
    this.pass(this.mixMat, this.mixRT);

    let last = this.mixRT;
    if (this.quality.dofTaps > 0) {
      this.dofMat.uniforms.uRadius.value = g.blur * this.mixRT.height * 0.013;
      this.pass(this.dofMat, this.dofRT);
      last = this.dofRT;
    }
    // Adds onto its input buffer
    this.bloom?.render(this.renderer, this.mixRT, last, 0, false);

    const u = this.gradeMat.uniforms;
    u.tIn.value = last.texture;
    u.uTime.value = g.time;
    u.uFlash.value.copy(g.flash);
    u.uFlashA.value = g.flashAmount;
    u.uEdge.value.copy(g.edge);
    u.uEdgeA.value = g.edgeAmount;
    u.uDesat.value = g.desaturate;
    u.uAb.value = g.aberration;
    u.uFade.value = g.fade;
    this.pass(this.gradeMat, null);
  }

  dispose(): void {
    for (const rt of [this.sceneRT, this.shaftRT, this.mixRT, this.dofRT]) rt.dispose();
    this.sceneRT.depthTexture?.dispose();
    for (const m of [this.shaftMat, this.mixMat, this.dofMat, this.gradeMat]) m.dispose();
    this.quad.geometry.dispose();
    this.cookie.dispose();
    this.bloom?.dispose();
  }
}
