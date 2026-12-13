import * as T from 'three'
import type { Textures } from './assets'
import { rand, tau } from './world'

const skyFragment = `
  uniform sampler2D uSky; uniform sampler2D morning;
  uniform float clock; uniform vec4 skyLight; uniform vec3 tint; uniform float wind;
  varying vec3 dir;
  void main() {
    vec3 d = normalize(dir);
    float angle = atan(d.x,-d.z);
    float u = angle / 6.283185 + .185 + sin(clock*.012)*.006;
    float v = .5 + asin(clamp(d.y,-1.,1.)) / 3.141593;
    vec3 sky = texture2D(uSky,vec2(u,v)).rgb;
    float facing = max(0.,dot(d,normalize(skyLight.xyz)));
    
    float luminance=skyLight.w;
    float sunset=clamp(1.-skyLight.y*1.6,0.,1.);
    vec3 noon=sky*vec3(.64,.96,1.24);
    float offset = atan(skyLight.x,-skyLight.z)/6.283185;
    vec3 dawn = texture2D(morning,vec2(angle/6.283185+.5-offset,.50+.266*asin(max(0.,d.y)))).rgb;
    sky=mix(noon,dawn,clamp(sunset*1.54,0.,1.));
    sky*=1.-min(1.,wind*.22-.22)*.84;
    float mist=pow(clamp(1.-d.y*4.85,0.,1.),2.5);
    sky=mix(sky,tint,mist*.63);
    sky += vec3(1.,.64,.253)*(.075*pow(facing,27.)+.115*pow(facing,70.)+.75*pow(facing,640.)+8.*pow(facing,5800.));
    vec2 st = floor(vec2(u*2060.,v*1250.));
    float star = fract(sin(dot(st,vec2(12.9898,4.1414))) * 43758.5453);
    vec3 night=vec3(.007,.021,.04)+vec3(.065,.12,.19)*sky*.34;
    night += .86*smoothstep(.998,.99998,star)*smoothstep(0.,.46,d.y)+vec3(.27,.64,.99)*(.22*pow(facing,112.)+1.7*pow(facing,3300.));
    sky=mix(night,sky,luminance);
 
    gl_FragColor = vec4(sky,1.);
    #include <colorspace_fragment>
  }
`

