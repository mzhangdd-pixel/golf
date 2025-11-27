export interface Vector2 {
  x: number;
  y: number;
}

export enum TerrainType {
  TEE = 'TEE',
  FAIRWAY = 'FAIRWAY',
  ROUGH = 'ROUGH',
  BUNKER = 'BUNKER',
  WATER = 'WATER',
  GREEN = 'GREEN',
  HOLE = 'HOLE',
  TREE = 'TREE' // Added for rendering
}

export enum ClubType {
  WOOD = 'Driver',
  IRON = 'Iron',
  PUTTER = 'Putter'
}

export interface Ball {
  pos: Vector2;
  vel: Vector2;
  z: number;      // Height
  vz: number;     // Vertical velocity
  radius: number;
  inHole: boolean;
  lastStablePos: Vector2; // For water hazard reset
}

export interface TrailPoint {
  pos: Vector2;
  z: number;
  opacity: number;
}

export interface Particle {
  id: number;
  pos: Vector2;
  vel: Vector2;
  life: number;
  maxLife: number;
  color: string;
  size: number;
}

export interface GameState {
  holeNumber: number;
  par: number;
  strokes: number;
  wind: Vector2;
  isAiming: boolean;
  isMoving: boolean;
  dragStart: Vector2 | null;
  dragCurrent: Vector2 | null;
  cameraOffset: Vector2;
  gameOver: boolean;
  scoreCard: number[];
}

export interface TerrainShape {
  type: TerrainType;
  path: Vector2[]; // Polygon points
  bounds?: { minX: number; minY: number; maxX: number; maxY: number }; // AABB for optimization
}

export interface Course {
  shapes: TerrainShape[];
  startPos: Vector2;
  holePos: Vector2;
  par: number;
  trees: Vector2[]; // Positions of trees
  bounds: { minX: number; minY: number; maxX: number; maxY: number }; // Course boundaries for minimap
}