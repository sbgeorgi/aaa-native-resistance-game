'use client'

import { Download, Search } from 'lucide-react'
import Image from 'next/image'
import { useEffect, useRef, useState } from 'react'
import type { Group, Object3D } from 'three'

const habitats = { coast: 'Saltwater Coast', rainforest: 'Tropical Rainforest', cloud: 'Cloud Forest', dry: 'Dry Forest' }
type Habitat = keyof typeof habitats
type Species = { id: string; name: string; scientific: string; biome: Habitat; form: string; height: number; leaf: string; accent: string; models: string[] }
type Catalog = { generator: string; variants: number; species: Species[] }
const plates = new Set(['red-mangrove','orange-heliconia','white-nun-orchid','red-frangipani'])

function Specimen({ path, slug, label }: { path: string; slug: string; label: string }) {
  const root = useRef<HTMLDivElement>(null)
  const [loaded, setLoaded] = useState(false)
  const [unavailable, setUnavailable] = useState(false)
  useEffect(() => {
    const host = root.current
    if (!host) return
    let alive = true
    let cleanup: (() => void) | undefined
    async function init(element: HTMLDivElement) {
      const [T, { GLTFLoader }, { MeshoptDecoder }] = await Promise.all([import('three'), import('three/addons/loaders/GLTFLoader.js'), import('three/addons/libs/meshopt_decoder.module.js')])
      if (!alive) return
      const scene = new T.Scene(), eye = new T.PerspectiveCamera(33, 1, .03, 50)
      const gl = new T.WebGLRenderer({ alpha: true, antialias: true, powerPreference: 'low-power' })
      gl.setPixelRatio(Math.min(devicePixelRatio, 2))
      gl.toneMapping = T.ACESFilmicToneMapping
      gl.toneMappingExposure = 1.12
      const daylight = new T.DirectionalLight(0xffe2b9, 3.1), rim = new T.DirectionalLight(0xb4f0df, 2.3)
      daylight.position.set(4, 6, 5); rim.position.set(-4, 3, -3)
      scene.add(daylight, rim, new T.HemisphereLight(0xc6e6d6, 0x575243, 2.8))
      gl.domElement.setAttribute('aria-label', `Rotating 3D model of ${label}`)
      element.appendChild(gl.domElement)
      let frame = 0, object: Group | undefined, dragging = false, prev = 0
      const controller = new AbortController()
      const options = { signal: controller.signal }
      const resize = new ResizeObserver(() => {
        eye.aspect = Math.max(1, element.clientWidth) / Math.max(1, element.clientHeight)
        eye.updateProjectionMatrix()
        gl.setSize(element.clientWidth, element.clientHeight, false)
      })
      resize.observe(element)
      gl.domElement.addEventListener('pointerdown', (event) => { gl.domElement.setPointerCapture(event.pointerId); dragging = true; prev = event.clientX }, options)
      gl.domElement.addEventListener('pointermove', (event) => { if (dragging && object) object.rotation.y += (event.clientX - prev) * .012; prev = event.clientX }, options)
      gl.domElement.addEventListener('lostpointercapture', () => { dragging = false }, options)
      const dispose = (model: Object3D) => model.traverse((item) => { if (item instanceof T.Mesh) { item.geometry.dispose(); for (const mat of Array.isArray(item.material) ? item.material : [item.material]) mat.dispose() } })
      cleanup = () => { cancelAnimationFrame(frame); resize.disconnect(); controller.abort(); if (object) dispose(object); gl.dispose(); gl.forceContextLoss(); gl.domElement.remove() }
      const { scene: model } = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync(`/flora/${path}`)
      if (!alive) { dispose(model); return }
      const box = new T.Box3().setFromObject(model), size = box.getSize(new T.Vector3()), center = box.getCenter(new T.Vector3())
      const span = 1.71 / Math.max(size.y, Math.max(size.x, size.z) * .89, .2)
      model.scale.setScalar(span); model.position.copy(center).multiplyScalar(-span)
      object = new T.Group(); object.add(model); scene.add(object)
      eye.position.set(0, .73, 3.7); eye.lookAt(0, 0, 0)
      const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches
      let last = 0
      const draw = (now: number) => {
        if (last && !dragging && !reduce && object) object.rotation.y += Math.min(40, now-last) * .00036
        last = now; gl.render(scene, eye); frame = requestAnimationFrame(draw)
      }
      frame = requestAnimationFrame(draw); setLoaded(true)
    }
    init(host).catch(() => { cleanup?.(); cleanup = undefined; if (alive) setUnavailable(true) })
    return () => { alive = false; cleanup?.() }
  }, [path, label])
  return <div className="lab-spec-art" ref={root}>
    {!loaded && plates.has(slug) && <Image src={`/flora/plates/${slug}.png`} alt="" fill sizes="400px" unoptimized />}
    <span className="lab-spec-overlay">{unavailable ? '3D preview unavailable · GLB available' : loaded ? 'Drag to rotate' : 'Loading Blender specimen…'}</span>
  </div>
}

