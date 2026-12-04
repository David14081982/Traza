import { useMemo, useRef, useState } from 'react';
import { Check, Plus, Trash2 } from 'lucide-react';
import { defaultRoom, uid, validateProject, type FreeWall, type Opening, type Project, type Room } from './engine';
import Plan2D from './Plan2D';
import { moveRoom, resizeRoom, roomFromPolygon } from './architecture';
import { createRecognitionDraft, dimensionPixelLength, dimensionScale, finishRecognitionDraft, parseRecognitionResult, recognitionAmbiguities, recognizedRoomVertices, referenceScale, scaleDisagreements, type RecognitionImage } from './recognition';

export interface RecognitionReviewProps {
  result: unknown;
  image: RecognitionImage;
  onComplete: (project: Project) => Promise<void>;
  onCancel: () => void;
}
type PixelPoint = { x: number; y: number };
export default function RecognitionReview({ result, image, onComplete, onCancel }: RecognitionReviewProps) {
  const parsed = useMemo(() => { try { return { data: parseRecognitionResult(result), error: '' }; } catch (error) { return { data: null, error: String(error) }; } }, [result]);
  const recognized = parsed.data;
  const known = recognized?.dimensions.filter(dimension => dimensionScale(dimension, image) !== null) ?? [];
  const first = known[0];
  const [reference, setReference] = useState(first?.id ?? 'manual');
  const [pixels, setPixels] = useState(first ? dimensionPixelLength(first, image) : 0);
  const [meters, setMeters] = useState(first?.valueM ?? 0);
  const [segment, setSegment] = useState<PixelPoint[]>(first ? [{ x: first.start.x * image.widthPx, y: first.start.y * image.heightPx }, { x: first.end.x * image.widthPx, y: first.end.y * image.heightPx }] : []);
  const [marking, setMarking] = useState(!first);
  const [project, setProject] = useState<Project | null>(null);
  const [appliedScale, setAppliedScale] = useState(0);
  const [scaleDirty, setScaleDirty] = useState(false);
  const [reviewed, setReviewed] = useState<string[]>([]);
  const [measurementsAccepted, setMeasurementsAccepted] = useState(false);
  const [warningsAccepted, setWarningsAccepted] = useState(false);
  const [scaleConflictAccepted, setScaleConflictAccepted] = useState(false);
  const [selected, setSelected] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const svg = useRef<SVGSVGElement>(null);
  const ambiguities = recognized ? recognitionAmbiguities(recognized) : [];
  const disagreements = recognized && appliedScale ? scaleDisagreements(recognized, image, appliedScale) : [];
  const issues = project ? validateProject(project).filter(issue => issue.severity !== 'info') : [];
  const setRoom = (id: string, patch: Partial<Room>) => {
    if (!project) return;
    try {
      const rooms = project.rooms.map(room => {
        if (room.id !== id) return room;
        let next = moveRoom(room, patch.x ?? room.x, patch.y ?? room.y);
        if (patch.width !== undefined || patch.depth !== undefined) next = resizeRoom(next, patch.width ?? next.width, patch.depth ?? next.depth);
        next = { ...next, ...patch }; return patch.vertices ? roomFromPolygon(next, patch.vertices) : next;
      });
      setProject({ ...project, rooms }); setMeasurementsAccepted(false); setError('');
    } catch (failure) { setError(String(failure)); }
  };
  const setOpening = (room: Room, kind: 'doors' | 'windows', id: string, patch: Partial<Opening>) => setRoom(room.id, { [kind]: room[kind].map(opening => opening.id === id ? { ...opening, ...patch } : opening) });
  const setWall = (id: string, patch: Partial<FreeWall>) => { if (project) { setProject({ ...project, freeWalls: project.freeWalls?.map(wall => wall.id === id ? { ...wall, ...patch } : wall) }); setMeasurementsAccepted(false); } };
  const numeric = (label: string, value: number, change: (next: number) => void, min = 0) => <label>{label}<input type="number" min={min} step=".01" value={Number.isFinite(value) ? value : ''} onChange={event => { const next = event.target.valueAsNumber; if (Number.isFinite(next)) change(next); }} disabled={busy}/></label>;
  const checklist = (checked: boolean, change: (next: boolean) => void, text: string) => <label style={{ flexDirection: 'row', alignItems: 'flex-start', fontSize: 12 }}><input type="checkbox" style={{ width: 18, minWidth: 18, marginTop: 2 }} checked={checked} onChange={event => change(event.target.checked)} disabled={busy}/>{text}</label>;

  if (!recognized) return <section className="form-card"><h2>No se pudo interpretar la respuesta</h2><p role="alert">{parsed.error}</p><button className="secondary" onClick={onCancel}>Volver al boceto</button></section>;
  return <section className="form-card" aria-label="Revisar reconocimiento del boceto" style={{ minWidth: 0, overflowWrap: 'anywhere' }}>
    <div><span className="eyebrow">DEL BOCETO A TU PROYECTO</span><h2>Revisa lo que encontramos.</h2><p>{recognized.rooms.length} espacios · {recognized.openings.filter(opening => opening.kind === 'door').length} puertas · {recognized.openings.filter(opening => opening.kind === 'window').length} ventanas. Las detecciones son aproximadas.</p></div>
    <div className="notice">El reconocimiento conserva ubicación, polígonos y muros diagonales observados de un nivel. Los contornos sin cerrar quedan como muros libres; no se inventan habitaciones. Revisa la superposición: la perspectiva, curvas y medidas dudosas necesitan corrección. No se certifica viabilidad constructiva.</div>
    {error && <p role="alert" className="notice error-text">{error}</p>}
    <svg ref={svg} viewBox={`0 0 ${image.widthPx} ${image.heightPx}`} role="img" aria-label="Boceto con detecciones y segmento de escala" style={{ display: 'block', width: '100%', maxHeight: 420, background: '#f5f3ef', borderRadius: 12, touchAction: marking ? 'none' : 'auto', cursor: marking ? 'crosshair' : 'default' }} onPointerDown={event => {
      if (!marking || busy || !svg.current) return;
      setScaleDirty(true); setMeasurementsAccepted(false); setScaleConflictAccepted(false);
      const matrix = svg.current.getScreenCTM(); if (!matrix) return;
      const point = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse());
      const next = { x: Math.max(0, Math.min(image.widthPx, point.x)), y: Math.max(0, Math.min(image.heightPx, point.y)) };
      if (segment.length !== 1) { setSegment([next]); setPixels(0); }
      else { const length = Math.hypot(next.x - segment[0].x, next.y - segment[0].y); setSegment([segment[0], next]); setPixels(length); setMarking(false); }
    }}>
      <image href={image.dataUrl} width={image.widthPx} height={image.heightPx}/>
      {recognized.rooms.map(room => { const vertices = recognizedRoomVertices(recognized, room); return <g key={room.id}>{vertices ? <polygon data-testid="recognized-contour" points={vertices.map(p => `${p.x * image.widthPx},${p.y * image.heightPx}`).join(' ')} fill={room.confidence >= .85 ? '#218459' : '#c58416'} fillOpacity=".15" stroke={room.confidence >= .85 ? '#218459' : '#c58416'} strokeWidth={Math.max(1, image.widthPx / 500)}/> : <rect x={room.bounds.x * image.widthPx} y={room.bounds.y * image.heightPx} width={room.bounds.width * image.widthPx} height={room.bounds.depth * image.heightPx} fill="none" stroke="#c58416" strokeDasharray="4 4" strokeWidth={Math.max(1, image.widthPx / 500)}/>}<text x={(room.bounds.x + .005) * image.widthPx} y={(room.bounds.y + .025) * image.heightPx} fontSize={Math.max(10, image.widthPx / 60)} fill="#163a27" stroke="white" strokeWidth=".7" paintOrder="stroke">{room.name} · {Math.round(room.confidence * 100)}%</text></g>; })}
      {recognized.walls.map(wall => <line key={wall.id} x1={wall.start.x * image.widthPx} y1={wall.start.y * image.heightPx} x2={wall.end.x * image.widthPx} y2={wall.end.y * image.heightPx} stroke="#406cb5" strokeDasharray="5 3" strokeWidth={Math.max(1, image.widthPx / 600)}/>)}
      {segment.length === 2 && <line x1={segment[0].x} y1={segment[0].y} x2={segment[1].x} y2={segment[1].y} stroke="#c2255f" strokeWidth={Math.max(2, image.widthPx / 250)}/>}
      {segment.map((point, index) => <circle key={index} cx={point.x} cy={point.y} r={Math.max(3, image.widthPx / 140)} fill="#c2255f"/>)}
    </svg>
    <h3>1. Escala de referencia</h3>
    <label>Medida para calcular la escala<select value={reference} disabled={busy} onChange={event => {
      const id = event.target.value; setReference(id); setMeasurementsAccepted(false); setScaleConflictAccepted(false); setScaleDirty(true);
      const dimension = known.find(item => item.id === id);
      if (dimension) { setPixels(dimensionPixelLength(dimension, image)); setMeters(dimension.valueM!); setSegment([{ x: dimension.start.x * image.widthPx, y: dimension.start.y * image.heightPx }, { x: dimension.end.x * image.widthPx, y: dimension.end.y * image.heightPx }]); setMarking(false); }
      else { setSegment([]); setPixels(0); setMeters(0); setMarking(true); }
    }}><option value="manual">Indicar una medida real</option>{known.map(dimension => <option key={dimension.id} value={dimension.id}>{dimension.label} · {dimension.valueM} m · cota escrita</option>)}</select></label>
    {!known.length && <p>Falta una medida legible. Marca dos puntos de una distancia conocida sobre la imagen e indica cuántos metros mide.</p>}
    <div className="field-grid">{numeric('Longitud del segmento (píxeles)', pixels, next => { setPixels(next); setScaleDirty(true); setMeasurementsAccepted(false); setScaleConflictAccepted(false); }, 2)}{numeric('Medida real del segmento (m)', meters, next => { setMeters(next); setScaleDirty(true); setMeasurementsAccepted(false); setScaleConflictAccepted(false); }, .01)}</div>
    <div className="inline-actions"><button className="secondary small" disabled={busy} onClick={() => { setMarking(true); setSegment([]); setPixels(0); setReference('manual'); setScaleDirty(true); setMeasurementsAccepted(false); setScaleConflictAccepted(false); }}>Marcar dos puntos</button><button className="button small" disabled={busy || (!recognized.rooms.length && !recognized.walls.length)} onClick={() => { try { const scale = referenceScale(pixels, meters); const draft = createRecognitionDraft(recognized, image, scale); setProject(draft); setAppliedScale(scale); setScaleDirty(false); setMeasurementsAccepted(false); setScaleConflictAccepted(false); setReviewed([]); setError(''); } catch (failure) { setError(String(failure)); } }}>{project ? 'Reaplicar escala y reiniciar ajustes' : 'Aplicar escala'}</button></div>
    {project && scaleDirty && <p role="status" className="notice">La referencia cambió. Reaplica la escala para actualizar la geometría y vuelve a revisar las medidas antes de crear el proyecto.</p>}
    {marking && <p role="status">{segment.length === 1 ? 'Marca el segundo extremo del segmento.' : 'Marca el primer extremo del segmento.'}</p>}
    {recognized.dimensions.some(dimension => dimension.source !== 'written' || dimension.confidence < .85) && <details><summary>Cotas ausentes o dudosas</summary>{recognized.dimensions.filter(dimension => dimension.source !== 'written' || dimension.confidence < .85).map(dimension => <p key={dimension.id}>{dimension.label || 'Sin transcripción legible'}: {dimension.valueM === null ? 'sin medida' : `${dimension.valueM} m estimados`} · {Math.round(dimension.confidence * 100)}%. No se usan para fijar la escala.</p>)}</details>}
    {project && <>
      <h3>2. Ajusta solo lo que necesite corrección</h3><label>Nombre del proyecto<input value={project.name} maxLength={100} disabled={busy} onChange={event => setProject({ ...project, name: event.target.value })}/></label>
      <div className="field-grid">{numeric('Frente del terreno (m)', project.plot.width, width => { setProject({ ...project, plot: { ...project.plot, width } }); setMeasurementsAccepted(false); }, 1)}{numeric('Fondo del terreno (m)', project.plot.depth, depth => { setProject({ ...project, plot: { ...project.plot, depth } }); setMeasurementsAccepted(false); }, 1)}</div>
      <p className="muted">El terreno inicial abarca toda la imagen, incluyendo márgenes. Ajusta el frente y el fondo a tu terreno real.</p>
      <div style={{ height: 360, background: '#f7f6f3', borderRadius: 12, padding: 10 }}><Plan2D project={project} selectedId={selected} onSelect={setSelected} onMove={(id, x, y) => setRoom(id, { x, y })}/></div>
      {project.rooms.map(room => <details key={room.id} open={selected === room.id}><summary style={{ cursor: 'pointer', padding: '12px 0' }}>{room.name} · {room.width.toFixed(2)} × {room.depth.toFixed(2)} m</summary><div style={{ display: 'grid', gap: 12 }}><label>Nombre del espacio<input value={room.name} disabled={busy} maxLength={100} onChange={event => setRoom(room.id, { name: event.target.value })}/></label><div className="field-grid">{numeric('X (m)', room.x, x => setRoom(room.id, { x }))}{numeric('Y (m)', room.y, y => setRoom(room.id, { y }))}{numeric('Ancho (m)', room.width, width => setRoom(room.id, { width }), .1)}{numeric('Fondo (m)', room.depth, depth => setRoom(room.id, { depth }), .1)}{numeric('Altura (m)', room.height, height => setRoom(room.id, { height }), .1)}</div>
        {room.vertices && <details><summary>Vertices del contorno observado</summary><div className="field-grid">{room.vertices.map((point, index) => <div key={index}>{numeric(`X vertice ${index + 1} (m)`, point.x, x => setRoom(room.id, { vertices: room.vertices!.map((p, i) => i === index ? { ...p, x } : p) }))}{numeric(`Y vertice ${index + 1} (m)`, point.y, y => setRoom(room.id, { vertices: room.vertices!.map((p, i) => i === index ? { ...p, y } : p) }))}</div>)}</div></details>}
        {(['doors', 'windows'] as const).map(kind => <div key={kind}><h4>{kind === 'doors' ? 'Puertas' : 'Ventanas'}</h4>{room[kind].map((opening, index) => <div key={opening.id} className="notice" style={{ display: 'grid', gap: 8 }}><label>{kind === 'doors' ? 'Puerta' : 'Ventana'} {index + 1} · Muro<select value={room.vertices ? opening.edge ?? 0 : opening.wall} disabled={busy} onChange={event => setOpening(room, kind, opening.id, room.vertices ? { edge: +event.target.value } : { wall: event.target.value as Opening['wall'] })}>{room.vertices ? room.vertices.map((_, index) => <option key={index} value={index}>Arista {index + 1}</option>) : <><option value="north">Arriba</option><option value="south">Abajo</option><option value="west">Izquierda</option><option value="east">Derecha</option></>}</select></label><div className="field-grid">{numeric('Distancia desde inicio (m)', opening.offset, offset => setOpening(room, kind, opening.id, { offset }))}{numeric('Ancho de apertura (m)', opening.width, width => setOpening(room, kind, opening.id, { width }), .05)}{numeric('Altura de apertura (m)', opening.height, height => setOpening(room, kind, opening.id, { height }), .05)}{kind === 'windows' && numeric('Antepecho (m)', opening.sill, sill => setOpening(room, kind, opening.id, { sill }))}</div><button className="text-button" disabled={busy} onClick={() => setRoom(room.id, { [kind]: room[kind].filter(item => item.id !== opening.id) })}><Trash2 size={14}/>Eliminar apertura</button></div>)}<button className="text-button" disabled={busy} onClick={() => setRoom(room.id, { [kind]: [...room[kind], { id: uid(), wall: 'south', ...(room.vertices ? { edge: 0 } : {}), offset: .2, width: .8, height: kind === 'doors' ? 2.1 : 1, sill: kind === 'doors' ? 0 : 1.1 }] })}><Plus size={14}/>Añadir {kind === 'doors' ? 'puerta' : 'ventana'}</button></div>)}
        <button className="text-button" disabled={busy} onClick={() => setProject({ ...project, rooms: project.rooms.filter(item => item.id !== room.id) })}><Trash2 size={14}/>Eliminar espacio detectado</button></div></details>)}
      {(project.freeWalls ?? []).map(wall => <details key={wall.id}><summary style={{ cursor: 'pointer', padding: '12px 0' }}>{wall.name} - muro independiente</summary><div className="field-grid">{numeric('Inicio X (m)', wall.start.x, x => setWall(wall.id, { start: { ...wall.start, x } }))}{numeric('Inicio Y (m)', wall.start.y, y => setWall(wall.id, { start: { ...wall.start, y } }))}{numeric('Fin X (m)', wall.end.x, x => setWall(wall.id, { end: { ...wall.end, x } }))}{numeric('Fin Y (m)', wall.end.y, y => setWall(wall.id, { end: { ...wall.end, y } }))}{numeric('Altura del muro (m)', wall.height, height => setWall(wall.id, { height }), .1)}{numeric('Espesor (m)', wall.thickness, thickness => setWall(wall.id, { thickness }), .01)}</div>{(['doors', 'windows'] as const).map(kind => wall[kind].map((opening, index) => <div key={opening.id}><h4>{kind === 'doors' ? 'Puerta' : 'Ventana'} {index + 1}</h4><div className="field-grid">{numeric('Distancia desde inicio (m)', opening.offset, offset => setWall(wall.id, { [kind]: wall[kind].map(o => o.id === opening.id ? { ...o, offset } : o) }))}{numeric('Ancho de apertura (m)', opening.width, width => setWall(wall.id, { [kind]: wall[kind].map(o => o.id === opening.id ? { ...o, width } : o) }), .05)}</div><button className="text-button" disabled={busy} onClick={() => setWall(wall.id, { [kind]: wall[kind].filter(o => o.id !== opening.id) })}>Eliminar apertura</button></div>))}<button className="text-button" disabled={busy} onClick={() => { setProject({ ...project, freeWalls: project.freeWalls?.filter(item => item.id !== wall.id) }); setMeasurementsAccepted(false); }}>Eliminar muro detectado</button></details>)}
      <button className="secondary" disabled={busy} onClick={() => { const room = { ...defaultRoom(), doors: [], windows: [] }; setProject({ ...project, rooms: [...project.rooms, room] }); setSelected(room.id); }}><Plus size={16}/>Añadir un espacio faltante</button>
      {ambiguities.length > 0 && <div className="notice" style={{ display: 'grid', gap: 10 }}><strong>Detecciones que necesitan tu revisión</strong>{ambiguities.map(item => <div key={item.id}>{checklist(reviewed.includes(item.id), accepted => setReviewed(current => accepted ? [...current, item.id] : current.filter(id => id !== item.id)), `Revisado o descartado: ${item.message}`)}</div>)}</div>}
      {disagreements.length > 0 && <div className="notice"><p>Estas cotas no coinciden con la escala elegida: {disagreements.map(dimension => dimension.label).join(', ')}. Puede haber perspectiva o una lectura incorrecta.</p>{checklist(scaleConflictAccepted, setScaleConflictAccepted, 'Revisé la discrepancia y ajusté la escala o las dimensiones necesarias.')}</div>}
      {recognized.warnings.length > 0 && <div className="notice">{recognized.warnings.map((warning, index) => <p key={index}>{warning}</p>)}{checklist(warningsAccepted, setWarningsAccepted, 'Revisé estas limitaciones y corregí o descarté lo que no corresponde.')}</div>}
      {issues.length > 0 && <details open={issues.some(issue => issue.severity === 'error')}><summary>{issues.filter(issue => issue.severity === 'error').length} errores y {issues.filter(issue => issue.severity === 'warning').length} advertencias geométricas</summary>{issues.map(issue => <p key={issue.id} className={issue.severity === 'error' ? 'error-text' : ''}>{issue.message}</p>)}</details>}
      {checklist(measurementsAccepted, setMeasurementsAccepted, 'Revisé las medidas del terreno, la escala y las alturas iniciales de espacios, puertas y ventanas. Las medidas derivadas de la foto siguen siendo aproximadas.')}
    </>}
    <div className="inline-actions"><button className="secondary" disabled={busy} onClick={onCancel}>Volver al boceto</button><button className="button" disabled={!project || busy || scaleDirty || !measurementsAccepted || (disagreements.length > 0 && !scaleConflictAccepted) || issues.some(issue => issue.severity === 'error')} onClick={() => { if (!project || lock.current || scaleDirty) return; lock.current = true; setBusy(true); setError(''); void (async () => { try { const final = finishRecognitionDraft(project, recognized, reviewed, measurementsAccepted, warningsAccepted); await onComplete(final); } catch (failure) { setError(String(failure)); } finally { setBusy(false); lock.current = false; } })(); }}><Check size={17}/>{busy ? 'Guardando…' : 'Crear proyecto editable'}</button></div>
  </section>;
}
