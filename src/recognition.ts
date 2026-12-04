import { blankProject, parseProject, uid, validateProject, type Opening, type Point, type Project, type Room, type Wall } from './engine';
import { createFreeWall, openingSegment, roomFromPolygon, roomPolygon, simplePolygon, type Segment } from './architecture';
import { validateRecognition, type SketchRecognition, type RecognizedDimension, type RecognizedRoom } from '../server/recognition-schema.mjs';

export type { SketchRecognition, RecognizedDimension } from '../server/recognition-schema.mjs';
export type RecognitionImage = { dataUrl: string; widthPx: number; heightPx: number };
export const RECOGNITION_CONFIDENCE = .85;
/** Only a complete, unbranched, simple wall cycle can supply an omitted outline. No gap is invented. */
export function recognizedRoomVertices(recognition: SketchRecognition, room: RecognizedRoom): Point[] | undefined {
  if (room.vertices) return simplePolygon(room.vertices) ? room.vertices : undefined;
  const walls = recognition.walls.filter(w => w.roomId === room.id);
  if (walls.length < 3 || walls.length > 64) return undefined;
  const equal = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y) < 1e-7;
  const vertices: Point[] = [], nodes = (p: Point) => { let index = vertices.findIndex(v => equal(p, v)); if (index < 0) { index = vertices.length; vertices.push(p); } return index; };
  const edges = walls.map(w => [nodes(w.start), nodes(w.end)]);
  if (vertices.some((_, index) => edges.filter(edge => edge.includes(index)).length !== 2)) return undefined;
  const walked = [edges[0][0]], used = new Set<number>(); let current = walked[0];
  while (used.size < edges.length) {
    const index = edges.findIndex((edge, i) => !used.has(i) && edge.includes(current));
    if (index < 0) return undefined;
    used.add(index); current = edges[index][0] === current ? edges[index][1] : edges[index][0];
    if (current === walked[0]) break;
    if (walked.includes(current)) return undefined;
    walked.push(current);
  }
  const outline = walked.map(index => ({ ...vertices[index] }));
  return used.size === edges.length && current === walked[0] && simplePolygon(outline) ? outline : undefined;
}
const hasUnclosedDiagonal = (recognition: SketchRecognition, room: RecognizedRoom) => !recognizedRoomVertices(recognition, room) && recognition.walls.some(w => w.roomId === room.id && Math.abs(w.start.x - w.end.x) > .000001 && Math.abs(w.start.y - w.end.y) > .000001);
const rectangularOutline = (vertices: Point[] | undefined) => !!vertices && vertices.length === 4 && vertices.every((p, i) => { const next = vertices[(i + 1) % vertices.length]; return Math.abs(p.x - next.x) < 1e-7 || Math.abs(p.y - next.y) < 1e-7; });
export function parseRecognitionResult(value: unknown): SketchRecognition {
  const raw = value && typeof value === 'object' && 'recognition' in value ? value.recognition : value;
  return validateRecognition(raw);
}
export function dimensionPixelLength(dimension: RecognizedDimension, image: Pick<RecognitionImage, 'widthPx' | 'heightPx'>) {
  return Math.hypot((dimension.end.x - dimension.start.x) * image.widthPx, (dimension.end.y - dimension.start.y) * image.heightPx);
}
export function dimensionScale(dimension: RecognizedDimension, image: Pick<RecognitionImage, 'widthPx' | 'heightPx'>): number | null {
  if (dimension.source !== 'written' || dimension.confidence < RECOGNITION_CONFIDENCE || dimension.valueM === null) return null;
  const pixels = dimensionPixelLength(dimension, image);
  return pixels >= 2 ? dimension.valueM / pixels : null;
}
export function referenceScale(pixels: number, meters: number) {
  if (!Number.isFinite(pixels) || pixels < 2 || !Number.isFinite(meters) || meters <= 0 || meters > 1000) throw new Error('Indica un segmento de al menos 2 píxeles y una medida real mayor que 0 y hasta 1000 m.');
  const scale = meters / pixels;
  if (scale < .000001 || scale > 1000) throw new Error('La escala está fuera del intervalo admitido.');
  return scale;
}
export function recognitionAmbiguities(recognition: SketchRecognition): { id: string; message: string }[] {
  const items = [
    ...recognition.rooms.filter(room => room.confidence < RECOGNITION_CONFIDENCE || hasUnclosedDiagonal(recognition, room)).map(room => ({ id: room.id, message: `Espacio «${room.name || 'Sin nombre'}»: identificación poco segura o contorno diagonal sin cerrar; se conservan sus muros sin inventar una habitación.` })),
    ...recognition.openings.filter(opening => { const room = recognition.rooms.find(room => room.id === opening.roomId), outline = room && recognizedRoomVertices(recognition, room); return opening.confidence < RECOGNITION_CONFIDENCE || (!!room && (hasUnclosedDiagonal(recognition, room) || !!room.vertices || (!!outline && !rectangularOutline(outline))) && opening.edge == null && opening.wallId == null); }).map(opening => ({ id: opening.id, message: `${opening.kind === 'door' ? 'Puerta' : 'Ventana'}: verifica su posición y vínculo con una arista o muro; las aberturas sin referencia resoluble no se convierten.` })),
    ...recognition.walls.filter(wall => wall.confidence < RECOGNITION_CONFIDENCE || recognition.rooms.some(room => room.id === wall.roomId && hasUnclosedDiagonal(recognition, room))).map(wall => ({ id: wall.id, message: 'Muro poco seguro o parte de un contorno sin cerrar: revisa sus extremos; se conserva como segmento independiente si no delimita una habitación.' })),
  ];
  return items;
}
export function scaleDisagreements(recognition: SketchRecognition, image: RecognitionImage, scale: number) {
  return recognition.dimensions.filter(dimension => {
    const measuredScale = dimensionScale(dimension, image);
    return measuredScale !== null && Math.abs(measuredScale / scale - 1) > .1;
  });
}
const rounded = (value: number) => Math.round(value * 1000) / 1000;

