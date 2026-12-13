import * as T from 'three';
import { Art } from './art';
import { clamp, ease, LIMIT } from './archipelago';
import { RES, survey } from './survey';

// Output in display space; both shaders share one direction, haze and exposure.
const common = `uniform float clock;uniform float phase;uniform float day;uniform float warmth;uniform vec3 sun;uniform vec3 horizon;`;
const heavens = `
  varying vec3 direction;uniform sampler2D vista;
  ${common}
  void main(){
    vec3 d=normalize(direction);
    float bearing=atan(d.x,-d.z)-phase;
    float az=fract((bearing+.81*sin(bearing))*.159155+.574);
    vec2 uv=vec2(az,clamp(.127+max(-.04,d.y)*(.47/max(.19,sun.y)),.1,.985));
    vec3 photo=texture2D(vista,uv).rgb;
    photo=mix(photo,vec3(.13,.36,.59),smoothstep(.77,.986,uv.y));
    float disc=clamp(dot(sun,d),0.,1.);
    vec3 col=photo*mix(vec3(1.),vec3(1.16,.84,.7),warmth);
    col+=vec3(1.,.81,.47)*(.52*pow(disc,216.)+.15*pow(disc,24.));
    vec2 cell=floor(d.xz/max(.05,d.y)*420.);
    float star=step(.9986,fract(sin(dot(cell,vec2(12.853,58.123)))*53683.3189));
    vec3 midnight=vec3(.025,.061,.148)+photo*vec3(.089,.136,.21)+star*smoothstep(.12,.44,d.y)*.57+pow(disc,270.)*vec3(.79,.91,.99);
    col=mix(midnight,col,day);
    col=mix(horizon,col,smoothstep(-.009,.018,d.y));
    gl_FragColor=vec4(col,1.);
  }`;
const waterV = `
  varying vec3 world;uniform float clock;
  void main(){
    vec3 p=position;
    p.xz+=floor(cameraPosition.xz*.25)*4.;
    float swell=.084*sin(p.x*.67+p.z*.719+clock*1.88)+.061*cos(p.z*1.45-clock*1.44+p.x*.174)+.041*sin(p.x*2.37+clock*2.);
    p.y=swell*(1.-smoothstep(75.,260.,length(p.xz-cameraPosition.xz)));
    world=p;gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);
  }`;
const waterF = `
  varying vec3 world;uniform sampler2D depths;uniform sampler2D swell;uniform vec4 hull;${common}
  void main(){
    vec3 cam=cameraPosition-world;float range=length(cam);vec3 eye=normalize(cam);
    vec2 uv=world.xz;float t=clock*.036;
    vec3 a=texture2D(swell,uv*vec2(.081,.146)+vec2(-.3*t,t)).rgb;
    vec3 b=texture2D(swell,uv*vec2(.035,.061)-vec2(t*.5,t*.52)+a.rg*.017).rgb;
    vec3 c=texture2D(swell,uv*.011+vec2(.18*t,-t*.063)).rgb;
    vec2 slopes=(a.rg+b.rg+c.rg-1.5);
    vec3 n=normalize(vec3(slopes.x*.31,1.,slopes.y*.285));
    vec3 ref=reflect(-eye,n);
    float shore=texture2D(depths,.5+(uv+slopes*.68)/${(LIMIT * 2).toFixed(1)}).r;
    float depth=max(.0,(.251-shore)*58.+world.y*.65+(b.b-.5)*.478);
    vec2 fromHull=world.xz-hull.xy;
    float along=dot(vec2(-sin(hull.z),cos(hull.z)),fromHull);
    float crossWake=abs(dot(vec2(cos(hull.z),sin(hull.z)),fromHull));
    float trail=step(.1,hull.w)*smoothstep(-1.,4.,along)*(1.-smoothstep(5.,31.,along));
    float spray=trail*(1.-smoothstep(.21,1.71,abs(crossWake-along*.357-hull.w+.99*b.b)));
    float foam=1.-smoothstep(.21,.61,depth+(b.b-.5)*.49);
    float edge=1.-smoothstep(.0,.075,abs(fract(depth*.85-.46*clock+c.b*.89)-.5));
    foam+=spray*.91+edge*(1.-smoothstep(.22,2.63,depth))*.67;
    float sky=pow(clamp(1.-dot(n,eye),0.,1.),3.8);
    float spec=clamp(dot(ref,sun),.0,1.);
    float glint=pow(spec,442.)*1.92+pow(spec,101.)*.379+pow(spec,18.)*.156;
    glint+=smoothstep(.65,.96,b.r)*pow(clamp(dot(normalize(ref.xz),normalize(sun.xz)),0.,1.),71.)*.831;
    vec3 deep=vec3(.016,.252,.311);
    vec3 mid=vec3(.016,.688,.682);
    vec3 coast=vec3(.393,.833,.746);
    vec3 base=mix(coast,mid,smoothstep(.24,5.8,depth+c.b*2.));
    base=mix(base,deep,smoothstep(3.,18.5,depth+(c.b-.45)*9.));
    float caustic=pow(1.-abs(b.b-a.b),13.)*.095;
    base+=vec3(.8,1.,.95)*(caustic*(1.-smoothstep(.0,7.,depth))+.097*(b.b+c.b-1.));
    vec3 color=mix(base,mix(vec3(.22,.613,.8),horizon,.41),sky*.47);
    color=mix(color,vec3(.94,.998,.956),clamp(foam*(a.b+.45)+smoothstep(.83,.99,a.b)*.19,0.,.92));
    color*=mix(vec3(.27,.39,.55),vec3(1.),day);
    color+=mix(vec3(.57,.72,.99),vec3(1.,.89,.63),day)*glint;
    color=mix(color,horizon,smoothstep(460.,1690.,range));
    gl_FragColor=vec4(color,1.);
  }`;
