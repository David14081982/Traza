import { blankProject, parseProject, uid, validateProject, type Opening, type Project, type Room } from './engine';
import { validateRecognition, type SketchRecognition, type RecognizedDimension } from '../server/recognition-schema.mjs';

export type { SketchRecognition, RecognizedDimension } from '../server/recognition-schema.mjs';
export type RecognitionImage = { dataUrl: string; widthPx: number; heightPx: number };
export const RECOGNITION_CONFIDENCE = .85;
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
    ...recognition.rooms.filter(room => room.confidence < RECOGNITION_CONFIDENCE).map(room => ({ id: room.id, message: `Espacio «${room.name || 'Sin nombre'}»: identificación poco segura.` })),
    ...recognition.openings.filter(opening => opening.confidence < RECOGNITION_CONFIDENCE).map(opening => ({ id: opening.id, message: `${opening.kind === 'door' ? 'Puerta' : 'Ventana'} de ${recognition.rooms.find(room => room.id === opening.roomId)?.name}: posición o tipo poco seguro.` })),
    ...recognition.walls.filter(wall => wall.confidence < RECOGNITION_CONFIDENCE || !wall.roomId || (Math.abs(wall.start.x - wall.end.x) > .003 && Math.abs(wall.start.y - wall.end.y) > .003)).map(wall => ({ id: wall.id, message: 'Muro poco seguro, aislado o diagonal: revisa el contorno rectangular; los muros independientes no se convierten automáticamente.' })),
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
  const opposite = { north: 'south', south: 'north', east: 'west', west: 'east' } as const;
  const near = (a: number, b: number) => Math.abs(a - b) < .0011;
  for (const source of rooms) for (const kind of ['doors', 'windows'] as const) for (const aperture of source[kind]) {
    const horizontal = aperture.wall === 'north' || aperture.wall === 'south';
    const coordinate = aperture.wall === 'north' ? source.y : aperture.wall === 'south' ? source.y + source.depth : aperture.wall === 'west' ? source.x : source.x + source.width;
    const start = (horizontal ? source.x : source.y) + aperture.offset;
    for (const target of result) {
      if (target.id === source.id || target.level !== source.level) continue;
      const wall = opposite[aperture.wall];
      const targetCoordinate = wall === 'north' ? target.y : wall === 'south' ? target.y + target.depth : wall === 'west' ? target.x : target.x + target.width;
      const offset = start - (horizontal ? target.x : target.y);
      if (!near(coordinate, targetCoordinate) || offset < -.001 || offset + aperture.width > (horizontal ? target.width : target.depth) + .001) continue;
      if (!target[kind].some(existing => existing.wall === wall && near(existing.offset, offset) && near(existing.width, aperture.width))) target[kind].push({ ...aperture, id: uid(), wall, offset: rounded(Math.max(0, offset)) });
    }
  }
  return result;
}

export function createRecognitionDraft(recognitionValue: unknown, image: RecognitionImage, metersPerPixel: number): Project {
  const recognition = parseRecognitionResult(recognitionValue);
  if (!recognition.rooms.length) throw new Error('No se identificaron habitaciones. Usa el trazado manual o prueba una imagen más clara.');
  if (![image.widthPx, image.heightPx].every(value => Number.isInteger(value) && value > 0 && value <= 16384) || !Number.isFinite(metersPerPixel) || metersPerPixel <= 0) throw new Error('Dimensiones de imagen o escala inválidas.');
  const width = rounded(image.widthPx * metersPerPixel), depth = rounded(image.heightPx * metersPerPixel);
  const project = blankProject({ name: 'Proyecto desde boceto', category: 'Boceto reconocido', width, depth, description: 'Geometría aproximada extraída de un boceto y revisada por el usuario.' });
  const colors = ['#b4c8bd', '#c5cfdf', '#dac9af', '#d0bfd3'];
  project.rooms = recognition.rooms.map((room, index) => ({ id: room.id, name: room.name.trim() || `Espacio ${index + 1}`, x: rounded(room.bounds.x * width), y: rounded(room.bounds.y * depth), width: rounded(room.bounds.width * width), depth: rounded(room.bounds.depth * depth), height: 2.8, level: 0, color: colors[index % colors.length], doors: [], windows: [] }));
  for (const detected of recognition.openings) {
    const room = project.rooms.find(item => item.id === detected.roomId)!;
    const length = detected.wall === 'north' || detected.wall === 'south' ? room.width : room.depth;
    const aperture: Opening = { id: detected.id, wall: detected.wall, offset: rounded(detected.offsetRatio * length), width: rounded(detected.widthRatio * length), height: detected.kind === 'door' ? 2.1 : 1, sill: detected.kind === 'door' ? 0 : 1.1 };
    room[detected.kind === 'door' ? 'doors' : 'windows'].push(aperture);
  }
  project.rooms = pairRecognizedOpenings(project.rooms);
  project.referenceImage = { ...image, metersPerPixel, originX: 0, originY: 0 };
  project.notes = [
    'Reconocimiento multimodal: distribución aproximada de un nivel. Muros construidos desde los contornos rectangulares de habitaciones; diagonales, curvas y muros aislados no se convierten automáticamente.',
    'Las posiciones y medidas derivadas de la fotografía son estimaciones a escala, no medidas confirmadas en sitio. El rectángulo de terreno inicial corresponde al área de la imagen: confirma sus medidas.',
    'Altura inicial de espacios 2.8 m; puertas 2.1 m; ventanas 1 m con antepecho de 1.1 m. Valores provisionales editables, no observados en el boceto.',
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
  if (!parsed.rooms.length) throw new Error('Conserva al menos una habitación reconocida.');
  return { ...parsed, updatedAt: new Date().toISOString(), notes: [...parsed.notes, 'El usuario revisó la escala, las medidas del terreno, los valores provisionales de altura y las detecciones ambiguas. Esto no certifica medidas en sitio ni viabilidad constructiva.'] };
}
