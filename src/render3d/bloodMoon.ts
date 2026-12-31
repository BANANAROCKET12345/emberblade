import * as THREE from 'three';

const VERT = 'varying vec2 vP; void main(){ vP = position.xy; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }';

/** Huge blood moon that rises behind the hero on the title screen. */
export class BloodMoon {
  readonly root = new THREE.Group();
  private readonly uniforms: { uNoise: THREE.IUniform; uTime: THREE.IUniform; uShow: THREE.IUniform };
  private readonly disc: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private readonly halo: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;

  constructor(noise: THREE.Texture) {
    this.uniforms = { uNoise: { value: noise }, uTime: { value: 0 }, uShow: { value: 0 } };
    // The disc writes depth, so the lens treats it as a solid body and keeps it readable
    this.disc = new THREE.Mesh(
      new THREE.CircleGeometry(1, 96),
      new THREE.ShaderMaterial({
        uniforms: this.uniforms,
        vertexShader: VERT,
        fragmentShader: /* glsl */ `
          varying vec2 vP; uniform sampler2D uNoise; uniform float uTime, uShow;
          float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7)))*43758.5453); }
          // Bowl with a raised rim in some of the cells of a jittered grid
          float craters(vec2 q){
            vec2 c = floor(q), f = fract(q); float h = 0.0;
            for (int y=-1;y<=1;y++) for (int x=-1;x<=1;x++) {
              vec2 g = vec2(float(x), float(y)), id = c + g;
              float size = hash(id + 7.3); if (size < 0.62) continue;
              float r = 0.14 + size*0.3;
              float d = length(g + vec2(hash(id), hash(id + 3.1))*0.7 + 0.15 - f)/r;
              h += (smoothstep(0.75, 1.0, d) - 1.0)*step(d, 1.0)*0.8 + exp(-pow((d - 1.05)*5.0, 2.0))*0.7;
            }
            return h;
          }
          float height(vec2 q){ return craters(q*1.7 + 4.0) + craters(q*3.9 + 9.0)*0.38 + craters(q*8.0 + 31.0)*0.14 + texture2D(uNoise, q*0.45).g*1.2; }
          void main(){
            float r2 = min(dot(vP, vP), 0.9999); float z = sqrt(1.0 - r2);
            vec2 q = vP*(1.0 + r2*0.35) + vec2(uTime*0.004, 0.0); float e = 0.012;
            float h = height(q);
            vec2 slope = vec2(height(q + vec2(e,0.0)) - h, height(q + vec2(0.0,e)) - h)/e;
            vec3 n = normalize(vec3(vP, z) - vec3(slope*0.042, 0.0));
            float sun = clamp(dot(n, normalize(vec3(-0.62, 0.55, 0.56))), 0.0, 1.0);
            float seas = smoothstep(0.4, 0.62, texture2D(uNoise, q*0.21 + 0.13).r);
            vec3 ground = mix(vec3(0.3,0.022,0.02), vec3(0.92,0.14,0.075), seas);
            vec3 col = ground*(0.06 + sun*1.5);
            col += vec3(1.0,0.13,0.07)*pow(1.0 - z, 4.0)*0.55;
            gl_FragColor = vec4(col*uShow, 1.0);
          }`,
      }),
    );
    this.halo = new THREE.Mesh(
      new THREE.PlaneGeometry(4.4, 4.4),
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        uniforms: this.uniforms,
        vertexShader: VERT,
        fragmentShader: /* glsl */ `
          varying vec2 vP; uniform sampler2D uNoise; uniform float uTime, uShow;
          void main(){
            float r = length(vP); float a = atan(vP.y, vP.x);
            // Two mirrored lookups hide the seam of the angle
            float ray = texture2D(uNoise, vec2(abs(a)*0.22, r*0.2 - uTime*0.012)).r;
            float glow = exp(-max(r - 1.0, 0.0)*3.2)*(0.25 + ray)*smoothstep(2.15, 1.3, r);
            gl_FragColor = vec4(vec3(0.8,0.07,0.045)*glow*uShow*0.6, 1.0);
          }`,
      }),
    );
    this.halo.position.z = -0.05;
    this.root.add(this.disc, this.halo);
  }

  /** Keeps the moon behind the hero as seen from the camera; `show` fades it in. */
  update(time: number, show: number, hero: THREE.Vector3, camera: THREE.Vector3, lift: number, size: number): void {
    this.root.visible = show > 0.004;
    this.uniforms.uShow.value = show;
    this.uniforms.uTime.value = time;
    const dx = hero.x - camera.x, dz = hero.z - camera.z;
    const l = Math.hypot(dx, dz) || 1;
    this.root.position.set(hero.x + (dx / l) * 5.2, lift, hero.z + (dz / l) * 5.2);
    this.root.scale.setScalar(size);
    this.root.lookAt(camera);
  }

  dispose(): void {
    this.root.removeFromParent();
    for (const m of [this.disc, this.halo]) {
      m.geometry.dispose();
      m.material.dispose();
    }
  }
}
