import { describe, expect, it } from 'vitest';
import { getWallSegments, validateProject } from './engine';
import { createRecognitionDraft, dimensionScale, finishRecognitionDraft, parseRecognitionResult, recognitionAmbiguities, referenceScale, scaleDisagreements, type SketchRecognition } from './recognition';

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
  it('exposes conflicting written scales and unsupported diagonal walls', () => {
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
