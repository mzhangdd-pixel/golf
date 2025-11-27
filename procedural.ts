import { Course, TerrainShape, TerrainType, Vector2 } from '../types';
import { Vec2, isPointInPoly } from './vector.ts';
import { GENERATION_PARAMS } from '../constants';

// Helper to create circle polygon
const createCirclePoly = (center: Vector2, radius: number, segments: number = 16): Vector2[] => {
  const points: Vector2[] = [];
  for (let i = 0; i < segments; i++) {
    const angle = (i / segments) * Math.PI * 2;
    points.push({
      x: center.x + Math.cos(angle) * radius,
      y: center.y + Math.sin(angle) * radius
    });
  }
  return points;
};

// Helper to create rough/organic shapes
const createNoisyPoly = (center: Vector2, radiusX: number, radiusY: number, noise: number = 20): Vector2[] => {
  const points: Vector2[] = [];
  const segments = 24; // Increased segments for smoother look
  for (let i = 0; i < segments; i++) {
    const angle = (i / segments) * Math.PI * 2;
    const rNoise = (Math.random() - 0.5) * noise;
    // Add some second harmonic for more organic shape
    const rNoise2 = Math.sin(angle * 3) * (noise * 0.3);
    
    points.push({
      x: center.x + Math.cos(angle) * (radiusX + rNoise + rNoise2),
      y: center.y + Math.sin(angle) * (radiusY + rNoise + rNoise2)
    });
  }
  return points;
};

// Randomly select par based on probabilities: Par 3 (25%), Par 4 (45%), Par 5 (30%)
const selectPar = (): number => {
  const rand = Math.random();
  if (rand < 0.25) return 3;      // 25% chance
  if (rand < 0.70) return 4;      // 45% chance (0.25 + 0.45 = 0.70)
  return 5;                        // 30% chance
};

