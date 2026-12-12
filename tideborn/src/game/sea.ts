import * as T from 'three'
import type { Textures } from './assets'
import { rand, tau } from './world'

const skyFragment = `
  uniform sampler2D uSky;
  uniform float clock;
  varying vec3 dir;
  void main() {
    vec3 d = normalize(dir);
    float angle = atan(d.x,-d.z);
    float u = angle / 6.283185 + .571 + sin(clock*.012)*.006;
    float v = clamp(asin(d.y)*1.31,.003,.996);
    vec3 sky = texture2D(uSky,vec2(u,v)).rgb;
    float facing = max(0.,dot(d,normalize(vec3(.49,.255,-.834))));
    sky = mix(vec3(.66,.812,.858),sky,smoothstep(-.011,.113,d.y));
    sky = mix(sky,vec3(.022,.192,.497),smoothstep(.674,1.,v));
    sky += vec3(.58,.279,.092)*pow(facing,26.) + vec3(.68,.499,.22)*pow(facing,364.);
    gl_FragColor = vec4(sky,1.);
    #include <colorspace_fragment>
  }
`

const oceanFragment = `
  uniform sampler2D uSea;
  uniform sampler2D uDepth;
  uniform vec4 uKeels[4];
  uniform float clock;
  varying vec3 vSurface;
  void main() {
    float t=clock;
    vec2 uv=vSurface.xz;
    vec3 eye=cameraPosition-vSurface;
    float distanceToEye=length(eye);
    vec3 view=eye/distanceToEye;
    vec3 a = texture2D(uSea,uv*vec2(.024,.053)+vec2(-.013,.013)*t,-1.).rgb;
    vec3 b = texture2D(uSea,uv.yx*vec2(.077,.126)-vec2(.025,.026)*t,-.6).rgb;
    vec3 c = texture2D(uSea,uv*vec2(.0062,.012)+vec2(.003,.006)*t,-.83).rgb;
    vec2 slope = (a.rg+b.gr+c.rg-1.5)*vec2(.39,.638);
    vec3 normal=normalize(vec3(slope.x,1.,slope.y));
    float d=(texture2D(uDepth,(uv+vec2(512.5)+slope*.41)/1024.).r-.8)*-10.;
    vec3 sun = normalize(vec3(.48,.26,-.834));
    float fresnel = pow(1.-max(.0,dot(normal,view)),4.);
    float wobble = a.b+b.b-1.;
    vec3 lagoon = mix(vec3(.597,.768,.575),vec3(.022,.59,.525),smoothstep(-.18,1.5,d+wobble*.52));
    vec3 depth = mix(lagoon,vec3(.002,.246,.306),smoothstep(1.13,5.,d+c.b*1.13));
    depth = mix(depth,vec3(.002,.073,.139),smoothstep(3.5,8.8,d));
    float shafts=pow(max(0.,1.-abs(wobble)*5.),3.)*max(0.,1.-d*.26);
    vec3 color=depth*(.894+.76*wobble+.16*c.b)+.153*shafts;
    color = mix(color,vec3(.157,.532,.694),.52*fresnel);
    vec3 reflection=reflect(-view,normal);
    float facing = max(0.,dot(reflection,sun));
    float spark = pow(facing,324.)+pow(facing,925.)*3.;
    color += vec3(1.,.734,.412)*(1.43*spark+.182*pow(facing,18.));
    color += vec3(.019,.037,.053)*pow(max(.0,1.-view.y),5.);
    float surf = d + wobble*.21 + c.b*.23;
    float wave = sin(surf*10.5 + t*2.1 + .64*sin(uv.x*.93));
    float foam = (1.-smoothstep(-.067,.354,surf + .09*wave))*.95;
    foam += (1.-smoothstep(.0,1.85,surf))*smoothstep(.58,1.21,wave+wobble*2.9);
    color = mix(color,vec3(.93,.982,.964),clamp(foam,0.,1.));
    // Sun occlusion from hulls and a widening V of aerated water behind each keel.
    for(int i=0;i<4;i++) {
      vec4 boat=uKeels[i];
      vec2 rel=uv-boat.xy;
      if(dot(rel,rel)>3700.) continue;
      float m=i==3?.34:1.;
      float cs=cos(boat.z), sn=sin(boat.z);
      vec2 along=vec2(dot(rel,vec2(cs,sn)),dot(rel,vec2(-sn,cs)))/m;
      float wakeNoise=.34*c.b+.11*a.b+.16*b.b+.7*(a.g-c.g);
      float hull=length(along/vec2(3.85,11.6));
      float shadow=length((along+vec2(cs*3.2,sn*-3.2))/vec2(6.2,12.9));
      color=mix(color,vec3(.005,.047,.063),.8*(1.-smoothstep(.48,1.55,shadow+wobble*.46)));
      float churn=1.-smoothstep(.05,.36,abs(hull-.95+wobble*.22));
      float sail=clamp(boat.w*.124,0.,1.);
      float spread=abs(along.x)-max(0.,along.y+8.)*.289-1.93;
      float ripple=1.-smoothstep(.04,1.44+along.y*.05,abs(spread+wobble*4.12));
      float froth=smoothstep(-9.,2.,along.y)*(1.-smoothstep(7.,35.,along.y));
      float bubbles=churn*(.26+.72*sail)+ripple*sail*froth;
      color=mix(color,vec3(.804,.948,.986),clamp(bubbles*(wakeNoise*2.95-.58),0.,1.));
    }
    float haze=1.-exp(-distanceToEye*distanceToEye*.000015);
    color = mix(color,vec3(.49,.67,.742),haze*.82);
    gl_FragColor=vec4(color,1.);
    #include <colorspace_fragment>
  }
`

