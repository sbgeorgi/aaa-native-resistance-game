import * as T from 'three'
import { glowTexture, type Assets } from './assets'
import { bare, daylight, dist, islands, rand, step } from './world'
import type { Simulation } from './simulation'

// Based on the channel strips in the Araya build. Sample the same height graph as foot movement.
export function watercourses(scene: T.Scene, a: Assets, clock: T.IUniform<number>, low: boolean) {
  const brightness = { value: 1 },
    glow = glowTexture()
  const flow = (hot: boolean) =>
    new T.ShaderMaterial({
      uniforms: {
        swell: { value: a.textures.sea },
        t: clock,
        day: brightness,
        ember: { value: hot ? 1 : 0 },
      },
      transparent: true,
      depthWrite: false,
      side: T.DoubleSide,
      vertexShader: `varying vec2 flow;varying float range;
 void main(){flow=vec2(uv.x,1.-uv.y);range=distance(position,cameraPosition);gl_Position=projectionMatrix*viewMatrix*vec4(position,1.);}`,
      fragmentShader: `varying vec2 flow;varying float range;uniform sampler2D swell;uniform float t;uniform float day;uniform float ember;
 void main(){float time=t*(1.-.87*ember);vec3 a=texture2D(swell,vec2(flow.x*.374,flow.y*1.41-time*.32)).rgb;
 vec3 b=texture2D(swell,vec2(flow.x*.81+a.g*.05,flow.y*3.29-time*.64)).rgb;
 float alpha=(.36+a.b*.32+b.b*.38)*(1.-smoothstep(.27,.53,abs(flow.x-.5)));
 vec3 ice=mix(vec3(.28,.67,.72),vec3(1.,.98,.89),a.b*.64+b.r*.57)*(.41+day*.59);
 vec3 lava=mix(vec3(.31,.09,.025),vec3(1.,.24,.03),b.b+a.b*.65);
 lava=mix(lava,vec3(1.,.71,.06),smoothstep(.88,1.,a.r));
 gl_FragColor=vec4(mix(ice,lava,ember),alpha*smoothstep(.0,.034,flow.y)*(1.-smoothstep(.88,1.,flow.y))*(1.-smoothstep(155.,640.,range)));
 }`,
    })
  const water = flow(false),
    lava = flow(true),
    mist = new T.SpriteMaterial({
      map: glow,
      color: 0xbeeee7,
      opacity: 0.57,
      blending: T.AdditiveBlending,
      depthWrite: false,
    })
  const channels: [number, number, number][] = [
    [1, 0.28, 4],
    [1, 0.36, 3],
    [2, -0.86, 3],
    [3, 0.75, 3],
    [5, -0.06, 3],
    [6, 1.4, 5],
    [6, 2.14, 4],
    [6, -1.11, 6],
    [6, -2.14, 4],
    [6, 0.83, 3],
    [8, 2.94, 5],
    [9, -2.72, 4],
    [14, -1.7, 6],
    [15, 0, 4],
    [16, -2, 7],
    [21, 0.42, 4],
    [24, -0.72, 6],
  ]
  const groups = channels.map(([i, theta, width], id) => {
    const site = islands[i],
      hot = i === 6,
      g = new T.PlaneGeometry(1, 1, low ? 4 : 8, low ? 80 : 144),
      pos = g.getAttribute('position'),
      uv = g.getAttribute('uv')
    const stream = new T.Mesh(g, hot ? lava : water),
      plume = new T.Sprite(mist),
      splash = step(site, theta, site.rz)
    const length = Math.min(site.rx, site.rz) * 0.87
    // Find a naturally steep stretch on the sampled cliff rather than placing a floating sheet.
    let plunge = 0, lip = step(site, theta, length * .57)
    if (!hot) for (let v = .31; v < .96; v += .028) {
      const top = step(site, theta, length * v), base = step(site, theta, length * v + 9)
      const h = bare(top, site), drop = h - bare(base, site)
      if (h > 10 && drop > plunge) { plunge = drop; lip = top }
    }
    for (let n = 0; n < pos.count; n++) {
      const v = 1 - uv.getY(n),
        u = uv.getX(n) - 0.5
      const center = step(site, theta, length * (hot ? 0.16 + 0.82 * v : 0.158 + 1.01 * v))
      const q = step(center, theta + Math.PI / 2, u * width * (0.7 + v * 0.92) + Math.sin(v * 10 + id) * 2.12)
      const h = bare(q, site)
      pos.setXYZ(n, q.x, h > 0.18 ? h + 0.26 : h + 0.083, q.z)
      if (h < 0.6 && h > 0) Object.assign(splash, q)
    }
    plume.position.set(splash.x, 0.91, splash.z)
    plume.scale.set(16, 8, 1)
    scene.add(stream)
    if (!hot) scene.add(plume)
    const curtain = new T.Group(), spray: T.Sprite[] = []
    const lipH = bare(lip, site)
    if (plunge > 3.8 && !hot) {
      const fan = new T.PlaneGeometry(1,1, low ? 3 : 9, low ? 13 : 30)
      const coords = fan.getAttribute('position'), tex = fan.getAttribute('uv')
      for (let k=0;k<coords.count;k++) {
        const u = tex.getX(k) - .5, v = 1-tex.getY(k)
        const p = step(step(lip,theta, v*v*9.8), theta + Math.PI*.5, u*width*(.75 + .86*v))
        coords.setXYZ(k,p.x,Math.max(bare(p,site)+.47, lipH-plunge*v*.91)+.13*Math.sin(u*14+v*5),p.z)
      }
      const falls = new T.Mesh(fan, water); falls.renderOrder=7; curtain.add(falls)
      for (let k=0; k<(low?3:7); k++) { const m = new T.Sprite(mist.clone()); spray.push(m); curtain.add(m) }
      scene.add(curtain)
    }
    return { stream, plume, site, id, hot, curtain, spray, theta, lip, lipH, plunge, width }
  })
  // A tall column of ash visible above the caldera from the sea.
  const ash = new T.Group(),
    ember = new T.Sprite(
      new T.SpriteMaterial({
        map: glow,
        color: 0xff5b24,
        blending: T.AdditiveBlending,
        transparent: true,
        opacity: 0.64,
        depthWrite: false,
      }),
    )
  const center = islands[6],
    summit = bare(center, center)
  ash.position.set(center.x, summit + 24, center.z)
  scene.add(ash)
  ember.scale.setScalar(121)
  ash.add(ember)
  for (let k = 0; k < 24; k++) {
    const material = new T.SpriteMaterial({
      map: glow,
      color: k < 4 ? 0x984532 : 0x443e3c,
      depthWrite: false,
      transparent: true,
      opacity: 0.49,
    })
    ash.add(new T.Sprite(material))
  }
  const fish = new T.Group()
  scene.add(fish)
  const rng = rand(42112),
    fishMats = [0xe4bb47, 0x43d0cf, 0xc6eddc, 0xe47749].map((color) => new T.MeshLambertMaterial({ color })),
    shape = new T.SphereGeometry(1, 7, 5),
    tail = new T.ConeGeometry(0.083, 0.19, 4).rotateZ(Math.PI * 0.5)
  for (let n = 0; n < 26; n++) {
    const m = fishMats[n % 4],
      b = new T.Mesh(shape, m)
    b.scale.set(0.18, 0.078, 0.041)
    const fin = new T.Mesh(tail, m)
    fin.position.x = -0.17
    const f = new T.Group()
    f.add(b, fin)
    f.scale.setScalar(0.69 + rng() * 1.23)
    fish.add(f)
  }
  const anchor = new T.Vector3(-5000, 0, 0)
  return (s: Simulation) => {
    const t = s.time,
      j = s.j
    brightness.value = daylight(j.hour)
    for (const { stream, plume, site, id, hot, curtain, spray, theta, lip, lipH, plunge, width } of groups) {
      stream.visible = dist(site, j) < site.rx + 355
      curtain.visible = stream.visible && dist(lip, j) < (low?132:215)
      if (curtain.visible) for (let k=0;k<spray.length;k++) {
        const age = ((t*.76 + k/spray.length) % 1), side = Math.sin(k*2.31+t*1.4)*age*width
        const p = step(step(lip, theta, 7 + age*10), theta+Math.PI*.5,side)
        const m = spray[k]
        m.position.set(p.x, Math.max(lipH-plunge, bare(p, site)) + 1.1 + age*4.2, p.z)
        m.scale.setScalar(2 + 11*age)
        ;(m.material as T.SpriteMaterial).opacity = .47*(1-age)
      }
      if (!stream.visible || hot) continue
      plume.scale.x = 12 + Math.cos(t * 1.63 + id) * 2.3
      plume.visible = dist(site, j) < site.rx + 223
    }
    ash.visible = dist(center, j) < 794
    if (ash.visible)
      for (let i = 1; i < ash.children.length; i++) {
        const f = (i / 24 + t * 0.019) % 1,
          p = ash.children[i] as T.Sprite
        p.position.set(
          29 * f * f + Math.sin(16 * i + t * 0.17) * 12 * f,
          148 * f,
          Math.cos(i + t * 0.12) * 20 * f,
        )
        p.material.opacity = 0.82 * (1 - f)
        p.scale.setScalar(57 + f * 104)
      }
    fish.visible = s.diving && low
    if (fish.visible) {
      if (Math.hypot(j.x - anchor.x, j.z - anchor.z) > 20)
        anchor.set(j.x + Math.sin(j.yaw) * 6, -4, j.z - Math.cos(j.yaw) * 6)
      fish.position.copy(anchor)
      fish.children.forEach((f, k) => {
        const ph = t * 0.31 + Math.cos(k) * 0.48 + k * 0.09
        f.position.set(
          Math.sin(ph) * 4,
          Math.cos(ph * 1.43 + k) * 1.12,
          Math.cos(ph) * 2.16 + Math.sin(k * 3.11),
        )
        f.rotation.y = ph + Math.sin(k + t * 14) * 0.17
      })
    }
  }
}
