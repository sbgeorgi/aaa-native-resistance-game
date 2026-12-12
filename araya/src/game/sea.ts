import * as T from 'three'
import { Water } from 'three/addons/objects/Water.js'
import type { Assets } from './assets'
import { clamp, earth, type Vessel } from './geography'

// The same height field that holds up the boats controls lagoon colour and wave crests.
function bathymetry() {
  const n = 512,
    pixels = new Uint8Array(n * n)
  for (let i = 0; i < n * n; i++) {
    const y = earth({ x: (i % n) + 0.5 - n / 2, z: Math.floor(i / n) + 0.5 - n / 2 })
    pixels[i] = Math.round(clamp((2 - y) / 10, 0, 1) * 255)
  }
  const texture = new T.DataTexture(pixels, n, n, T.RedFormat)
  texture.minFilter = texture.magFilter = T.LinearFilter
  texture.needsUpdate = true
  return texture
}

const vertex = `
uniform mat4 textureMatrix;
uniform float time;
varying vec4 mirrorCoord;
varying vec3 sea;
void main() {
  vec4 p = modelMatrix * vec4(position, 1.0);
  p.y += .072 * sin(p.x * .61 + p.z * .72 + 1.3*time) + .057*cos(p.z*1.12 - p.x*.23 + time);
  sea = p.xyz;
  mirrorCoord = textureMatrix * p;
  gl_Position = projectionMatrix * viewMatrix * p;
}`

const fragment = `
uniform float time;
uniform float useMirror;
uniform sampler2D mirrorSampler, normalSampler, shallows, skyMap;
uniform vec3 sunDirection;
uniform vec4 hulls[3];
uniform vec4 vessel;
uniform vec2 trail;
varying vec4 mirrorCoord;
varying vec3 sea;
vec2 toLocal(vec4 b) {
  vec2 rel=sea.xz-b.xy;
  return vec2(dot(rel,b.zw),dot(rel,vec2(-b.w,b.z)));
}
void main() {
  vec2 p = sea.xz;
  float t = time * .019;
  vec3 fine = texture2D(normalSampler, p/8.2 + vec2(-t,1.3*t)).rgb;
  vec3 medium = texture2D(normalSampler,p/20.0-vec2(t*1.36,t)).rgb;
  vec3 broad = texture2D(normalSampler, p/69.0+vec2(.33*t,t*.23)).rgb;
  float foamLine = texture2D(shallows,p/512.+.5).r*10.-2.+sea.y;
  float depth = max(foamLine+.43*(broad.b-.5),0.);
  vec2 slope = (fine.rg*.48+medium.rg*.65+broad.rg*.8-.965)*.34;
  vec3 n = normalize(vec3(slope.x, 1., slope.y));
  vec3 eye = normalize(cameraPosition-sea);
  float range = distance(sea,cameraPosition);
  float facing = max(.0, dot(n, eye));
  float f = pow(1.0-facing, 4.);
  vec3 r = reflect(-eye,n);
  vec3 c = mix(vec3(.35,.82,.65), vec3(.0,.42,.385),smoothstep(.0,1.65,depth));
  c = mix(c,vec3(.005,.119,.155),smoothstep(1.2,7.5,depth));
  c *= .8+medium.b*.16+broad.b*.2;
  float sunDot = max(0.,dot(r,sunDirection));
  vec3 bounce;
  if(useMirror > .5){
    bounce = texture2D(mirrorSampler,mirrorCoord.xy/mirrorCoord.w+slope*(.18+1.8/max(4.,range))).rgb;
  } else {
    vec2 uv = vec2(.5+atan(r.x,r.z*-1.)/6.283185+.048,.3525+asin(max(r.y,0.))*.32);
    bounce = texture2D(skyMap,uv).rgb;
  }
  vec3 water = mix(c,bounce,.1+.63*f);
  water += vec3(1.,.72,.32)*(.11*pow(sunDot,9.)+.33*pow(sunDot,67.)+3.6*pow(sunDot,790.));
  float edge = foamLine + (fine.b+medium.b-1.)*.38 + .09*sin(p.x*1.29+time*1.43);
  float white = 1.-smoothstep(.02,.38,edge);
  float wave = smoothstep(.68,.97,cos(4.9*edge+1.51*time+broad.b*2.));
  white += wave*(1.-smoothstep(.25,1.4,edge))*.67;
  for(int i=0; i<3; ++i){
    vec2 q = toLocal(hulls[i]);
    float hull = length(vec2(q.x,max(0.,abs(q.y)-5.35)*.84));
    water *= .52+.48*smoothstep(2.,5.3,hull);
    white+=.33*(1.-smoothstep(.07,.76,abs(hull-2.6)+medium.b*.39));
  }
  if(trail.y>0.) {
    vec2 d = toLocal(vessel);
    float along=d.y/trail.x;
    float wake=1.-smoothstep(.13,.94,abs(abs(d.x)/trail.x-1.14-.216*along+fine.b*.3));
    white+=wake*smoothstep(-3.4,.15,along)*(1.-smoothstep(0.,11.,along))*trail.y;
  }
  water = mix(water,vec3(.95,1.,.93),clamp(white*(fine.b+medium.b*.68),.0,1.));
  water = mix(water, vec3(.72,.69,.58), smoothstep(72.,385., range));
  float opacity = .45+.55*smoothstep(.02,.52,depth)+white;
  gl_FragColor = vec4(water, min(1.,opacity));
  #include <colorspace_fragment>
}`