export function makeOcean(textures: Textures, depth: T.Texture, clock: T.IUniform<number>, keels: T.Vector4[]) {
  const sky = new T.Mesh(
    new T.SphereGeometry(800, 48, 28),
    new T.ShaderMaterial({
      uniforms: { uSky: { value: textures.sky }, clock },
      side: T.BackSide,
      depthWrite: false,
      vertexShader: `
      varying vec3 dir;
      void main() {
        dir=position;
        gl_Position=projectionMatrix*viewMatrix*vec4(position+cameraPosition,1.);
      }`,
      fragmentShader: skyFragment,
    }),
  )
  sky.renderOrder = 10
  sky.frustumCulled = false
  const geo = new T.PlaneGeometry(2200, 2200, 56, 56).rotateX(-Math.PI / 2)
  const surface = new T.Mesh(
    geo,
    new T.ShaderMaterial({
      uniforms: { uDepth: { value: depth }, uSea: { value: textures.sea }, uKeels: { value: keels }, clock },
      vertexShader: `
      uniform float clock;
      varying vec3 vSurface;
      void main() {
        vec3 pos = position;
        pos.y += sin(pos.x*.14+clock*.72)*.068 + cos(pos.z*.39+clock)*.063;
        vSurface = pos;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(pos,1.);
      }`,
      fragmentShader: oceanFragment,
    }),
  )
  surface.renderOrder = 5
  return [surface, sky]
}

export function seabirds(scene: T.Scene) {
  const material = new T.MeshBasicMaterial({ color: 0x354750, side: T.DoubleSide })
  const rng = rand(118)
  const wings = new T.BufferGeometry()
  const offsets = [-1, 1].flatMap((s) => [
    0,
    0,
    0,
    0.45 * s,
    0.24,
    0.15,
    0.84 * s,
    0.14,
    0.05,
    0,
    0,
    0,
    0.48 * s,
    0.22,
    0.25,
    0.45 * s,
    0.24,
    0.15,
  ])
  wings.setAttribute('position', new T.Float32BufferAttribute(offsets, 3))
  const list = Array.from({ length: 22 }, () => {
    const mesh = new T.Mesh(wings, material)
    const angle = rng() * tau
    scene.add(mesh)
    return { mesh, angle, d: rng() * 33 + 18, speed: rng() * 0.14 + 0.093, y: rng() * 29 + 11 }
  })
  return (t: number, x: number, z: number) => {
    for (const bird of list) {
      const a = bird.angle + bird.speed * t
      bird.mesh.position.set(x + bird.d * Math.cos(a), bird.y + Math.sin(2 * a) * 2, z + bird.d * Math.sin(a))
      bird.mesh.rotation.y = -a
      bird.mesh.rotation.z = 0.3 * Math.sin(a)
      bird.mesh.scale.y = 0.67 + Math.sin(6 * t + bird.angle) * 0.84
    }
  }
}