export function FloraExplorer({ initial }: { initial: string }) {
  const [catalog, setCatalog] = useState<Catalog | null>(null)
  const [error, setError] = useState(false)
  const [revision, retry] = useState(0)
  const [selected, select] = useState(initial)
  const [filter, setFilter] = useState<Habitat | 'all'>('all')
  const [query, search] = useState('')
  const [variation, vary] = useState(0)
  useEffect(() => {
    const abort = new AbortController()
    fetch('/flora/catalog.json', { signal: abort.signal }).then((res) => { if (!res.ok) throw new Error('Catalog missing'); return res.json() as Promise<Catalog> })
      .then((result) => { if (!abort.signal.aborted) { setCatalog(result); setError(false) } }).catch(() => { if (!abort.signal.aborted) setError(true) })
    return () => abort.abort()
  }, [revision])
  const term = query.trim().toLocaleLowerCase()
  const plants = catalog?.species.filter((s) => (filter === 'all' || s.biome === filter) && (!term || `${s.name} ${s.scientific} ${s.form}`.toLocaleLowerCase().includes(term))) ?? []
  const species = plants.find((s) => s.id === selected) ?? plants[0]
  const model = species?.models[variation]
  return <section className="lab-explorer">
    <span className="lab-eyebrow"><i />ASSET LIBRARY</span><h2>The Flora Forge</h2>
    <p>{catalog ? `${catalog.species.length} species · ${catalog.species.reduce((count, p) => count + p.models.length, 0)} specimens · ${catalog.generator}` : 'Central American vegetation collection'}</p>
    {error ? <div className="lab-flora-empty">The catalog could not be loaded. <button className="lab-text-link" onClick={() => { setError(false); retry(revision + 1) }}>Try again</button></div> : !catalog ? <div className="lab-flora-empty" role="status">Loading catalog…</div> :
      <div className="lab-flora-layout">
        <div className="lab-flora-find">
          <label className="lab-search"><Search size={15} /><input type="search" aria-label="Search flora" placeholder="Search name or species…" value={query} onChange={(e) => { search(e.target.value); vary(0) }} /></label>
          <div className="lab-flora-filter"><select aria-label="Filter by habitat" value={filter} onChange={(e) => { setFilter(e.target.value as Habitat | 'all'); vary(0) }}><option value="all">All habitats</option>{Object.entries(habitats).map(([key, name]) => <option key={key} value={key}>{name}</option>)}</select><span role="status">{plants.length} results</span></div>
          <div className="lab-flora-list" aria-label="Species">
            {plants.length ? plants.map((s) => <button key={s.id} type="button" className={species?.id === s.id ? 'selected' : ''} aria-pressed={species?.id === s.id} onClick={() => { select(s.id); vary(0) }}><i style={{ background: `linear-gradient(${s.leaf}, ${s.accent})` }} /><span><strong>{s.name}</strong><em>{s.scientific}</em></span></button>) : <p className="lab-flora-empty">No matching plants. Try another name or habitat.</p>}
          </div>
        </div>
        <div className="lab-flora-spec">
          {species && model ? <>
            <Specimen key={model} path={model} slug={species.id} label={species.name} />
            <div className="lab-spec-info"><span className="lab-eyebrow"><i />{habitats[species.biome]}</span><h3>{species.name}</h3><em>{species.scientific}</em>
              <p>Nominal growth height {species.height} m · {species.form} morphology</p>
              <div className="lab-spec-meta"><div className="lab-variants" aria-label="Growth variants">{species.models.map((_, i) => <button type="button" key={i} className={i === variation ? 'selected' : ''} aria-label={`Variant ${i+1}`} aria-pressed={i === variation} onClick={() => vary(i)}>{String(i+1).padStart(2, '0')}</button>)}</div><a className="lab-text-link" download href={`/flora/${model}`}><Download size={14} />Download GLB</a></div>
            </div>
          </> : <p className="lab-flora-empty">Choose a specimen to inspect its 3D model.</p>}
        </div>
      </div>}
  </section>
}
