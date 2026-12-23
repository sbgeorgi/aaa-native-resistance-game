import * as T from 'three'
import { glowTexture, type Assets } from './assets'
import { moving } from './look'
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
 float foam=smoothstep(.51,.6,(a.b+b.b)*.5);
 float alpha=mix(.32+foam*.4,.36+a.b*.32+b.b*.38,ember)*(1.-smoothstep(.2,.5,abs(flow.x-.5)));
 // the sea map is read as data, its blue sits near .49: foam only above that, or the whole stream turns white
 vec3 ice=mix(vec3(.035,.2,.23),vec3(.62,.76,.74),foam)*(.41+day*.59);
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
    [1, 0.1, 4], // both pass beside the temple's approach, not across it
    [1, 0.62, 3],
    [2, -0.86, 3],
    [3, 0.75, 3],
    [5, 0.1, 3], // clear of the rift's ring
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
  const ashMatHot = new T.SpriteMaterial({
    map: glow,
    color: 0x984532,
    depthWrite: false,
    transparent: true,
    opacity: 0.49,
  })
  const ashMatSmoke = new T.SpriteMaterial({
    map: glow,
    color: 0x443e3c,
    depthWrite: false,
    transparent: true,
    opacity: 0.49,
  })
  for (let k = 0; k < 24; k++) {
    ash.add(new T.Sprite(k < 4 ? ashMatHot : ashMatSmoke))
  }
  const fishCount = 26
  const rng = rand(42112),
    fishPalette = [0xe4bb47, 0x43d0cf, 0xc6eddc, 0xe47749],
    fishMat = moving(new T.MeshLambertMaterial({ color: 0xffffff })),
    shape = new T.SphereGeometry(1, 7, 5),
    tail = new T.ConeGeometry(0.083, 0.19, 4).rotateZ(Math.PI * 0.5)
  const fishBodies = new T.InstancedMesh(shape, fishMat, fishCount),
    fishTails = new T.InstancedMesh(tail, fishMat, fishCount)
  fishBodies.frustumCulled = fishTails.frustumCulled = false
  fishBodies.visible = fishTails.visible = false
  fishBodies.instanceMatrix.setUsage(T.DynamicDrawUsage)
  fishTails.instanceMatrix.setUsage(T.DynamicDrawUsage)
  const fishScales: number[] = []
  const fishCol = new T.Color()
  for (let n = 0; n < fishCount; n++) {
    fishCol.setHex(fishPalette[n % 4])
    fishBodies.setColorAt(n, fishCol)
    fishTails.setColorAt(n, fishCol)
    fishScales.push(0.69 + rng() * 1.23)
  }
  if (fishBodies.instanceColor) fishBodies.instanceColor.needsUpdate = true
  if (fishTails.instanceColor) fishTails.instanceColor.needsUpdate = true
  scene.add(fishBodies, fishTails)
  const fishObj = new T.Object3D()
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
    fishBodies.visible = fishTails.visible = s.diving && low
    if (fishBodies.visible) {
      if (Math.hypot(j.x - anchor.x, j.z - anchor.z) > 20)
        anchor.set(j.x + Math.sin(j.yaw) * 6, -4, j.z - Math.cos(j.yaw) * 6)
      for (let k = 0; k < fishCount; k++) {
        const ph = t * 0.31 + Math.cos(k) * 0.48 + k * 0.09
        const sc = fishScales[k]
        const fx = anchor.x + Math.sin(ph) * 4,
          fy = anchor.y + Math.cos(ph * 1.43 + k) * 1.12,
          fz = anchor.z + Math.cos(ph) * 2.16 + Math.sin(k * 3.11)
        const ry = ph + Math.sin(k + t * 14) * 0.17
        fishObj.position.set(fx, fy, fz)
        fishObj.rotation.set(0, ry, 0)
        fishObj.scale.set(0.18 * sc, 0.078 * sc, 0.041 * sc)
        fishObj.updateMatrix()
        fishBodies.setMatrixAt(k, fishObj.matrix)
        fishObj.position.set(fx - Math.cos(ry) * 0.17 * sc, fy, fz + Math.sin(ry) * 0.17 * sc)
        fishObj.scale.setScalar(sc)
        fishObj.updateMatrix()
        fishTails.setMatrixAt(k, fishObj.matrix)
      }
      fishBodies.instanceMatrix.needsUpdate = fishTails.instanceMatrix.needsUpdate = true
    }
  }
}