/** A detected aperture in a shared partition must cut both room-boundary records. */
export function pairRecognizedOpenings(rooms: Room[]): Room[] {
  const result = structuredClone(rooms);
  for (const source of rooms) for (const kind of ['doors', 'windows'] as const) for (const aperture of source[kind]) {
    const segment = openingSegment(source, aperture); if (!segment) continue;
    for (const target of result) {
      if (target.id === source.id || target.level !== source.level) continue;
      const mapped = mapSegmentToRoom(target, segment, { ...aperture, id: uid() });
      if (mapped && !target[kind].some(existing => { const s = openingSegment(target, existing); return s && Math.abs(Math.hypot(s.start.x - s.end.x, s.start.y - s.end.y) - aperture.width) < .0011 && Math.hypot((s.start.x + s.end.x - segment.start.x - segment.end.x) / 2, (s.start.y + s.end.y - segment.start.y - segment.end.y) / 2) < .0011; })) target[kind].push(mapped);
    }
  }
  return result;
}

function pointOnSegment(p: Point, a: Point, b: Point) {
  const length = Math.hypot(b.x - a.x, b.y - a.y), along = ((p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)) / length;
  return length > 0 && Math.abs((b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x)) / length < .00001 && along >= -.00001 && along <= length + .00001;
}
function mapSegmentToRoom(room: Room, segment: Segment, base: Opening): Opening | undefined {
  const vertices = roomPolygon(room), edge = vertices.findIndex((start, i) => pointOnSegment(segment.start, start, vertices[(i + 1) % vertices.length]) && pointOnSegment(segment.end, start, vertices[(i + 1) % vertices.length]));
  if (edge < 0) return undefined;
  if (room.vertices) return { ...base, edge, offset: Math.min(Math.hypot(segment.start.x - vertices[edge].x, segment.start.y - vertices[edge].y), Math.hypot(segment.end.x - vertices[edge].x, segment.end.y - vertices[edge].y)), width: Math.hypot(segment.end.x - segment.start.x, segment.end.y - segment.start.y) };
  const wall: Wall = (['north', 'east', 'south', 'west'] as const)[edge], horizontal = wall === 'north' || wall === 'south';
  const { edge: unused, ...legacy } = base;
  return { ...legacy, wall, offset: rounded(horizontal ? Math.min(segment.start.x, segment.end.x) - room.x : Math.min(segment.start.y, segment.end.y) - room.y) };
}

