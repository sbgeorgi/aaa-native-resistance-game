import * as T from 'three';
import { angle, dist, places, step, type Point } from './archipelago';
import { dotTexture, type Art, type Loadout } from './art';

// Water conforms to the same displaced triangle grid as the mountain. Paths
// are rebuilt only when a level-of-detail transition changes the underlying rock.
export class Cascades {
  private falls: { id: number; stream: T.Mesh; mist: T.Sprite }[] = [];
  private time = { value: 0 };
  private daylight = { value: 1 };
  private last: Point = { x: 9000, z: 9000 };
  private level: Loadout = 'balanced';
  constructor(
    scene: T.Scene,
    art: Art,
    private top: (x: number, z: number) => number,
  ) {
    const water = new T.ShaderMaterial({
      uniforms: { swell: { value: art.textures.swell }, t: this.time, day: this.daylight },
      transparent: true,
      depthWrite: false,
      side: T.DoubleSide,
      vertexShader: `varying vec2 flow;varying float range;
        void main(){flow=vec2(uv.x,1.-uv.y);range=distance(position,cameraPosition);gl_Position=projectionMatrix*viewMatrix*vec4(position,1.);}`,
      fragmentShader: `varying vec2 flow;varying float range;uniform sampler2D swell;uniform float t;uniform float day;
        void main(){
          vec3 a=texture2D(swell,vec2(flow.x*.374,flow.y*1.41-t*.32)).rgb;
          vec3 b=texture2D(swell,vec2(flow.x*.81+a.g*.05,flow.y*3.29-t*.64)).rgb;
          float alpha=(.27+a.b*.32+b.b*.38)*(1.-smoothstep(.25,.53,abs(flow.x-.5)));
          vec3 ice=mix(vec3(.378,.729,.722),vec3(1.,.99,.9),a.b*.714+b.r*.666);
          gl_FragColor=vec4(ice*(.38+day*.63),alpha*smoothstep(.0,.071,flow.y)*(1.-smoothstep(.79,1.,flow.y))*(1.-smoothstep(260.,830.,range)));
        }`,
    });
    const mist = new T.SpriteMaterial({
      map: dotTexture(),
      color: 0xdefff9,
      blending: T.AdditiveBlending,
      depthWrite: false,
      opacity: 0.57,
    });
    for (const id of [9, 11, 12, 14, 15, 16, 17, 19, 22, 25]) {
      const stream = new T.Mesh(new T.PlaneGeometry(1, 1, 5, 47), water),
        puff = new T.Sprite(mist);
      stream.visible = false;
      puff.visible = false;
      scene.add(stream, puff);
      this.falls.push({ id, stream, mist: puff });
    }
  }
  animate(p: Point, time: number, brightness: number, level: Loadout) {
    this.time.value = time;
    this.daylight.value = brightness;
    if (this.level === level && dist(this.last, p) < 15) return;
    this.level = level;
    this.last = { x: p.x, z: p.z };
    for (const f of this.falls) {
      const a = places[f.id];
      const d = dist(a, p);
      const close = d < (level === 'low' ? 365 : 626);
      if (!close) {
        f.stream.visible = false;
        f.mist.visible = false;
        continue;
      }
      const home = places[0].harbor,
        dir = angle(a, home) + (f.id === 9 ? -0.286 : 0.13);
      const length = Math.min(a.rx, a.rz) * 1.06;
      const geo = f.stream.geometry,
        pos = geo.attributes.position,
        uv = geo.attributes.uv;
      let last = 0;
      for (let i = 0; i < pos.count; i++) {
        const v = 1 - uv.getY(i);
        const u = uv.getX(i) - 0.5;
        const center = step(a, dir, length * (0.181 + 0.824 * v));
        const q = step(center, dir + Math.PI / 2, u * (2.6 + v * 3.47) + Math.sin(v * 10) * 0.68);
        const h = this.top(q.x, q.z);
        if (h < 0.36 && !last) last = i;
        if (last && last === i) f.mist.position.set(q.x, 0.636, q.z);
        pos.setXYZ(i, q.x, Math.max(0.051, h + 0.233), q.z);
      }
      pos.needsUpdate = true;
      geo.computeBoundingSphere();
      f.stream.visible = true;
      f.mist.visible = !!last && d < 280;
      f.mist.scale.set(16, 7, 1);
    }
  }
}
