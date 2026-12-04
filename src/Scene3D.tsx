import { useEffect, useRef, useState } from 'react'
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { getWallSegments, type Project } from './engine'

interface Props { project: Project; selectedId?: string; onSelect?: (id: string) => void }

export default function Scene3D({ project, selectedId, onSelect }: Props) {
  const host = useRef<HTMLDivElement>(null)
  const sceneRef = useRef<THREE.Scene | null>(null)
  const dirty = useRef(true)
  const selection = useRef(selectedId)
  const select = useRef(onSelect)
  const view = useRef<{ projectId: string; position: THREE.Vector3; target: THREE.Vector3 } | null>(null)
  const [error, setError] = useState('')
  const [roofs, setRoofs] = useState(false)
  select.current = onSelect
  selection.current = selectedId

  useEffect(() => {
    dirty.current = true
    sceneRef.current?.traverse(object => {
      if (object instanceof THREE.Mesh && object.material instanceof THREE.MeshStandardMaterial && object.userData.selectable) object.material.emissive.set(object.userData.id === selectedId ? '#615438' : '#000000')
    })
  }, [selectedId])

  useEffect(() => {
    const element = host.current
    if (!element) return
    setError('')
    let renderer: THREE.WebGLRenderer | undefined
    let controls: OrbitControls | undefined
    let observer: ResizeObserver | undefined
    let frame = 0
    let destroyed = false
    const scene = new THREE.Scene()
    scene.background = new THREE.Color('#eeeae2')
    sceneRef.current = scene
    const camera = new THREE.PerspectiveCamera(42, 1, .05, 5000)
    const span = Math.max(project.plot.width, project.plot.depth, 4)
    const highest = Math.max(...project.levels.map(l => l.elevation), 0)
    const dispose = () => {
      destroyed = true
      cancelAnimationFrame(frame)
      observer?.disconnect()
      if (controls) view.current = { projectId: project.id, position: camera.position.clone(), target: controls.target.clone() }
      controls?.dispose()
      scene.traverse(object => {
        if (object instanceof THREE.Mesh || object instanceof THREE.LineSegments) {
          object.geometry.dispose()
          for (const material of Array.isArray(object.material) ? object.material : [object.material]) material.dispose()
        }
      })
      renderer?.dispose()
      renderer?.forceContextLoss()
      if (renderer?.domElement.parentNode === element) element.removeChild(renderer.domElement)
      if (sceneRef.current === scene) sceneRef.current = null
    }
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, powerPreference: 'low-power' })
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.8))
      renderer.outputColorSpace = THREE.SRGBColorSpace
      renderer.domElement.setAttribute('aria-label', 'Modelo arquitectónico 3D. Arrastra para girar; usa dos dedos o la rueda para acercar.')
      renderer.domElement.style.width = '100%'
      renderer.domElement.style.height = '100%'
      renderer.domElement.style.display = 'block'
      renderer.domElement.style.touchAction = 'none'
      element.appendChild(renderer.domElement)
      controls = new OrbitControls(camera, renderer.domElement)
      controls.enableDamping = true
      controls.dampingFactor = .09
      controls.maxPolarAngle = Math.PI / 2 - .025
      controls.minDistance = .7
      controls.maxDistance = span * 5
      controls.target.set(project.plot.width / 2, highest / 2, project.plot.depth / 2)
      camera.position.set(project.plot.width / 2 + span * .85, span * .95 + highest, project.plot.depth / 2 + span * 1.1)
      if (view.current?.projectId === project.id) { camera.position.copy(view.current.position); controls.target.copy(view.current.target) }
      controls.update()
      scene.add(new THREE.HemisphereLight('#fffdf2', '#6c706d', 2.2))
      const sun = new THREE.DirectionalLight('#ffffff', 2.7)
      sun.position.set(span, span * 1.8, span * .5)
      scene.add(sun)
      const mesh = (w: number, h: number, d: number, x: number, y: number, z: number, color: string, id?: string) => {
        if (![w, h, d, x, y, z].every(Number.isFinite) || w <= 0 || h <= 0 || d <= 0) return
        const material = new THREE.MeshStandardMaterial({ color, roughness: .85, metalness: 0 })
        const object = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material)
        object.position.set(x, y, z)
        if (id) { object.userData = { id, selectable: true }; if (id === selection.current) material.emissive.set('#615438') }
        scene.add(object)
        return object
      }
      mesh(project.plot.width, .12, project.plot.depth, project.plot.width / 2, -.1, project.plot.depth / 2, '#d5dacb')
      const grid = new THREE.GridHelper(span, Math.min(100, Math.max(4, Math.ceil(span))), '#adb7a2', '#c6cdbd')
      grid.position.set(project.plot.width / 2, -.035, project.plot.depth / 2)
      scene.add(grid)
      const elevation = (level: number) => project.levels.find(l => l.id === level)?.elevation ?? 0
      for (const room of project.rooms) {
        mesh(room.width, .06, room.depth, room.x + room.width / 2, elevation(room.level), room.y + room.depth / 2, room.color, room.id)
        if (roofs && !/acceso común abierto/i.test(room.name)) mesh(room.width, .12, room.depth, room.x + room.width / 2, elevation(room.level) + room.height + .06, room.y + room.depth / 2, '#b7b1a5', room.id)
      }
      for (const wall of getWallSegments(project)) mesh(Math.max(wall.thickness, Math.abs(wall.x2 - wall.x1)), wall.height, Math.max(wall.thickness, Math.abs(wall.y2 - wall.y1)), (wall.x1 + wall.x2) / 2, elevation(wall.level) + wall.bottom + wall.height / 2, (wall.y1 + wall.y2) / 2, '#f3efe5', wall.roomId)
      for (const furniture of project.furniture) {
        const object = mesh(furniture.width, furniture.height, furniture.depth, furniture.x + furniture.width / 2, elevation(furniture.level) + furniture.height / 2 + .03, furniture.y + furniture.depth / 2, furniture.color, furniture.id)
        if (object) object.rotation.y = -furniture.rotation * Math.PI / 180
      }
      const resize = () => {
        dirty.current = true
        if (!renderer || destroyed) return
        const width = Math.max(1, element.clientWidth), height = Math.max(1, element.clientHeight)
        renderer.setSize(width, height, false)
        camera.aspect = width / height
        camera.updateProjectionMatrix()
      }
      observer = new ResizeObserver(resize)
      observer.observe(element)
      resize()
      const raycaster = new THREE.Raycaster()
      let start: { x: number; y: number } | undefined
      const down = (event: PointerEvent) => { start = { x: event.clientX, y: event.clientY } }
      const up = (event: PointerEvent) => {
        if (!start || Math.hypot(start.x - event.clientX, start.y - event.clientY) > 5) return
        const rect = renderer!.domElement.getBoundingClientRect()
        raycaster.setFromCamera(new THREE.Vector2((event.clientX - rect.left) / rect.width * 2 - 1, -(event.clientY - rect.top) / rect.height * 2 + 1), camera)
        const hit = raycaster.intersectObjects(scene.children).find(hit => hit.object.userData.selectable)
        if (hit) select.current?.(String(hit.object.userData.id))
        start = undefined
      }
      const lost = (event: Event) => { event.preventDefault(); if (!destroyed) setError('Se perdió el contexto gráfico. Vuelve a 2D y abre 3D para reintentar.') }
      renderer.domElement.addEventListener('pointerdown', down)
      renderer.domElement.addEventListener('pointerup', up)
      renderer.domElement.addEventListener('webglcontextlost', lost)
      const animate = () => { if (destroyed) return; if (!document.hidden) { const changed = controls!.update(); if (changed || dirty.current) { renderer!.render(scene, camera); dirty.current = false } }; frame = requestAnimationFrame(animate) }
      animate()
      return () => {
        renderer?.domElement.removeEventListener('pointerdown', down)
        renderer?.domElement.removeEventListener('pointerup', up)
        renderer?.domElement.removeEventListener('webglcontextlost', lost)
        dispose()
      }
    } catch (cause) {
      dispose()
      setError(`No se pudo iniciar la vista 3D. Tu proyecto sigue disponible en 2D. ${cause instanceof Error ? cause.message : ''}`)
    }
  }, [project, roofs])

  return <div data-testid="scene-3d" data-room-count={project.rooms.length} style={{ position: 'relative', width: '100%', height: '100%', minHeight: 280 }}>
    <div ref={host} style={{ position: 'absolute', inset: 0 }} />
    {error ? <div role="alert" style={{ position: 'absolute', inset: 20, display: 'grid', placeContent: 'center', textAlign: 'center', background: '#f5f1e9', padding: 24, borderRadius: 16 }}>{error}</div> : <>

      <button type="button" aria-pressed={roofs} onClick={() => setRoofs(value => !value)} style={{ position: 'absolute', right: 12, top: 12, border: '1px solid #d4d2c8', background: '#fff', color: '#343b2c', borderRadius: 10, padding: '8px 12px', cursor: 'pointer' }}>{roofs ? 'Ocultar cubiertas' : 'Mostrar cubiertas'}</button>
    </>}
  </div>
}