export function createRecognitionDraft(recognitionValue: unknown, image: RecognitionImage, metersPerPixel: number): Project {
  const recognition = parseRecognitionResult(recognitionValue);
  if (!recognition.rooms.length && !recognition.walls.length) throw new Error('No se identificaron habitaciones ni muros. Usa el trazado manual o prueba una imagen más clara.');
  if (![image.widthPx, image.heightPx].every(value => Number.isInteger(value) && value > 0 && value <= 16384) || !Number.isFinite(metersPerPixel) || metersPerPixel <= 0) throw new Error('Dimensiones de imagen o escala inválidas.');
  const width = rounded(image.widthPx * metersPerPixel), depth = rounded(image.heightPx * metersPerPixel);
  const project = blankProject({ name: 'Proyecto desde boceto', category: 'Boceto reconocido', width, depth, description: 'Geometría aproximada extraída de un boceto y revisada por el usuario.' });
  const colors = ['#b4c8bd', '#c5cfdf', '#dac9af', '#d0bfd3'];
  const point = (p: Point): Point => ({ x: rounded(p.x * width), y: rounded(p.y * depth) });
  const conversionNotes: string[] = [];
  project.rooms = recognition.rooms.flatMap((room, index) => {
    const outline = recognizedRoomVertices(recognition, room);
    if (room.vertices && !outline) throw new Error(`Contorno inválido de ${room.name}: corrige cruces o vértices antes de convertir.`);
    if (hasUnclosedDiagonal(recognition, room)) { conversionNotes.push(`${room.name}: contorno diagonal sin cierre completo; se conservaron segmentos como muros libres y no se inventó una habitación rectangular.`); return []; }
    const base: Room = { id: room.id, name: room.name.trim() || `Espacio ${index + 1}`, x: rounded(room.bounds.x * width), y: rounded(room.bounds.y * depth), width: rounded(room.bounds.width * width), depth: rounded(room.bounds.depth * depth), height: 2.8, level: 0, color: colors[index % colors.length], doors: [], windows: [] };
    const converted = outline ? roomFromPolygon(base, outline.map(point)) : base;
    if (!room.vertices && rectangularOutline(outline)) delete converted.vertices;
    return [converted];
  });
  const walls = recognition.walls.map(wall => {
    const start = point(wall.start), end = point(wall.end), room = project.rooms.find(r => (!wall.roomId || r.id === wall.roomId) && !!mapSegmentToRoom(r, { start, end }, { id: '', wall: 'north', offset: 0, width: Math.hypot(end.x - start.x, end.y - start.y), height: 1, sill: 0 }));
    return { detected: wall, start, end, room, free: room ? undefined : { ...createFreeWall(start, end), id: wall.id, name: `Muro detectado ${wall.id}` } };
  });
  const freeWalls = walls.flatMap(wall => wall.free ? [wall.free] : []); if (freeWalls.length) project.freeWalls = freeWalls;
  for (const detected of recognition.openings) {
    const room = project.rooms.find(item => item.id === detected.roomId), wall = walls.find(w => w.detected.id === detected.wallId), kind = detected.kind === 'door' ? 'doors' : 'windows';
    const base: Opening = { id: detected.id, wall: detected.wall, offset: 0, width: 0, height: detected.kind === 'door' ? 2.1 : 1, sill: detected.kind === 'door' ? 0 : 1.1 };
    if (wall) {
      const length = Math.hypot(wall.end.x - wall.start.x, wall.end.y - wall.start.y), aperture = { ...base, offset: detected.offsetRatio * length, width: detected.widthRatio * length };
      if (wall.free) { wall.free[kind].push(aperture); continue; }
      const s = { start: { x: wall.start.x + (wall.end.x - wall.start.x) * detected.offsetRatio, y: wall.start.y + (wall.end.y - wall.start.y) * detected.offsetRatio }, end: { x: wall.start.x + (wall.end.x - wall.start.x) * (detected.offsetRatio + detected.widthRatio), y: wall.start.y + (wall.end.y - wall.start.y) * (detected.offsetRatio + detected.widthRatio) } };
      const target = room ?? wall.room, mapped = target && mapSegmentToRoom(target, s, aperture);
      if (mapped && target) { target[kind].push(mapped); continue; }
    } else if (room && detected.edge != null) {
      // A derived rectangular cycle may start at any corner and run in either direction.
      // Its edge indices still refer to the observed cycle after legacy rectangle normalization.
      const observed = recognition.rooms.find(item => item.id === room.id);
      const outline = observed && recognizedRoomVertices(recognition, observed);
      const vertices = room.vertices ?? outline?.map(point) ?? roomPolygon(room), start = vertices[detected.edge], end = vertices[(detected.edge + 1) % vertices.length];
      if (!start || !end) throw new Error('Abertura vinculada a una arista inexistente.');
      const length = Math.hypot(end.x - start.x, end.y - start.y);
      const segment = {
        start: { x: start.x + (end.x - start.x) * detected.offsetRatio, y: start.y + (end.y - start.y) * detected.offsetRatio },
        end: { x: start.x + (end.x - start.x) * (detected.offsetRatio + detected.widthRatio), y: start.y + (end.y - start.y) * (detected.offsetRatio + detected.widthRatio) },
      };
      const mapped = mapSegmentToRoom(room, segment, { ...base, width: detected.widthRatio * length });
      if (mapped) { room[kind].push(mapped); continue; }
    } else if (room && !room.vertices) {
      const length = detected.wall === 'north' || detected.wall === 'south' ? room.width : room.depth;
      room[kind].push({ ...base, offset: rounded(detected.offsetRatio * length), width: rounded(detected.widthRatio * length) }); continue;
    }
    conversionNotes.push(`Abertura ${detected.id}: no se pudo ubicar en una arista o muro conservado; no se añadió al modelo. Revisa y dibuja su posición.`);
  }
  project.rooms = pairRecognizedOpenings(project.rooms);
  project.referenceImage = { ...image, metersPerPixel, originX: 0, originY: 0 };
  project.notes = [
    'Reconocimiento multimodal: distribución aproximada de un nivel. Se conservan polígonos observados, ciclos completos de muros y segmentos independientes, incluidas diagonales. No se inventan cierres de contornos incompletos; curvas y escaleras no se deducen automáticamente.',
    'Las posiciones y medidas derivadas de la fotografía son estimaciones a escala, no medidas confirmadas en sitio. El rectángulo de terreno inicial corresponde al área de la imagen: confirma sus medidas.',
    'Altura inicial de espacios y muros 2.8 m; espesor de muro 0.12 m; puertas 2.1 m; ventanas 1 m con antepecho de 1.1 m. Valores provisionales editables, no observados en el boceto.',
    ...conversionNotes.slice(0, 20),
    ...recognition.dimensions.slice(0, 40).map(dimension => `Cota ${dimension.label || dimension.id}: ${dimension.valueM ?? 'sin medida'} m · fuente ${dimension.source} · confianza ${Math.round(dimension.confidence * 100)}%.`),
    ...recognition.annotations.slice(0, 10).map(annotation => `Anotación: ${annotation.text}`),
    ...recognition.warnings.slice(0, 10),
  ];
  return parseProject(project);
}