export class Sea {
  water: Water
  bed = bathymetry()
  sky: T.Mesh
  private reflect: Water['onBeforeRender']
  private hulls = [new T.Vector4(), new T.Vector4(), new T.Vector4()]
  private vessel = new T.Vector4()
  private trail = new T.Vector2()

  constructor(scene: T.Scene, assets: Assets, lightweight: boolean) {
    const sky = new T.Mesh(
      new T.SphereGeometry(450, 24, 16),
      new T.ShaderMaterial({
        side: T.BackSide,
        depthWrite: false,
        uniforms: { skyMap: { value: assets.textures.sky } },
        vertexShader: `varying vec3 ray;
        void main(){ ray = position; gl_Position = projectionMatrix * viewMatrix * vec4(cameraPosition+position,1.); }`,
        fragmentShader: `varying vec3 ray; uniform sampler2D skyMap;
        void main(){
          vec3 dir = normalize(ray);
          float v = .3525+asin(dir.y)*.32;
          vec2 uv = vec2(.5+atan(dir.x,-dir.z)/6.283185+.048,max(.349,v));
          vec3 cloud = texture2D(skyMap, uv).rgb;
          gl_FragColor = vec4(mix(vec3(.74,.67,.56),cloud,smoothstep(-.014,.049,dir.y)),1.);
          #include <colorspace_fragment>
        }`,
      }),
    )
    sky.frustumCulled = false
    sky.renderOrder = -100
    scene.add(sky)
    this.sky = sky
    const n = lightweight ? 32 : 115
    const geometry = new T.PlaneGeometry(880, 880, n, n)
    const water = new Water(geometry, {
      textureWidth: 640,
      textureHeight: 384,
      waterNormals: assets.textures.swell,
      sunDirection: new T.Vector3(-0.31, 0.17, -1).normalize(),
    })
    const mat = water.material
    mat.uniforms.shallows = { value: this.bed }
    mat.uniforms.skyMap = { value: assets.textures.sky }
    mat.uniforms.useMirror = { value: 1 }
    mat.uniforms.hulls = { value: this.hulls }
    mat.uniforms.vessel = { value: this.vessel }
    mat.uniforms.trail = { value: this.trail }
    mat.transparent = true
    mat.lights = false
    mat.vertexShader = vertex
    mat.fragmentShader = fragment
    water.rotation.x = -Math.PI / 2
    water.renderOrder = -5
    this.reflect = water.onBeforeRender
    this.water = water
    scene.add(water)
  }

  reflection(enabled: boolean) {
    this.water.onBeforeRender = enabled ? this.reflect : () => {}
    this.water.material.uniforms.useMirror.value = +enabled
  }

  update(time: number, fleet: Vessel[], helm: number, velocity: number) {
    this.water.material.uniforms.time.value = time
    let i = 0
    for (const b of fleet) {
      if (b.kind === 'galleon') this.hulls[i++].set(b.x, b.z, Math.cos(b.yaw), Math.sin(b.yaw))
    }
    const b = fleet[helm]
    if (b) {
      this.vessel.set(b.x, b.z, Math.cos(b.yaw), Math.sin(b.yaw))
      this.trail.set(b.kind === 'galleon' ? 2.46 : 0.628, Math.min(1, Math.abs(velocity) * 0.176))
    } else this.trail.y = 0
  }

  dispose() {
    this.bed.dispose()
    const mirror = this.water.material.uniforms.mirrorSampler.value as T.Texture
    mirror.renderTarget?.dispose()
    mirror.dispose()
  }
}