export const generateCourse = (difficulty: number = 1): Course => {
  const shapes: TerrainShape[] = [];

  // Determine par for this hole
  const par = selectPar();

  // Adjust length based on par
  let lengthMin = GENERATION_PARAMS.LENGTH_MIN;
  let lengthMax = GENERATION_PARAMS.LENGTH_MAX;

  if (par === 3) {
    lengthMin = 800;
    lengthMax = 1200;
  } else if (par === 4) {
    lengthMin = 1200;
    lengthMax = 1800;
  } else { // par === 5
    lengthMin = 1800;
    lengthMax = 2400;
  }

  // 1. Define Spine (Fairway Path)
  const length = Vec2.random(lengthMin, lengthMax);
  const directionAngle = (Math.random() - 0.5) * 1.5;
  const startPos = { x: 0, y: 0 };
  
  // Calculate end position (Hole)
  const holePos = {
    x: startPos.x + Math.cos(directionAngle - 0.2) * length,
    y: startPos.y + Math.sin(directionAngle - 0.2) * length
  };

  // 3. Create Fairway (Series of connected shapes along the path)
  const numSegments = 10;
  const fairwayWidth = 140;
  
  let minX = startPos.x, maxX = startPos.x, minY = startPos.y, maxY = startPos.y;

  for (let i = 0; i <= numSegments; i++) {
    const t = i / numSegments;
    // Bezier-ish curve point
    const curveOffset = Math.sin(t * Math.PI) * (Math.random() * 300 - 150); 
    const pos = Vec2.lerp(startPos, holePos, t);
    pos.x += Math.cos(directionAngle + Math.PI/2) * curveOffset;
    pos.y += Math.sin(directionAngle + Math.PI/2) * curveOffset;

    // Add Fairway blob
    const fwPoly = createNoisyPoly(pos, fairwayWidth * (0.8 + Math.random()*0.4), fairwayWidth * (0.8 + Math.random()*0.4), 30);
    shapes.push({
      type: TerrainType.FAIRWAY,
      path: fwPoly
    });

    // Update bounds
    fwPoly.forEach(p => {
        minX = Math.min(minX, p.x);
        maxX = Math.max(maxX, p.x);
        minY = Math.min(minY, p.y);
        maxY = Math.max(maxY, p.y);
    });

    // 4. Random Hazards (Water/Bunker) - Reduced frequency
    if (i > 1 && i < numSegments - 1) {
        // Reduced generation attempts (halved frequency)
        for (let h = 0; h < 3; h++) {
            if (Math.random() > 0.775) { // Changed from 0.55 to 0.775 (halved probability)
                // Add Bunker
                const bunkerOffset = (Math.random() - 0.5) * fairwayWidth * 2.2;
                const bunkerPos = {
                    x: pos.x + Math.cos(directionAngle + Math.PI/2) * bunkerOffset,
                    y: pos.y + Math.sin(directionAngle + Math.PI/2) * bunkerOffset
                };
                const bunkerPoly = createNoisyPoly(bunkerPos, 40, 35, 10);
                shapes.push({
                    type: TerrainType.BUNKER,
                    path: bunkerPoly
                });
                bunkerPoly.forEach(p => {
                    minX = Math.min(minX, p.x);
                    maxX = Math.max(maxX, p.x);
                    minY = Math.min(minY, p.y);
                    maxY = Math.max(maxY, p.y);
                });
            }
            if (Math.random() > 0.875) { // Changed from 0.75 to 0.875 (halved probability)
                // Add Water
                 const waterOffset = (Math.random() > 0.5 ? 1 : -1) * (fairwayWidth * 1.5);
                 const waterPos = {
                    x: pos.x + Math.cos(directionAngle + Math.PI/2) * waterOffset,
                    y: pos.y + Math.sin(directionAngle + Math.PI/2) * waterOffset
                };
                 const waterPoly = createNoisyPoly(waterPos, 80, 70, 25);
                 shapes.push({
                    type: TerrainType.WATER,
                    path: waterPoly
                });
                waterPoly.forEach(p => {
                    minX = Math.min(minX, p.x);
                    maxX = Math.max(maxX, p.x);
                    minY = Math.min(minY, p.y);
                    maxY = Math.max(maxY, p.y);
                });
            }
        }
    }
  }

  // 5. Green
  const greenRadius = 90; // Slightly larger green
  const greenPoly = createCirclePoly(holePos, greenRadius, 32);
  shapes.push({
    type: TerrainType.GREEN,
    path: greenPoly
  });
  greenPoly.forEach(p => {
      minX = Math.min(minX, p.x);
      maxX = Math.max(maxX, p.x);
      minY = Math.min(minY, p.y);
      maxY = Math.max(maxY, p.y);
  });

  // 6. Tee Box
  const teePoly = [
      { x: startPos.x - 20, y: startPos.y - 20 },
      { x: startPos.x + 20, y: startPos.y - 20 },
      { x: startPos.x + 20, y: startPos.y + 20 },
      { x: startPos.x - 20, y: startPos.y + 20 },
  ];
  shapes.push({
    type: TerrainType.TEE,
    path: teePoly
  });
  
  // Expand bounds slightly for buffer
  const bounds = {
      minX: minX - 200,
      maxX: maxX + 200,
      minY: minY - 200,
      maxY: maxY + 200
  };

  // 7. Generate Trees
  const trees: Vector2[] = [];
  const treeSpacing = 60;
  
  // Simple grid based generation with randomness
  for (let x = bounds.minX; x < bounds.maxX; x += treeSpacing) {
      for (let y = bounds.minY; y < bounds.maxY; y += treeSpacing) {
          const jitterX = (Math.random() - 0.5) * 40;
          const jitterY = (Math.random() - 0.5) * 40;
          const treePos = { x: x + jitterX, y: y + jitterY };
          
          // Check if tree is inside any shape (we don't want trees on fairway/green/water/bunker/tee)
          let insideShape = false;
          // Optimization: Check dist to spine first? No, just loop shapes.
          // We can skip checking every single shape if we are far away, but for < 100 shapes it's fine.
          
          for (const shape of shapes) {
               // Simple bounding box check first for speed
               // Note: This is a loose check, isPointInPoly is better
               if (isPointInPoly(treePos, shape.path)) {
                   insideShape = true;
                   break;
               }
          }
          
          // Also clear area around hole and start explicitly
          if (!insideShape) {
              if (Vec2.dist(treePos, startPos) < 100) insideShape = true;
              if (Vec2.dist(treePos, holePos) < 150) insideShape = true;
          }

          if (!insideShape) {
              trees.push(treePos);
          }
      }
  }

  return {
    shapes,
    startPos,
    holePos,
    par,
    trees,
    bounds
  };
};