export function finishRecognitionDraft(project: Project, recognition: SketchRecognition, reviewedIds: string[], acceptedMeasurements: boolean, acceptedWarnings: boolean): Project {
  const parsed = parseProject(project);
  if (!acceptedMeasurements) throw new Error('Confirma las medidas del terreno, la escala y las alturas provisionales antes de continuar.');
  const unresolved = recognitionAmbiguities(recognition).filter(item => !reviewedIds.includes(item.id));
  if (unresolved.length) throw new Error(`Revisa ${unresolved.length} elementos ambiguos antes de continuar.`);
  if (!acceptedWarnings && recognition.warnings.length) throw new Error('Revisa las advertencias del reconocimiento.');
  const errors = validateProject(parsed).filter(issue => issue.severity === 'error');
  if (errors.length) throw new Error(`Corrige la geometría antes de continuar: ${errors[0].message}`);
  if (!parsed.rooms.length && !parsed.freeWalls?.length) throw new Error('Conserva al menos una habitación o muro reconocido.');
  return { ...parsed, updatedAt: new Date().toISOString(), notes: [...parsed.notes, 'El usuario revisó la escala, las medidas del terreno, los valores provisionales de altura y las detecciones ambiguas. Esto no certifica medidas en sitio ni viabilidad constructiva.'] };
}