export class Ocean {
  private sky: T.Mesh;
  private water: T.Mesh;
  private sun: T.DirectionalLight;
  private skyLight: T.HemisphereLight;
  private fog: T.FogExp2;
  private depth: T.DataTexture;
  readonly light = new T.Vector3(0.184, 0.208, -0.959).normalize();
  private horizon = new T.Color();
  private hull = new T.Vector4(0, 0, 0, 0);
  private uniforms: Record<string, T.IUniform>;
  daylight = 1;
  constructor(root: T.Scene, art: Art, simple: boolean) {
    const depth = (this.depth = new T.DataTexture(survey(), RES, RES, T.RedFormat, T.UnsignedByteType));
    depth.magFilter = depth.minFilter = T.LinearFilter;
    depth.needsUpdate = true;
    const uniforms = (this.uniforms = {
      phase: { value: 0 },
      hull: { value: this.hull },
      clock: { value: 0 },
      day: { value: 1 },
      warmth: { value: 0 },
      sun: { value: this.light },
      horizon: { value: this.horizon },
      depths: { value: depth },
      swell: { value: art.textures.swell },
      vista: { value: art.textures.sky },
    });
    const sky = new T.ShaderMaterial({
      uniforms,
      side: T.BackSide,
      depthWrite: false,
      vertexShader: `varying vec3 direction; void main(){direction=position;vec4 v=projectionMatrix*viewMatrix*vec4(cameraPosition+position,1.);gl_Position=v.xyww;}`,
      fragmentShader: heavens,
    });
    this.sky = new T.Mesh(new T.SphereGeometry(1, 40, 18), sky);
    this.sky.frustumCulled = false;
    this.sky.renderOrder = 500;
    const grid = new T.PlaneGeometry(2, 2, simple ? 68 : 124, simple ? 68 : 124).rotateX(-Math.PI / 2);
    const p = grid.attributes.position;
    const spread = (v: number) => v * 58 + Math.pow(v, 5) * 1850;
    for (let j = 0; j < p.count; j++) p.setXYZ(j, spread(p.getX(j)), 0, spread(p.getZ(j)));
    this.water = new T.Mesh(
      grid,
      new T.ShaderMaterial({ uniforms, vertexShader: waterV, fragmentShader: waterF }),
    );
    this.water.frustumCulled = false;
    this.water.renderOrder = 10;
    this.skyLight = new T.HemisphereLight(0xc2ddff, 0xcfac83, 1.97);
    const sun = (this.sun = new T.DirectionalLight(0xffe7c0, 3.25));
    sun.shadow.mapSize.set(1536, 1536);
    sun.shadow.bias = -0.00046;
    sun.shadow.normalBias = 0.036;
    Object.assign(sun.shadow.camera, { left: -40, right: 40, bottom: -40, top: 40, near: 0.5, far: 166 });
    sun.shadow.camera.updateProjectionMatrix();
    root.add(this.sun, this.sun.target, this.skyLight, this.water, this.sky);
    root.fog = this.fog = new T.FogExp2(0xfadcb0, 0.00164);
  }
  lightMode(shadows: boolean, high: boolean) {
    this.sun.castShadow = shadows;
    if (shadows) {
      const d = high ? 2048 : 1536;
      if (this.sun.shadow.mapSize.x !== d) {
        this.sun.shadow.mapSize.set(d, d);
        this.sun.shadow.map?.dispose();
        this.sun.shadow.map = null;
      }
    }
  }
  wake(x: number, z: number, yaw: number, width: number) {
    this.hull.set(x, z, yaw, width);
  }
  update(hours: number, time: number, x: number, y: number, z: number) {
    const day = (this.daylight = clamp(ease(5, 7.1, hours) * (1 - ease(17.75, 19.7, hours))));
    const warm = clamp(1 - ease(0.1, 2.75, Math.min(Math.abs(hours - 18.35), Math.abs(hours - 6.31))));
    const progress = ((hours + 16.34) % 24) / 24;
    const phase = progress * 6.2831853;
    const altitude = 0.218 + Math.max(0, Math.cos((hours - 12) * 0.349)) * 0.426;
    this.uniforms.phase.value = phase;
    this.light.set(Math.sin(0.194 + phase), altitude, -Math.cos(0.194 + phase)).normalize();
    this.uniforms.day.value = day;
    this.uniforms.warmth.value = warm;
    this.uniforms.clock.value = time;
    this.horizon.setRGB(
      0.106 + 0.642 * day,
      0.231 + 0.57 * day - warm * 0.089,
      0.318 + 0.465 * day - warm * 0.154,
    );
    this.fog.color.copy(this.horizon).convertSRGBToLinear();
    this.sun.color.setRGB(
      0.42 + 0.58 * day,
      0.582 + 0.252 * day - 0.204 * warm,
      0.89 - 0.284 * day - 0.193 * warm,
    );
    this.sun.intensity = 0.783 + 4.265 * day;
    this.skyLight.intensity = 0.57 + day * 1.128;
    this.skyLight.color.setRGB(0.261 + 0.228 * day, 0.414 + 0.264 * day, 1.0);
    const ray = this.light;
    // Quantize the shadow camera so small steps do not shimmer on woven surfaces.
    const sx = Math.round(x * 12) / 12,
      sz = Math.round(z * 12) / 12;
    this.sun.position.set(sx + ray.x * 76, y + 33 + 41 * ray.y, sz + ray.z * 76);
    this.sun.target.position.set(sx, y, sz);
  }
  dispose() {
    this.sun.shadow.dispose();
    this.depth.dispose();
  }
}
