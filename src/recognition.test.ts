import { describe, expect, it } from 'vitest';
import { getWallSegments, validateProject } from './engine';
import { openingSegment, roomArea } from './architecture';
import { createRecognitionDraft, dimensionScale, finishRecognitionDraft, parseRecognitionResult, recognitionAmbiguities, recognizedRoomVertices, referenceScale, scaleDisagreements, type SketchRecognition } from './recognition';

const image = { dataUrl: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jX1sAAAAASUVORK5CYII=', widthPx: 1000, heightPx: 800 };
const fixture = (): SketchRecognition => ({
  coordinateSystem: 'normalized-image',
  rooms: [{ id: 'room-a', name: 'Estancia', bounds: { x: .1, y: .1, width: .4, depth: .5 }, confidence: .95 }, { id: 'room-b', name: 'Cocina', bounds: { x: .5, y: .1, width: .3, depth: .5 }, confidence: .92 }],
  walls: [{ id: 'wall-a', roomId: 'room-a', start: { x: .1, y: .1 }, end: { x: .5, y: .1 }, confidence: .9 }],
  openings: [{ id: 'door-entry', roomId: 'room-a', kind: 'door', wall: 'south', offsetRatio: .25, widthRatio: .25, confidence: .94 }, { id: 'door-shared', roomId: 'room-a', kind: 'door', wall: 'east', offsetRatio: .25, widthRatio: .25, confidence: .9 }, { id: 'window-b', roomId: 'room-b', kind: 'window', wall: 'north', offsetRatio: .25, widthRatio: .4, confidence: .9 }],
  dimensions: [{ id: 'dimension-width', roomId: 'room-a', axis: 'width', start: { x: .1, y: .1 }, end: { x: .5, y: .1 }, valueM: 4, source: 'written', label: '4.00 m', confidence: .95 }],
  annotations: [{ text: 'ESTANCIA', confidence: .98 }], warnings: [],
});
describe('multimodal recognition geometry review', () => {
  it('converts positions, rooms and openings into the central model at a written scale', () => {
    const data = fixture();
    const scale = dimensionScale(data.dimensions[0], image)!;
    expect(scale).toBeCloseTo(.01);
    const project = createRecognitionDraft({ recognition: data }, image, scale);
    expect(project.rooms[0]).toMatchObject({ x: 1, y: .8, width: 4, depth: 4 });
    expect(project.rooms[1].doors).toHaveLength(1);
    expect(project.rooms[1].doors[0]).toMatchObject({ wall: 'west', offset: 1, width: 1 });
    expect(validateProject(project).filter(issue => issue.severity === 'error')).toEqual([]);
    expect(getWallSegments(project).some(wall => wall.bottom > 0)).toBe(true);
    expect(project.referenceImage?.dataUrl).toBe(image.dataUrl);
    expect(project.notes.join(' ')).toContain('no medidas confirmadas');
  });
  it('never treats inferred or low confidence dimensions as a known scale', () => {
    const dimension = fixture().dimensions[0];
    expect(dimensionScale({ ...dimension, source: 'inferred' }, image)).toBeNull();
    expect(dimensionScale({ ...dimension, confidence: .4 }, image)).toBeNull();
    expect(referenceScale(400, 4)).toBe(.01);
    expect(() => referenceScale(0, 4)).toThrow();
  });
  it('rejects hallucinated confirmations, malformed geometry and orphan openings', () => {
    const original = fixture();
    expect(() => parseRecognitionResult({ ...original, confirmed: true })).toThrow();
    expect(() => parseRecognitionResult({ ...original, rooms: [{ ...original.rooms[0], bounds: { x: .9, y: .1, width: .5, depth: .3 } }] })).toThrow();
    expect(() => parseRecognitionResult({ ...original, openings: [{ ...original.openings[0], roomId: 'not-a-room' }] })).toThrow();
    expect(() => parseRecognitionResult({ ...original, dimensions: [{ ...original.dimensions[0], source: 'missing' }] })).toThrow();
  });
  it('requires missing measurement confirmation and only flags uncertain detections', () => {
    const data = fixture(); data.rooms[1].confidence = .45;
    const project = createRecognitionDraft(data, image, .01);
    expect(recognitionAmbiguities(data).map(item => item.id)).toEqual(['room-b']);
    expect(() => finishRecognitionDraft(project, data, [], false, false)).toThrow('Confirma');
    expect(() => finishRecognitionDraft(project, data, [], true, false)).toThrow('ambiguos');
    expect(finishRecognitionDraft(project, data, ['room-b'], true, false).rooms).toHaveLength(2);
  });
  it('blocks geometric errors before producing an editable reviewed project', () => {
    const data = fixture(), project = createRecognitionDraft(data, image, .01);
    project.rooms[0].doors[0].width = 100;
    expect(() => finishRecognitionDraft(project, data, [], true, true)).toThrow('Corrige la geometría');
  });
  it('exposes conflicting written scales and incomplete diagonal outlines', () => {
    const data = fixture();
    data.dimensions.push({ ...data.dimensions[0], id: 'another-measure', valueM: 8 });
    data.walls[0].end.y = .7;
    expect(scaleDisagreements(data, image, .01)).toHaveLength(1);
    expect(recognitionAmbiguities(data).map(item => item.id)).toContain('wall-a');
  });
  it('requires acknowledging limitations but refuses an image with no detected rooms', () => {
    const data = fixture(); data.warnings.push('La imagen tiene perspectiva.');
    const project = createRecognitionDraft(data, image, .01);
    expect(() => finishRecognitionDraft(project, data, [], true, false)).toThrow('advertencias');
    expect(() => createRecognitionDraft({ ...data, rooms: [], walls: [], openings: [], dimensions: [] }, image, .01)).toThrow('No se identificaron');
  });
});

describe('observed polygonal and diagonal recognition fixtures (no provider call)', () => {
  const diagonal = (): SketchRecognition => ({ coordinateSystem: 'normalized-image', rooms: [{ id: 'triangle', name: 'Espacio triangular', bounds: { x: .1, y: .1, width: .5, depth: .5 }, vertices: [{ x: .1, y: .1 }, { x: .6, y: .1 }, { x: .1, y: .6 }], confidence: .97 }], walls: [{ id: 'diagonal', roomId: 'triangle', start: { x: .6, y: .1 }, end: { x: .1, y: .6 }, confidence: .96 }, { id: 'isolated', roomId: null, start: { x: .7, y: .2 }, end: { x: .9, y: .5 }, confidence: .95 }], openings: [{ id: 'triangle-door', roomId: 'triangle', wallId: 'diagonal', edge: null, kind: 'door', wall: 'east', offsetRatio: .3, widthRatio: .15, confidence: .94 }, { id: 'isolated-window', roomId: null, wallId: 'isolated', edge: null, kind: 'window', wall: 'east', offsetRatio: .2, widthRatio: .3, confidence: .95 }], dimensions: [], annotations: [], warnings: [] });
  it('preserves a true diagonal room/opening and independent wall rather than their bounding rectangles', () => {
    const data = diagonal(), p = createRecognitionDraft(data, image, .01), room = p.rooms[0];
    expect(room.vertices).toEqual([{ x: 1, y: .8 }, { x: 6, y: .8 }, { x: 1, y: 4.8 }]);
    expect(roomArea(room)).toBeCloseTo(10); expect(room.width * room.depth).toBe(20);
    expect(room.doors[0].edge).toBe(1);
    const opening = openingSegment(room, room.doors[0])!;
    expect(opening.start.x).not.toBe(opening.end.x); expect(opening.start.y).not.toBe(opening.end.y);
    expect(p.freeWalls).toHaveLength(1); expect(p.freeWalls![0].windows).toHaveLength(1);
    expect(p.freeWalls![0].start).toEqual({ x: 7, y: 1.6 });
    expect(validateProject(p).filter(i => i.severity === 'error')).toEqual([]);
    expect(recognitionAmbiguities(data)).toEqual([]);
    expect(finishRecognitionDraft(p, data, [], true, true).rooms[0].vertices).toEqual(room.vertices);
  });
  it('derives a polygon only from a complete closed wall cycle regardless of segment order', () => {
    const data = diagonal(); data.rooms[0].vertices = null;
    data.walls.push({ id: 'top', roomId: 'triangle', start: { x: .1, y: .1 }, end: { x: .6, y: .1 }, confidence: .95 }, { id: 'left', roomId: 'triangle', start: { x: .1, y: .6 }, end: { x: .1, y: .1 }, confidence: .95 });
    expect(recognizedRoomVertices(data, data.rooms[0])).toHaveLength(3);
    const p = createRecognitionDraft(data, image, .01);
    expect(roomArea(p.rooms[0])).toBeCloseTo(10); expect(p.freeWalls).toHaveLength(1);
    expect(validateProject(p).filter(i => i.severity === 'error')).toEqual([]);
    data.walls = data.walls.filter(w => w.id !== 'left');
    const incomplete = createRecognitionDraft(data, image, .01);
    expect(incomplete.rooms).toHaveLength(0); expect(incomplete.freeWalls).toHaveLength(3);
    expect(incomplete.freeWalls!.find(w => w.id === 'diagonal')!.doors).toHaveLength(1);
    expect(incomplete.notes.join(' ')).toContain('no se inventó una habitación rectangular');
    expect(() => finishRecognitionDraft(incomplete, data, [], true, true)).toThrow('ambiguos');
  });
  it('uses explicit edge references, rejects nonexistent walls and self-crossing contours, and accepts old fixtures unchanged', () => {
    const data = diagonal(); data.openings[0] = { ...data.openings[0], wallId: null, edge: 1 };
    expect(createRecognitionDraft(data, image, .01).rooms[0].doors[0].edge).toBe(1);
    expect(() => parseRecognitionResult({ ...data, openings: [{ ...data.openings[0], wallId: 'missing' }] })).toThrow();
    expect(() => parseRecognitionResult({ ...data, openings: [{ ...data.openings[0], edge: 3 }] })).toThrow();
    expect(() => parseRecognitionResult({ ...data, rooms: [{ ...data.rooms[0], vertices: [{ x: .1, y: .1 }, { x: .6, y: .6 }, { x: .1, y: .6 }, { x: .6, y: .1 }] }] })).toThrow('Contorno');
    const legacy = fixture(); expect(parseRecognitionResult(legacy)).toEqual(legacy);
  });
  it('keeps cardinal openings from older rectangular detections even when all four wall segments were returned', () => {
    const data = fixture();
    data.walls.push({ id: 'east', roomId: 'room-a', start: { x: .5, y: .1 }, end: { x: .5, y: .6 }, confidence: .95 }, { id: 'south', roomId: 'room-a', start: { x: .5, y: .6 }, end: { x: .1, y: .6 }, confidence: .95 }, { id: 'west', roomId: 'room-a', start: { x: .1, y: .6 }, end: { x: .1, y: .1 }, confidence: .95 });
    const p = createRecognitionDraft(data, image, .01);
    expect(p.rooms[0].vertices).toBeUndefined(); expect(p.rooms[0].doors).toHaveLength(2); expect(p.rooms[1].doors).toHaveLength(1);
    expect(recognitionAmbiguities(data)).toEqual([]); expect(validateProject(p).filter(i => i.severity === 'error')).toEqual([]);
  });
  it('pairs an observed door on both sides of a diagonal partition without inventing additional doors', () => {
    const data = diagonal(); data.walls = [data.walls[0]]; data.openings = [data.openings[0]];
    data.rooms.push({ id: 'neighbor', name: 'Contiguo', bounds: { x: .1, y: .1, width: .5, depth: .5 }, vertices: [{ x: .6, y: .1 }, { x: .6, y: .6 }, { x: .1, y: .6 }], confidence: .95 });
    const p = createRecognitionDraft(data, image, .01);
    expect(p.rooms.map(r => r.doors.length)).toEqual([1, 1]);
    const a = openingSegment(p.rooms[0], p.rooms[0].doors[0])!, b = openingSegment(p.rooms[1], p.rooms[1].doors[0])!;
    expect(a.start.x).toBeCloseTo(b.end.x); expect(a.start.y).toBeCloseTo(b.end.y);
    expect(validateProject(p).filter(i => i.severity === 'error')).toEqual([]);
  });
  it('maps an indexed opening from a derived rectangle using the observed cycle order', () => {
    const data = fixture();
    data.walls = [
      { id: 'east', roomId: 'room-a', start: { x: .5, y: .1 }, end: { x: .5, y: .6 }, confidence: .95 },
      { id: 'south', roomId: 'room-a', start: { x: .5, y: .6 }, end: { x: .1, y: .6 }, confidence: .95 },
      { id: 'west', roomId: 'room-a', start: { x: .1, y: .6 }, end: { x: .1, y: .1 }, confidence: .95 },
      data.walls[0],
    ];
    data.openings = [{ ...data.openings[0], edge: 0, wallId: null }];
    const p = createRecognitionDraft(data, image, .01);
    expect(p.rooms[0].vertices).toBeUndefined();
    expect(p.rooms[0].doors[0]).toMatchObject({ wall: 'east', offset: 1, width: 1 });
    expect(p.rooms[0].doors[0].edge).toBeUndefined();
    expect(p.rooms[1].doors[0]).toMatchObject({ wall: 'west', offset: 1, width: 1 });
    expect(validateProject(p).filter(i => i.severity === 'error')).toEqual([]);
    data.openings[0].edge = 1;
    const reversed = createRecognitionDraft(data, image, .01);
    expect(reversed.rooms[0].doors[0]).toMatchObject({ wall: 'south', offset: 2, width: 1 });
    expect(reversed.rooms[0].doors[0].edge).toBeUndefined();
  });
});