const oceanFragment = `
  uniform sampler2D uSky; uniform sampler2D morning;
  uniform sampler2D uSea;
  uniform sampler2D uDepth;
  uniform vec4 uKeels[4];
  uniform float clock; uniform vec4 skyLight; uniform vec3 tint; uniform float wind;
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
    float long1=cos(uv.x*.071+uv.y*.021+t*.92);
    float long2=-sin(uv.y*.097-uv.x*.016+t*1.17);
    float long3=cos(uv.x*.032-uv.y*.042+t*.71);
    vec2 swell = wind*(vec2(.071,.021)*.168*long1+vec2(-.016,.097)*.106*long2+vec2(.032,-.042)*.105*long3);
    vec2 slope = (a.rg+b.gr+c.rg-1.5)*vec2(.32,.55)-3.4*swell;
    vec3 normal=normalize(vec3(slope.x,1.,slope.y));
    // Looking up from below: a bright refracted window, darker at grazing angles.
    if (!gl_FrontFacing) {
      float angle=clamp(dot(normal,-view),0.,1.);
      float window=smoothstep(.57,.88,angle+(c.g-.5)*.18);
      float web=pow(1.-abs(clamp((a.r-b.g)*3.1,-1.,1.)),4.);
      float gleam=pow(max(0.,dot(normal,normalize(skyLight.xyz))),11.);
      vec3 interior=mix(vec3(.017,.218,.247),vec3(.36,.69,.67),window)*(.62+.38*c.b);
      interior+=vec3(.47,.74,.7)*(.13+.19*window)*web+vec3(.26,.54,.5)*gleam*.22;
      interior=mix(interior,vec3(.0081,.0742,.1047),1.-exp(-distanceToEye*.069));
      gl_FragColor=vec4(interior*(.33+.67*skyLight.w),1.);
      #include <colorspace_fragment>
      return;
    }
    float d=(texture2D(uDepth,(uv+vec2(1400.5)+slope*.41)/2800.).r-.8)*-10.;
    vec3 sun = normalize(skyLight.xyz);
    float fresnel = pow(1.-max(.0,dot(normal,view)),4.);
    float wobble = a.b+b.b-1.;
    vec3 lagoon = mix(vec3(.597,.768,.575),vec3(.022,.59,.525),smoothstep(-.18,1.5,d+wobble*.52));
    vec3 depth = mix(lagoon,vec3(.002,.246,.306),smoothstep(1.13,5.,d+c.b*1.13));
    depth = mix(depth,vec3(.0018,.085,.119),smoothstep(3.5,8.8,d));
    float shafts=pow(max(0.,1.-abs(wobble)*5.),3.)*max(0.,1.-d*.26);
    vec3 color=depth*(.894+.76*wobble+.16*c.b)+.153*shafts;
    color = mix(color,vec3(.157,.532,.694),.52*fresnel);
    vec3 reflection=reflect(-view,normal);
    vec2 reflectedSky = vec2(atan(reflection.x,-reflection.z)/6.283185+.185, .5+asin(clamp(reflection.y,0.,1.))/3.141593);
    vec3 reflected=texture2D(uSky,reflectedSky).rgb;
    vec2 sunRef=vec2(atan(reflection.x,-reflection.z)/6.283185+.5-atan(sun.x,-sun.z)/6.283185,reflectedSky.y);
    reflected=mix(reflected,texture2D(morning,sunRef).rgb,clamp(1.5-skyLight.y*2.,0.,1.));
    color = mix(color,reflected,.055+.43*fresnel);
    float facing = max(0.,dot(reflection,sun));
    float spark = pow(facing,324.)+pow(facing,925.)*3.;
    color += vec3(1.,.734,.412)*(2.43*spark+.182*pow(facing,18.));
    color += vec3(.019,.037,.053)*pow(max(.0,1.-view.y),5.);
    float surf = d + wobble*.21 + c.b*.23;
    float wave = sin(surf*10.5 + t*2.1 + .64*sin(uv.x*.93));
    float foam = (1.-smoothstep(-.067,.354,surf + .09*wave))*.95;
    foam += (1.-smoothstep(.0,1.85,surf))*smoothstep(.58,1.21,wave+wobble*2.9);
    float crest=smoothstep(.36,.99,vSurface.y)*smoothstep(.51,.95,wobble*.49+c.b*.69);
    foam += crest * clamp((wind-1.)*.37,0.,1.);
    color = mix(color,vec3(.88,.979,.965),clamp(foam,0.,1.));
    // Sun occlusion from hulls and a widening V of aerated water behind each keel.
    for(int i=0;i<4;i++) {
      vec4 boat=uKeels[i];
      vec2 rel=uv-boat.xy;
      if(dot(rel,rel)>3700.) continue;
      float m=i==3 && boat.w>=0. ? .34 : 1.;
      float cs=cos(boat.z), sn=sin(boat.z);
      vec2 along=vec2(dot(rel,vec2(cs,sn)),dot(rel,vec2(-sn,cs)))/m;
      float wakeNoise=.34*c.b+.11*a.b+.16*b.b+.7*(a.g-c.g);
      float hull=length(along/vec2(3.85,11.6));
      float shadow=length((along+vec2(cs*3.2,sn*-3.2))/vec2(6.2,12.9));
      color=mix(color,vec3(.005,.047,.063),.8*(1.-smoothstep(.48,1.55,shadow+wobble*.46)));
      float churn=1.-smoothstep(.05,.36,abs(hull-.95+wobble*.22));
      float sail=clamp(abs(boat.w)*.124,0.,1.);
      float spread=abs(along.x)-max(0.,along.y+8.)*.289-1.93;
      float ripple=1.-smoothstep(.04,1.44+along.y*.05,abs(spread+wobble*4.12));
      float froth=smoothstep(-9.,2.,along.y)*(1.-smoothstep(7.,35.,along.y));
      float bubbles=churn*(.26+.72*sail)+ripple*sail*froth;
      color=mix(color,vec3(.804,.948,.986),clamp(bubbles*(wakeNoise*2.95-.58),0.,1.));
    }
    float haze=1.-exp(-distanceToEye*distanceToEye*.0000043);
    color=mix(color,tint,haze*.76);color=mix(color*vec3(.035,.12,.185)+.04*spark,color,skyLight.w);color*=1.-(wind-1.)*.138;
    gl_FragColor=vec4(color,1.);
    #include <colorspace_fragment>
  }
`

