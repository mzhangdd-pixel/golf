import { ClubType, TerrainType } from './types';

export const PHYSICS = {
  GRAVITY: 0.5,
  FRICTION_GROUND: 0.97, // Base friction
  FRICTION_AIR: 0.995,   // Air resistance
  VELOCITY_STOP_THRESHOLD: 0.08,
  MAX_POWER: 25,
  POWER_MULTIPLIER: 0.15,
};

export const TERRAIN_FRICTION: Record<TerrainType, number> = {
  [TerrainType.TEE]: 0.96,
  [TerrainType.FAIRWAY]: 0.96,
  [TerrainType.ROUGH]: 0.85, // High drag
  [TerrainType.BUNKER]: 0.70, // Very high drag
  [TerrainType.GREEN]: 0.985, // Smooth rolling
  [TerrainType.WATER]: 0,     // Instant stop/reset
  [TerrainType.HOLE]: 0,
  [TerrainType.TREE]: 0.5,    // Trees are obstacles
};

// Wood: 100y. PowerMod adjusted for v^2 scaling.
// Iron: 65y. Low bounce.
// Putter: 15y.
export const CLUB_STATS = {
  [ClubType.WOOD]: {
    loft: 8,
    powerMod: 0.90, // Adjusted to achieve ~100 distance
    maxDist: 100,
    color: '#ef4444',
    bounce: 0.45 // Standard bounce
  },
  [ClubType.IRON]: {
    loft: 12,
    powerMod: 0.58, // Adjusted to achieve ~65 distance
    maxDist: 65,
    color: '#3b82f6',
    bounce: 0.15 // Very low bounce (stops fast)
  },
  [ClubType.PUTTER]: {
    loft: 0,
    powerMod: 0.25, // Adjusted to achieve ~15 distance
    maxDist: 15,
    color: '#fbbf24',
    bounce: 0.1 // No bounce
  },
};

export const COLORS = {
  [TerrainType.TEE]: '#166534',
  [TerrainType.FAIRWAY]: '#4ade80',
  [TerrainType.ROUGH]: '#14532d',
  [TerrainType.BUNKER]: '#fde047',
  [TerrainType.WATER]: '#3b82f6',
  [TerrainType.GREEN]: '#86efac',
  [TerrainType.HOLE]: '#000000',
  [TerrainType.TREE]: '#14532d',
};

export const HOLE_RADIUS = 12;
export const BALL_RADIUS = 5;
export const GENERATION_PARAMS = {
  LENGTH_MIN: 1200,
  LENGTH_MAX: 2000,
  WIDTH: 300,
};