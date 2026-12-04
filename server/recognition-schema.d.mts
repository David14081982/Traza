export type RecognitionPoint = { x: number; y: number };
export type RecognizedRoom = { id: string; name: string; bounds: { x: number; y: number; width: number; depth: number }; vertices?: RecognitionPoint[] | null; confidence: number };
export type RecognizedWall = { id: string; roomId: string | null; start: RecognitionPoint; end: RecognitionPoint; confidence: number };
export type RecognizedOpening = { id: string; roomId: string | null; wallId?: string | null; edge?: number | null; kind: 'door' | 'window'; wall: 'north' | 'south' | 'east' | 'west'; offsetRatio: number; widthRatio: number; confidence: number };
export type RecognizedDimension = { id: string; roomId: string | null; axis: 'width' | 'depth' | 'reference'; start: RecognitionPoint; end: RecognitionPoint; valueM: number | null; source: 'written' | 'inferred' | 'missing'; label: string; confidence: number };
export type SketchRecognition = { coordinateSystem: 'normalized-image'; rooms: RecognizedRoom[]; walls: RecognizedWall[]; openings: RecognizedOpening[]; dimensions: RecognizedDimension[]; annotations: { text: string; confidence: number }[]; warnings: string[] };
export const RECOGNITION_SCHEMA: Record<string, unknown>;
export const RECOGNITION_INSTRUCTIONS: string;
export function validateRecognition(value: unknown): SketchRecognition;