export function makeOcean(
  textures: Textures,
  depth: T.Texture,
  clock: T.IUniform<number>,
  keels: T.Vector4[],
  skyLight: T.IUniform<T.Vector4>,
  tint: T.IUniform<T.Color>,
  wind: T.IUniform<number>,
  compact = false,
) {
  const sky = new T.Mesh(
    new T.SphereGeometry(1130, 48, 28),
    new T.ShaderMaterial({
      uniforms: {
        uSky: { value: textures.sky },
        morning: { value: textures.dawn },
        skyLight,
        tint,
        wind,
        clock,
      },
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
  const steps = compact ? 64 : 180
  const geo = new T.PlaneGeometry(2500, 2500, steps, steps).rotateX(-Math.PI / 2)
  const surface = new T.Mesh(
    geo,
    new T.ShaderMaterial({
      uniforms: {
        uDepth: { value: depth },
        uSea: { value: textures.sea },
        uSky: { value: textures.sky },
        morning: { value: textures.dawn },
        skyLight,
        tint,
        wind,
        uKeels: { value: keels },
        clock,
      },
      vertexShader: `
      uniform float clock; uniform vec4 skyLight; uniform vec3 tint; uniform float wind;
      varying vec3 vSurface;
      void main() {
        vec3 pos=position; pos.xz *= pow(max(abs(pos.x),abs(pos.z)) / 1250.,1.18); pos.xz+=cameraPosition.xz;
        pos.y += wind*(sin(pos.x*.071+pos.z*.021+clock*.92)*.168 + cos(pos.z*.097-pos.x*.016+clock*1.17)*.106 + sin(pos.x*.032-pos.z*.042+clock*.71)*.105);
        pos.y += (wind-1.)*.095*sin(pos.x*.044+pos.z*.029+clock*.61);
        vSurface = pos;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(pos,1.);
      }`,
      side: T.DoubleSide,
      fragmentShader: oceanFragment,
    }),
  )
  surface.frustumCulled = false
  surface.renderOrder = 5
  return [surface, sky] as const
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
  const mesh = new T.InstancedMesh(wings, material, 22)
  mesh.frustumCulled = false
  scene.add(mesh)
  const transform = new T.Object3D()
  const list = Array.from({ length: 22 }, () => {
    const angle = rng() * tau
    return { angle, d: rng() * 33 + 18, speed: rng() * 0.14 + 0.093, y: rng() * 29 + 11 }
  })
  return (t: number, x: number, z: number) => {
    for (const [i, bird] of list.entries()) {
      const a = bird.angle + bird.speed * t
      transform.position.set(x + bird.d * Math.cos(a), bird.y + Math.sin(2 * a) * 2, z + bird.d * Math.sin(a))
      transform.rotation.y = -a
      transform.rotation.z = 0.3 * Math.sin(a)
      transform.scale.y = 0.67 + Math.sin(6 * t + bird.angle) * 0.84
      transform.updateMatrix()
      mesh.setMatrixAt(i, transform.matrix)
    }
    mesh.instanceMatrix.needsUpdate = true
  }
}
