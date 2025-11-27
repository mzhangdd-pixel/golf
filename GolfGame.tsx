/// <reference lib="dom" />
import React, { useRef, useEffect, useState } from 'react';
import {
  Vector2, Ball, GameState, TerrainType, ClubType, Particle, Course, TrailPoint
} from './types';
import { PHYSICS, TERRAIN_FRICTION, COLORS, HOLE_RADIUS, BALL_RADIUS, CLUB_STATS } from './constants';
import { Vec2, isPointInPoly } from './vector';
import { generateCourse } from './procedural';
import { Wind, Flag, Target, MapPin, RotateCcw, Map as MapIcon, Ban } from 'lucide-react';

const GolfGame: React.FC = () => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const requestRef = useRef<number>(0);
  
  // Game State Refs
  const ballRef = useRef<Ball>({ 
    pos: { x: 0, y: 0 }, 
    vel: { x: 0, y: 0 }, 
    z: 0, 
    vz: 0,
    radius: BALL_RADIUS,
    inHole: false,
    lastStablePos: { x: 0, y: 0 }
  });
  
  const trailRef = useRef<TrailPoint[]>([]);
  const particlesRef = useRef<Particle[]>([]);
  const courseRef = useRef<Course>(generateCourse());
  const cameraRef = useRef<Vector2>({ x: 0, y: 0 });
  const dragRef = useRef<{ start: Vector2 | null, current: Vector2 | null }>({ start: null, current: null });

  // Patterns
  const patternsRef = useRef<Record<string, CanvasPattern | null>>({});

  // React State for UI
  const [gameState, setGameState] = useState<Partial<GameState>>({
    holeNumber: 1,
    par: courseRef.current.par,
    strokes: 0,
    wind: Vec2.mult({ x: Vec2.random(-1, 1), y: Vec2.random(-1, 1) }, 0.5),
    gameOver: false,
    isMoving: false,
  });
  
  const [selectedClub, setSelectedClub] = useState<ClubType>(ClubType.WOOD);
  const [minimapVisible, setMinimapVisible] = useState(true);
  const [isOnGreen, setIsOnGreen] = useState(false);
  const [trajectoryMode, setTrajectoryMode] = useState(false); // Trajectory aim line toggle
  const [zoomLevel, setZoomLevel] = useState(1); // Zoom level (0.5 to 2)

  // --- Initialization & Patterns ---
  useEffect(() => {
    // Generate textures
    const createPattern = (color: string, type: 'noise' | 'stripes' | 'dots') => {
        const pCanvas = document.createElement('canvas');
        const pCtx = pCanvas.getContext('2d');
        if (!pCtx) return null;

        if (type === 'noise') {
            pCanvas.width = 64;
            pCanvas.height = 64;
            pCtx.fillStyle = color;
            pCtx.fillRect(0, 0, 64, 64);
            for(let i=0; i<400; i++) {
                pCtx.fillStyle = `rgba(0,0,0,${Math.random() * 0.1})`;
                pCtx.fillRect(Math.random()*64, Math.random()*64, 2, 2);
            }
        } else if (type === 'stripes') {
            pCanvas.width = 40;
            pCanvas.height = 40;
            pCtx.fillStyle = color;
            pCtx.fillRect(0,0,40,40);
            pCtx.fillStyle = "rgba(255,255,255,0.05)";
            pCtx.fillRect(0, 0, 20, 40);
        } else if (type === 'dots') {
             pCanvas.width = 20;
             pCanvas.height = 20;
             pCtx.fillStyle = color;
             pCtx.fillRect(0,0,20,20);
             pCtx.fillStyle = "rgba(0,0,0,0.1)";
             pCtx.beginPath();
             pCtx.arc(10, 10, 2, 0, Math.PI*2);
             pCtx.fill();
        }

        return pCtx.createPattern(pCanvas, 'repeat');
    };

    if (canvasRef.current) {
        const ctx = canvasRef.current.getContext('2d');
        if (ctx) {
            patternsRef.current = {
                [TerrainType.FAIRWAY]: createPattern(COLORS[TerrainType.FAIRWAY], 'stripes'),
                [TerrainType.ROUGH]: createPattern(COLORS[TerrainType.ROUGH], 'noise'),
                [TerrainType.BUNKER]: createPattern(COLORS[TerrainType.BUNKER], 'dots'),
                [TerrainType.TEE]: createPattern(COLORS[TerrainType.TEE], 'noise'),
            };
        }
    }
  }, []);

  // --- Helpers ---
  const getTerrainAt = (pos: Vector2): TerrainType => {
    // Check Green first
    const green = courseRef.current.shapes.find(s => s.type === TerrainType.GREEN);
    if (green && isPointInPoly(pos, green.path)) return TerrainType.GREEN;

    // Check Tee
    const tee = courseRef.current.shapes.find(s => s.type === TerrainType.TEE);
    if (tee && isPointInPoly(pos, tee.path)) return TerrainType.TEE;

    // Check Hazards
    const hazards = courseRef.current.shapes.filter(s => s.type === TerrainType.WATER || s.type === TerrainType.BUNKER);
    for (const h of hazards) {
      if (isPointInPoly(pos, h.path)) return h.type;
    }

    // Check Fairway
    const fairways = courseRef.current.shapes.filter(s => s.type === TerrainType.FAIRWAY);
    for (const f of fairways) {
      if (isPointInPoly(pos, f.path)) return TerrainType.FAIRWAY;
    }

    return TerrainType.ROUGH;
  };

  // Calculate actual max distance for a club at full power
  const calculateMaxDistance = (club: ClubType): number => {
    const stats = CLUB_STATS[club];
    const maxPower = 250; // Full drag distance
    const force = maxPower * PHYSICS.POWER_MULTIPLIER * stats.powerMod;
    const velocity = { x: force, y: 0 }; // Horizontal
    const vz = force * (stats.loft / 10);

    let simPos = { x: 0, y: 0 };
    let simVel = { ...velocity };
    let simZ = 0;
    let simVz = vz;

    const maxSteps = 1000;
    let step = 0;

    while (step < maxSteps) {
      simPos = Vec2.add(simPos, simVel);

      if (simZ > 0 || simVz > 0) {
        simZ += simVz;
        simVz -= PHYSICS.GRAVITY;
        simVel = Vec2.mult(simVel, PHYSICS.FRICTION_AIR);

        if (simZ <= 0) {
          simZ = 0;
          // For Wood and Iron: first landing
          if (club !== ClubType.PUTTER && Math.abs(simVz) > 2) {
            simVz = -simVz * stats.bounce;
            simVel = Vec2.mult(simVel, 0.65);
          } else {
            simVz = 0;
            if (club !== ClubType.PUTTER) break; // Wood/Iron: stop at first landing
          }
        }
      }

      // Ground rolling (for putter, continue until stop)
      if (simZ <= 0 && simVz === 0) {
        const friction = club === ClubType.PUTTER ? 0.99 : 0.96; // Assume fairway/green
        simVel = Vec2.mult(simVel, friction);

        if (Vec2.mag(simVel) < PHYSICS.VELOCITY_STOP_THRESHOLD) {
          break;
        }
      }

      step++;
    }

    return Math.round(Vec2.mag(simPos));
  };

  const spawnParticles = (pos: Vector2, color: string, count: number = 10, type: 'splash' | 'dust' | 'confetti' = 'dust') => {
    for (let i = 0; i < count; i++) {
      particlesRef.current.push({
        id: Math.random(),
        pos: { ...pos },
        vel: { 
            x: (Math.random() - 0.5) * (type === 'splash' ? 3 : 5), 
            y: (Math.random() - 0.5) * (type === 'splash' ? 3 : 5) 
        },
        life: 1.0,
        maxLife: 1.0,
        color: color,
        size: Math.random() * (type === 'confetti' ? 4 : 3) + 1
      });
    }
  };

  const resetBall = () => {
    const ball = ballRef.current;
    ball.pos = { ...ball.lastStablePos };
    ball.vel = { x: 0, y: 0 };
    ball.z = 0;
    ball.vz = 0;
    trailRef.current = [];
    setGameState(prev => ({ ...prev, strokes: (prev.strokes || 0) + 1, isMoving: false }));
  };

  const nextHole = () => {
    courseRef.current = generateCourse();
    
    ballRef.current = {
      pos: { ...courseRef.current.startPos },
      vel: { x: 0, y: 0 },
      z: 0,
      vz: 0,
      radius: BALL_RADIUS,
      inHole: false,
      lastStablePos: { ...courseRef.current.startPos }
    };
    trailRef.current = [];
    
    // Reset camera immediately
    cameraRef.current = Vec2.sub(ballRef.current.pos, { x: window.innerWidth / 2, y: window.innerHeight / 2 });

    setGameState({
      holeNumber: (gameState.holeNumber || 1) + 1,
      par: courseRef.current.par,
      strokes: 0,
      wind: Vec2.mult({ x: Math.random() - 0.5, y: Math.random() - 0.5 }, 2),
      gameOver: false,
      isMoving: false,
    });
    setSelectedClub(ClubType.WOOD);
    setIsOnGreen(false);
  };

  // --- Update Loop ---
  const update = () => {
    const ball = ballRef.current;
    
    // Trail Logic
    if (Vec2.mag(ball.vel) > 0.5 || ball.z > 0) {
        trailRef.current.push({ pos: { ...ball.pos }, z: ball.z, opacity: 1.0 });
        if (trailRef.current.length > 40) trailRef.current.shift();
    }
    // Fade trail
    trailRef.current.forEach(t => t.opacity -= 0.015);
    trailRef.current = trailRef.current.filter(t => t.opacity > 0);

    // Physics
    if (!ball.inHole) {
      ball.pos = Vec2.add(ball.pos, ball.vel);

      // BOUNDARY AIR WALLS (Map Edges)
      const bounds = courseRef.current.bounds;
      const wallDamping = 0.5;

      // Check Left
      if (ball.pos.x < bounds.minX + ball.radius) {
          ball.pos.x = bounds.minX + ball.radius;
          ball.vel.x *= -wallDamping;
          spawnParticles(ball.pos, '#ef4444', 5, 'dust');
      }
      // Check Right
      else if (ball.pos.x > bounds.maxX - ball.radius) {
          ball.pos.x = bounds.maxX - ball.radius;
          ball.vel.x *= -wallDamping;
          spawnParticles(ball.pos, '#ef4444', 5, 'dust');
      }

      // Check Top
      if (ball.pos.y < bounds.minY + ball.radius) {
          ball.pos.y = bounds.minY + ball.radius;
          ball.vel.y *= -wallDamping;
          spawnParticles(ball.pos, '#ef4444', 5, 'dust');
      }
      // Check Bottom
      else if (ball.pos.y > bounds.maxY - ball.radius) {
          ball.pos.y = bounds.maxY - ball.radius;
          ball.vel.y *= -wallDamping;
          spawnParticles(ball.pos, '#ef4444', 5, 'dust');
      }
      
      // Height / Z-axis
      if (ball.z > 0 || ball.vz > 0) {
        ball.z += ball.vz;
        ball.vz -= PHYSICS.GRAVITY;
        
        // Wind (reduced influence)
        if (ball.z > 0 && gameState.wind) {
           ball.vel.x += gameState.wind.x * 0.002;
           ball.vel.y += gameState.wind.y * 0.002;
        }

        // Bounce
        if (ball.z <= 0) {
           ball.z = 0;
           if (Math.abs(ball.vz) > 2) {
             // Dynamic Bounce based on Club (Iron has less bounce)
             const bounceFactor = CLUB_STATS[selectedClub]?.bounce || 0.45;
             ball.vz = -ball.vz * bounceFactor; 
             ball.vel = Vec2.mult(ball.vel, 0.65);
             
             const terrain = getTerrainAt(ball.pos);
             if (terrain === TerrainType.BUNKER) spawnParticles(ball.pos, '#fde047', 8, 'dust');
             if (terrain === TerrainType.FAIRWAY) spawnParticles(ball.pos, '#86efac', 5, 'dust');
           } else {
             ball.vz = 0;
           }
           
           const terrain = getTerrainAt(ball.pos);
           if (terrain === TerrainType.WATER) {
              spawnParticles(ball.pos, '#60a5fa', 25, 'splash');
              resetBall(); 
           }
        }
      } 
      
      // Ground Physics
      if (ball.z <= 0) {
        const terrain = getTerrainAt(ball.pos);
        
        // Green Logic
        if (terrain === TerrainType.GREEN) {
            if (!isOnGreen) setIsOnGreen(true); // State update for UI
            
            const distToHole = Vec2.dist(ball.pos, courseRef.current.holePos);
            if (distToHole < HOLE_RADIUS * 0.8 && Vec2.mag(ball.vel) < 8) {
                ball.inHole = true;
                ball.vel = { x: 0, y: 0 };
                ball.pos = courseRef.current.holePos;
                setGameState(prev => ({ ...prev, gameOver: true, isMoving: false }));
                spawnParticles(ball.pos, '#ffffff', 50, 'confetti');
                spawnParticles(ball.pos, '#fcd34d', 30, 'confetti');
            }
        } else {
            if (isOnGreen) setIsOnGreen(false);
        }
        
        if (!ball.inHole) {
            let friction = TERRAIN_FRICTION[terrain];
            // If strictly using Putter on Green, smooth roll
            if (selectedClub === ClubType.PUTTER && terrain === TerrainType.GREEN) friction = 0.99; 
            
            ball.vel = Vec2.mult(ball.vel, friction);

            if (terrain === TerrainType.WATER) {
               spawnParticles(ball.pos, '#60a5fa', 25, 'splash');
               resetBall();
            }
        }
      }

      // Stop
      if (Vec2.mag(ball.vel) < PHYSICS.VELOCITY_STOP_THRESHOLD && ball.z <= 0 && ball.vz === 0) {
         if (Vec2.mag(ball.vel) > 0) {
            ball.vel = { x: 0, y: 0 };
            
            const terrain = getTerrainAt(ball.pos);
            const dist = Vec2.dist(ball.pos, courseRef.current.holePos);
            
            ball.lastStablePos = { ...ball.pos }; 
            setGameState(prev => ({ ...prev, isMoving: false }));

            // Auto-Club Selection & Restriction
            if (terrain === TerrainType.GREEN) {
                setSelectedClub(ClubType.PUTTER);
                setIsOnGreen(true);
            } else {
                setIsOnGreen(false);
                // Smart auto-select if not on green (based on new distances: Wood=100y, Iron=65y, Putter=15y)
                if (dist < 40) setSelectedClub(ClubType.PUTTER);
                else if (dist < 85) setSelectedClub(ClubType.IRON);
                else setSelectedClub(ClubType.WOOD);
            }
         }
      } else {
         if (!gameState.isMoving && Vec2.mag(ball.vel) > 0) {
            setGameState(prev => ({ ...prev, isMoving: true }));
         }
      }
    }

    // Particles
    particlesRef.current.forEach(p => {
        p.pos = Vec2.add(p.pos, p.vel);
        p.life -= 0.02;
    });
    particlesRef.current = particlesRef.current.filter(p => p.life > 0);

    // Camera
    const targetCam = Vec2.sub(ballRef.current.pos, { 
      x: window.innerWidth / 2, 
      y: window.innerHeight / 2 
    });
    cameraRef.current = Vec2.lerp(cameraRef.current, targetCam, 0.08); // Slightly smoother
  };

  const draw = (ctx: CanvasRenderingContext2D) => {
    ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
    
    // Background (Deep Rough)
    ctx.fillStyle = patternsRef.current[TerrainType.ROUGH] || COLORS[TerrainType.ROUGH];
    ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);

    ctx.save();
    // Apply zoom
    const centerX = ctx.canvas.width / 2;
    const centerY = ctx.canvas.height / 2;
    ctx.translate(centerX, centerY);
    ctx.scale(zoomLevel, zoomLevel);
    ctx.translate(-centerX, -centerY);

    ctx.translate(-cameraRef.current.x, -cameraRef.current.y);

    const shapes = courseRef.current.shapes;
    
    // Generic Polygon Drawer
    const drawPoly = (pts: Vector2[], fillStyle: string | CanvasPattern | CanvasGradient, stroke: boolean = false, blur: boolean = false) => {
        ctx.beginPath();
        if (pts.length > 0) {
            ctx.moveTo(pts[0].x, pts[0].y);
            for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
            ctx.closePath();
            
            if (blur) {
                ctx.shadowColor = "rgba(0,0,0,0.3)";
                ctx.shadowBlur = 15;
            }

            ctx.fillStyle = fillStyle;
            ctx.fill();
            
            if (blur) {
                ctx.shadowBlur = 0;
            }

            if (stroke) {
                ctx.strokeStyle = "rgba(0,0,0,0.1)";
                ctx.lineWidth = 1;
                ctx.stroke();
            }
        }
    };

    // Draw Layers
    
    // 1. Fairways
    shapes.filter(s => s.type === TerrainType.FAIRWAY).forEach(s => {
        drawPoly(s.path, patternsRef.current[TerrainType.FAIRWAY] || COLORS[TerrainType.FAIRWAY], true, true);
    });

    // 2. Hazards
    shapes.filter(s => s.type === TerrainType.BUNKER).forEach(s => {
        drawPoly(s.path, patternsRef.current[TerrainType.BUNKER] || COLORS[TerrainType.BUNKER], true);
        // Inner shadow for depth
        ctx.strokeStyle = "rgba(0,0,0,0.1)";
        ctx.lineWidth = 2;
        ctx.stroke();
    });
    
    shapes.filter(s => s.type === TerrainType.WATER).forEach(s => {
        // Water Gradient
        const gradient = ctx.createLinearGradient(s.path[0].x, s.path[0].y, s.path[0].x + 50, s.path[0].y + 50);
        gradient.addColorStop(0, '#3b82f6');
        gradient.addColorStop(1, '#2563eb');
        drawPoly(s.path, gradient, false, true);
        
        // Water reflection/specular
        ctx.save();
        ctx.clip();
        ctx.fillStyle = "rgba(255,255,255,0.1)";
        ctx.beginPath();
        ctx.arc(s.path[0].x, s.path[0].y, 40, 0, Math.PI*2);
        ctx.fill();
        ctx.restore();
    });

    // 3. Green
    shapes.filter(s => s.type === TerrainType.GREEN).forEach(s => {
         // Radial gradient for green
         const center = courseRef.current.holePos;
         const grad = ctx.createRadialGradient(center.x, center.y, 10, center.x, center.y, 90);
         grad.addColorStop(0, '#86efac');
         grad.addColorStop(1, '#4ade80');
         
         drawPoly(s.path, grad, false, true);

         // Grid
         ctx.save();
         ctx.clip();
         ctx.strokeStyle = "rgba(255,255,255,0.1)";
         ctx.lineWidth = 1;
         const bounds = { minX: Math.min(...s.path.map(p=>p.x)), maxX: Math.max(...s.path.map(p=>p.x)), minY: Math.min(...s.path.map(p=>p.y)), maxY: Math.max(...s.path.map(p=>p.y)) };
         for(let x=bounds.minX; x<bounds.maxX; x+=25) { ctx.beginPath(); ctx.moveTo(x, bounds.minY); ctx.lineTo(x, bounds.maxY); ctx.stroke(); }
         for(let y=bounds.minY; y<bounds.maxY; y+=25) { ctx.beginPath(); ctx.moveTo(bounds.minX, y); ctx.lineTo(bounds.maxX, y); ctx.stroke(); }
         ctx.restore();
         
         // Green Fringe
         ctx.strokeStyle = "#22c55e";
         ctx.lineWidth = 2;
         ctx.stroke();
    });

    // 4. Tee
    shapes.filter(s => s.type === TerrainType.TEE).forEach(s => {
        drawPoly(s.path, patternsRef.current[TerrainType.TEE] || COLORS[TerrainType.TEE]);
        // Tee markers
        const b = s.path;
        ctx.fillStyle = "white";
        ctx.beginPath(); ctx.arc(b[0].x + 5, b[0].y + 20, 3, 0, Math.PI*2); ctx.fill();
        ctx.beginPath(); ctx.arc(b[1].x - 5, b[1].y + 20, 3, 0, Math.PI*2); ctx.fill();
    });

    // Draw Boundary Walls (Air Wall)
    const bounds = courseRef.current.bounds;
    ctx.save();
    ctx.strokeStyle = `rgba(239, 68, 68, ${0.3 + Math.sin(Date.now() / 200) * 0.1})`; // Red pulse
    ctx.lineWidth = 4;
    ctx.setLineDash([20, 20]);
    ctx.lineDashOffset = -Date.now() / 10;
    ctx.strokeRect(bounds.minX, bounds.minY, bounds.maxX - bounds.minX, bounds.maxY - bounds.minY);
    ctx.restore();

    // 5. Trees
    courseRef.current.trees.forEach(tree => {
        // Draw only if on screen (optimization)
        if (tree.x > cameraRef.current.x - 50 && tree.x < cameraRef.current.x + ctx.canvas.width + 50 &&
            tree.y > cameraRef.current.y - 50 && tree.y < cameraRef.current.y + ctx.canvas.height + 50) {
            
            // Tree Shadow
            ctx.fillStyle = "rgba(0,0,0,0.2)";
            ctx.beginPath();
            ctx.arc(tree.x + 5, tree.y + 5, 14, 0, Math.PI*2);
            ctx.fill();

            // Tree Body
            ctx.fillStyle = "#14532d";
            ctx.beginPath();
            ctx.arc(tree.x, tree.y, 12, 0, Math.PI*2);
            ctx.fill();
            
            // Tree Highlight
            ctx.fillStyle = "#166534";
            ctx.beginPath();
            ctx.arc(tree.x - 3, tree.y - 3, 8, 0, Math.PI*2);
            ctx.fill();
        }
    });

    // 6. Hole
    const holePos = courseRef.current.holePos;
    ctx.beginPath();
    ctx.arc(holePos.x, holePos.y, HOLE_RADIUS, 0, Math.PI * 2);
    ctx.fillStyle = COLORS[TerrainType.HOLE];
    ctx.fill();
    // Shadow inside hole
    ctx.strokeStyle = "rgba(0,0,0,0.3)";
    ctx.lineWidth = 2;
    ctx.stroke();

    if (!ballRef.current.inHole) {
        // Flag pole
        ctx.beginPath();
        ctx.moveTo(holePos.x, holePos.y);
        ctx.lineTo(holePos.x, holePos.y - 50);
        ctx.lineWidth = 3;
        ctx.strokeStyle = '#fff';
        ctx.stroke();
        // Flag
        ctx.beginPath();
        ctx.moveTo(holePos.x, holePos.y - 50);
        ctx.lineTo(holePos.x + 20, holePos.y - 42);
        ctx.lineTo(holePos.x, holePos.y - 35);
        ctx.fillStyle = '#ef4444';
        ctx.fill();
    }

    // 7. Ball Trail - Enhanced with gradient
    if (trailRef.current.length > 1) {
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        for (let i = 0; i < trailRef.current.length - 1; i++) {
            const p1 = trailRef.current[i];
            const p2 = trailRef.current[i + 1];

            ctx.beginPath();
            ctx.moveTo(p1.pos.x, p1.pos.y - p1.z);
            ctx.lineTo(p2.pos.x, p2.pos.y - p2.z);

            // Dynamic width based on height (perspective)
            const width = 2 + (p1.z / 30);
            ctx.lineWidth = width;

            // Gradient trail color (white to cyan based on height)
            const heightFactor = Math.min(p1.z / 100, 1);
            const r = 255;
            const g = 255 - (heightFactor * 95);
            const b = 255 - (heightFactor * 0);
            ctx.strokeStyle = `rgba(${r}, ${g}, ${b}, ${p1.opacity * 0.7})`;

            // Add glow for high trails
            if (p1.z > 20) {
                ctx.shadowColor = `rgba(96, 165, 250, ${p1.opacity * 0.4})`;
                ctx.shadowBlur = 4;
            }
            ctx.stroke();
            ctx.shadowBlur = 0;
        }
    }

    // 8. Particles
    particlesRef.current.forEach(p => {
        ctx.globalAlpha = p.life;
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(p.pos.x, p.pos.y, p.size, 0, Math.PI * 2);
        ctx.fill();
        ctx.globalAlpha = 1.0;
    });

    // 9. Ball
    const ball = ballRef.current;
    if (!ball.inHole) {
        // Shadow
        const shadowScale = Math.max(0.2, 1 - (ball.z / 150));
        ctx.fillStyle = `rgba(0,0,0,${0.3 * shadowScale})`;
        ctx.beginPath();
        ctx.ellipse(ball.pos.x, ball.pos.y, ball.radius * shadowScale * 1.2, ball.radius * shadowScale * 0.7, 0, 0, Math.PI*2);
        ctx.fill();

        // Ball Body
        const visualY = ball.pos.y - ball.z;
        const visualScale = 1 + (ball.z / 200);
        const r = ball.radius * visualScale;

        // Main Ball Gradient
        const grad = ctx.createRadialGradient(ball.pos.x - r*0.3, visualY - r*0.3, r*0.2, ball.pos.x, visualY, r);
        grad.addColorStop(0, '#ffffff');
        grad.addColorStop(1, '#cbd5e1'); // light slate for shading
        
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(ball.pos.x, visualY, r, 0, Math.PI * 2);
        ctx.fill();

        // Dimples (Subtle dots)
        // Clip to ball
        ctx.save();
        ctx.beginPath();
        ctx.arc(ball.pos.x, visualY, r, 0, Math.PI * 2);
        ctx.clip();
        
        ctx.fillStyle = "rgba(0,0,0,0.05)";
        // Draw a pattern of small dots relative to center
        // Simulate rotation by offsetting based on position (mod)
        const offsetX = ball.pos.x % 10;
        const offsetY = visualY % 10;
        
        for(let dx = -r; dx < r; dx+=3) {
            for(let dy = -r; dy < r; dy+=3) {
                if (dx*dx + dy*dy < r*r) {
                    ctx.beginPath();
                    ctx.arc(ball.pos.x + dx + (dx%2===0?0:1.5), visualY + dy, 0.6 * visualScale, 0, Math.PI*2);
                    ctx.fill();
                }
            }
        }
        ctx.restore();
        
        ctx.strokeStyle = "rgba(0,0,0,0.1)";
        ctx.lineWidth = 0.5;
        ctx.stroke();
    }

    // Helper function to simulate trajectory
    const simulateTrajectory = (startPos: Vector2, velocity: Vector2, vz: number): Vector2[] => {
        const points: Vector2[] = [];
        let simPos = { ...startPos };
        let simVel = { ...velocity };
        let simZ = 0;
        let simVz = vz;

        const maxSteps = 500;
        let step = 0;

        while (step < maxSteps) {
            points.push({ x: simPos.x, y: simPos.y - simZ });

            // Update position
            simPos = Vec2.add(simPos, simVel);

            // Height / Z-axis
            if (simZ > 0 || simVz > 0) {
                simZ += simVz;
                simVz -= PHYSICS.GRAVITY;

                // Wind effect (reduced)
                if (simZ > 0 && gameState.wind) {
                    simVel.x += gameState.wind.x * 0.002;
                    simVel.y += gameState.wind.y * 0.002;
                }

                // Air resistance
                simVel = Vec2.mult(simVel, PHYSICS.FRICTION_AIR);

                // Bounce
                if (simZ <= 0) {
                    simZ = 0;
                    if (Math.abs(simVz) > 2) {
                        const bounceFactor = CLUB_STATS[selectedClub]?.bounce || 0.45;
                        simVz = -simVz * bounceFactor;
                        simVel = Vec2.mult(simVel, 0.65);
                    } else {
                        simVz = 0;
                        break; // First landing for Wood/Iron
                    }
                }
            }

            // Ground physics after landing
            if (simZ <= 0 && simVz === 0) {
                const terrain = getTerrainAt(simPos);
                let friction = TERRAIN_FRICTION[terrain];

                // Special handling for putter on green
                if (selectedClub === ClubType.PUTTER && terrain === TerrainType.GREEN) {
                    friction = 0.99;
                }

                simVel = Vec2.mult(simVel, friction);

                // Stop condition
                if (Vec2.mag(simVel) < PHYSICS.VELOCITY_STOP_THRESHOLD) {
                    points.push({ x: simPos.x, y: simPos.y });
                    break;
                }
            }

            step++;
        }

        return points;
    };

    // 10. Aim Line - Enhanced with gradient and glow (with trajectory mode)
    if (dragRef.current.start && dragRef.current.current && !ball.inHole && !gameState.isMoving) {
        const start = ball.pos;
        const dragVector = Vec2.sub(dragRef.current.start, dragRef.current.current);
        const mag = Vec2.mag(dragVector);
        const limitedMag = Math.min(mag, 250);
        const stats = CLUB_STATS[selectedClub];
        const powerPercent = (limitedMag / 250) * 100;

        if (trajectoryMode) {
            // Calculate actual trajectory
            const dir = Vec2.normalize(dragVector);
            const force = limitedMag * PHYSICS.POWER_MULTIPLIER * stats.powerMod;
            const velocity = Vec2.mult(dir, force);
            const vz = force * (stats.loft / 10);

            const trajectoryPoints = simulateTrajectory(start, velocity, vz);

            if (trajectoryPoints.length > 1) {
                // Draw trajectory curve
                ctx.beginPath();
                ctx.moveTo(trajectoryPoints[0].x, trajectoryPoints[0].y);

                for (let i = 1; i < trajectoryPoints.length; i++) {
                    ctx.lineTo(trajectoryPoints[i].x, trajectoryPoints[i].y);
                }

                // Gradient along trajectory
                ctx.strokeStyle = stats.color;
                ctx.lineWidth = 3;
                ctx.shadowColor = stats.color;
                ctx.shadowBlur = 6;
                ctx.setLineDash([5, 5]);
                ctx.stroke();
                ctx.setLineDash([]);
                ctx.shadowBlur = 0;

                // Landing point indicator
                const landingPoint = trajectoryPoints[trajectoryPoints.length - 1];
                ctx.shadowColor = stats.color;
                ctx.shadowBlur = 15;
                ctx.fillStyle = stats.color;
                ctx.beginPath();
                ctx.arc(landingPoint.x, landingPoint.y, 8, 0, Math.PI * 2);
                ctx.fill();

                // Outer ring
                ctx.strokeStyle = `${stats.color}DD`;
                ctx.lineWidth = 3;
                ctx.beginPath();
                ctx.arc(landingPoint.x, landingPoint.y, 14, 0, Math.PI * 2);
                ctx.stroke();
                ctx.shadowBlur = 0;

                // Distance to landing
                const landingDist = Vec2.dist(start, landingPoint);
                const distText = `${Math.round(landingDist)}y`;
                ctx.font = "bold 16px sans-serif";
                const distMetrics = ctx.measureText(distText);
                const distX = landingPoint.x - distMetrics.width / 2;
                const distY = landingPoint.y + 30;

                // Text background
                ctx.fillStyle = "rgba(0, 0, 0, 0.7)";
                ctx.fillRect(distX - 4, distY - 16, distMetrics.width + 8, 22);

                // Text
                ctx.fillStyle = "white";
                ctx.shadowColor = "rgba(0, 0, 0, 0.8)";
                ctx.shadowBlur = 4;
                ctx.fillText(distText, distX, distY);
                ctx.shadowBlur = 0;
            }
        } else {
            // Simple straight line mode
            const angle = Math.atan2(dragVector.y, dragVector.x);
            const endX = start.x + Math.cos(angle) * limitedMag;
            const endY = start.y + Math.sin(angle) * limitedMag;

            // Gradient line
            const lineGrad = ctx.createLinearGradient(start.x, start.y, endX, endY);
            lineGrad.addColorStop(0, stats.color);
            lineGrad.addColorStop(1, `${stats.color}88`);

            // Glow effect
            ctx.shadowColor = stats.color;
            ctx.shadowBlur = 8;

            // Line
            ctx.beginPath();
            ctx.moveTo(start.x, start.y);
            ctx.lineTo(endX, endY);
            ctx.strokeStyle = lineGrad;
            ctx.lineWidth = 4;
            ctx.setLineDash([10, 8]);
            ctx.stroke();
            ctx.setLineDash([]);
            ctx.shadowBlur = 0;

            // Impact Indicator with glow
            ctx.shadowColor = stats.color;
            ctx.shadowBlur = 12;
            ctx.fillStyle = stats.color;
            ctx.beginPath();
            ctx.arc(endX, endY, 6, 0, Math.PI * 2);
            ctx.fill();

            // Outer ring
            ctx.strokeStyle = `${stats.color}AA`;
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.arc(endX, endY, 10, 0, Math.PI * 2);
            ctx.stroke();
            ctx.shadowBlur = 0;
        }

        // Power Text (shown in both modes)
        const powerText = `${Math.round(powerPercent)}%`;
        ctx.font = "bold 16px sans-serif";
        const textMetrics = ctx.measureText(powerText);
        const textX = start.x + 14;
        const textY = start.y - 14;

        // Text background
        ctx.fillStyle = "rgba(0, 0, 0, 0.7)";
        ctx.fillRect(textX - 4, textY - 16, textMetrics.width + 8, 22);

        // Text
        ctx.fillStyle = "white";
        ctx.shadowColor = "rgba(0, 0, 0, 0.8)";
        ctx.shadowBlur = 4;
        ctx.fillText(powerText, textX, textY);
        ctx.shadowBlur = 0;
    }

    ctx.restore(); // Restore camera transform

    // --- HUD Elements rendered on main canvas ---
    
    // Minimap
    if (minimapVisible) {
        drawMinimap(ctx);
    }
  };

  const drawMinimap = (ctx: CanvasRenderingContext2D) => {
    const course = courseRef.current;
    const bounds = course.bounds;
    const mapW = 220;
    const mapH = 165;
    const margin = 24;

    // Top Right Corner
    const startX = ctx.canvas.width - mapW - margin;
    const startY = margin;

    // Background with gradient
    const bgGrad = ctx.createLinearGradient(startX, startY, startX + mapW, startY + mapH);
    bgGrad.addColorStop(0, "rgba(15, 23, 42, 0.95)");
    bgGrad.addColorStop(1, "rgba(30, 41, 59, 0.95)");
    ctx.fillStyle = bgGrad;
    ctx.shadowColor = "rgba(0,0,0,0.5)";
    ctx.shadowBlur = 20;
    ctx.fillRect(startX, startY, mapW, mapH);
    ctx.shadowBlur = 0;

    // Border with gradient
    const borderGrad = ctx.createLinearGradient(startX, startY, startX + mapW, startY + mapH);
    borderGrad.addColorStop(0, "rgba(59, 130, 246, 0.4)");
    borderGrad.addColorStop(0.5, "rgba(96, 165, 250, 0.5)");
    borderGrad.addColorStop(1, "rgba(59, 130, 246, 0.4)");
    ctx.strokeStyle = borderGrad;
    ctx.lineWidth = 3;
    ctx.strokeRect(startX, startY, mapW, mapH);

    // Calculate Scale
    const courseW = bounds.maxX - bounds.minX;
    const courseH = bounds.maxY - bounds.minY;
    const scaleX = (mapW - 20) / courseW;
    const scaleY = (mapH - 20) / courseH;
    const scale = Math.min(scaleX, scaleY); // Uniform scale
    
    const offsetX = startX + 10;
    const offsetY = startY + 10;

    // Helper transform
    const toMap = (p: Vector2) => ({
        x: offsetX + (p.x - bounds.minX) * scale,
        y: offsetY + (p.y - bounds.minY) * scale
    });

    // Draw Shapes simplified
    course.shapes.forEach(s => {
        ctx.beginPath();
        if (s.path.length > 0) {
            const p0 = toMap(s.path[0]);
            ctx.moveTo(p0.x, p0.y);
            for(let i=1; i<s.path.length; i++) {
                const p = toMap(s.path[i]);
                ctx.lineTo(p.x, p.y);
            }
            ctx.closePath();
            if (s.type === TerrainType.FAIRWAY) ctx.fillStyle = "#4ade80";
            else if (s.type === TerrainType.GREEN) ctx.fillStyle = "#86efac";
            else if (s.type === TerrainType.WATER) ctx.fillStyle = "#3b82f6";
            else if (s.type === TerrainType.BUNKER) ctx.fillStyle = "#fde047";
            else if (s.type === TerrainType.TEE) ctx.fillStyle = "#fff";
            else return; 
            ctx.fill();
        }
    });

    // Draw Hole with glow
    const mHole = toMap(course.holePos);
    ctx.shadowColor = "#ef4444";
    ctx.shadowBlur = 8;
    ctx.fillStyle = "#ef4444";
    ctx.beginPath(); ctx.arc(mHole.x, mHole.y, 4, 0, Math.PI*2); ctx.fill();
    ctx.shadowBlur = 0;

    // Flag on minimap
    ctx.strokeStyle = "#fff";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(mHole.x, mHole.y);
    ctx.lineTo(mHole.x, mHole.y - 10);
    ctx.stroke();
    ctx.fillStyle = "#ef4444";
    ctx.beginPath();
    ctx.moveTo(mHole.x, mHole.y - 10);
    ctx.lineTo(mHole.x + 6, mHole.y - 8);
    ctx.lineTo(mHole.x, mHole.y - 6);
    ctx.fill();

    // Draw Ball with glow and pulse
    const mBall = toMap(ballRef.current.pos);
    ctx.shadowColor = "#60a5fa";
    ctx.shadowBlur = 10;
    ctx.fillStyle = "white";
    ctx.beginPath(); ctx.arc(mBall.x, mBall.y, 4, 0, Math.PI*2); ctx.fill();
    ctx.shadowBlur = 0;

    // Pulse ring
    const pulseRadius = 7 + Math.sin(Date.now()/200)*2;
    ctx.strokeStyle = `rgba(96, 165, 250, ${0.8 - (pulseRadius - 7) / 4})`;
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(mBall.x, mBall.y, pulseRadius, 0, Math.PI*2); ctx.stroke();
  };

  const loop = () => {
    update();
    if (canvasRef.current) {
        draw(canvasRef.current.getContext('2d')!);
    }
    requestRef.current = requestAnimationFrame(loop);
  };

  useEffect(() => {
    requestRef.current = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(requestRef.current!);
  }, [gameState, selectedClub, minimapVisible, isOnGreen, trajectoryMode]);

  useEffect(() => {
    const resize = () => {
        if (canvasRef.current) {
            canvasRef.current.width = window.innerWidth;
            canvasRef.current.height = window.innerHeight;
            // Recenter
            const ball = ballRef.current;
            cameraRef.current = Vec2.sub(ball.pos, { x: window.innerWidth / 2, y: window.innerHeight / 2 });
        }
    };
    window.addEventListener('resize', resize);
    resize();
    return () => window.removeEventListener('resize', resize);
  }, []);

  // --- Input ---
  const handlePointerDown = (e: React.PointerEvent) => {
    if (gameState.isMoving || gameState.gameOver) return;
    dragRef.current.start = { x: e.clientX, y: e.clientY };
    dragRef.current.current = { x: e.clientX, y: e.clientY };
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    if (dragRef.current.start) {
        dragRef.current.current = { x: e.clientX, y: e.clientY };
    }
  };

  const handlePointerUp = () => {
    if (!dragRef.current.start || !dragRef.current.current) return;

    const dragVec = Vec2.sub(dragRef.current.start, dragRef.current.current);
    const power = Math.min(Vec2.mag(dragVec), 250);

    if (power > 10) {
        const stats = CLUB_STATS[selectedClub];
        const dir = Vec2.normalize(dragVec);

        const force = power * PHYSICS.POWER_MULTIPLIER * stats.powerMod;
        ballRef.current.vel = Vec2.mult(dir, force);
        ballRef.current.vz = force * (stats.loft / 10);

        setGameState(prev => ({ ...prev, strokes: (prev.strokes || 0) + 1, isMoving: true }));
    }

    dragRef.current.start = null;
    dragRef.current.current = null;
  };

  const handleWheel = (e: React.WheelEvent) => {
    e.preventDefault();
    const delta = e.deltaY > 0 ? -0.1 : 0.1;
    setZoomLevel(prev => Math.max(0.5, Math.min(2, prev + delta)));
  };

  return (
    <div className="relative w-full h-screen overflow-hidden select-none bg-slate-900 font-sans">
      <canvas
        ref={canvasRef}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerLeave={handlePointerUp}
        onWheel={handleWheel}
        className="block cursor-crosshair touch-none"
      />
      
      {/* Top Left HUD: Scores - Enhanced UI */}
      <div className="absolute top-6 left-6 flex flex-col gap-4 pointer-events-none z-10">
        <div className="bg-gradient-to-br from-slate-900/95 via-slate-800/95 to-slate-900/95 backdrop-blur-xl text-white p-5 rounded-3xl border-2 border-slate-600/50 shadow-[0_8px_32px_rgba(0,0,0,0.5)] flex gap-8 relative overflow-hidden">
            {/* Decorative gradient overlay */}
            <div className="absolute inset-0 bg-gradient-to-br from-blue-500/5 via-transparent to-green-500/5 pointer-events-none"></div>

            <div className="text-center relative z-10">
                <p className="text-[11px] text-slate-300 uppercase font-extrabold tracking-widest mb-1">Hole</p>
                <p className="text-4xl font-black text-white drop-shadow-lg">{gameState.holeNumber}</p>
            </div>
            <div className="text-center border-l-2 border-slate-600/70 pl-8 relative z-10">
                <p className="text-[11px] text-emerald-300 uppercase font-extrabold tracking-widest mb-1">Par</p>
                <p className="text-4xl font-black text-emerald-400 drop-shadow-lg">{gameState.par}</p>
            </div>
            <div className="text-center border-l-2 border-slate-600/70 pl-8 relative z-10">
                <p className="text-[11px] text-slate-300 uppercase font-extrabold tracking-widest mb-1">Strokes</p>
                <p className={`text-4xl font-black drop-shadow-lg transition-colors duration-300 ${
                    gameState.strokes! < gameState.par! ? 'text-green-400' :
                    gameState.strokes! > gameState.par! ? 'text-red-400' : 'text-amber-400'
                }`}>
                    {gameState.strokes}
                </p>
            </div>
        </div>

        {/* Distance to Hole Display */}
        {!gameState.gameOver && !ballRef.current.inHole && (
            <div className="bg-gradient-to-br from-purple-900/95 via-purple-800/95 to-purple-900/95 backdrop-blur-xl text-white p-4 rounded-3xl border-2 border-purple-600/50 shadow-[0_8px_32px_rgba(0,0,0,0.5)] flex items-center gap-4 relative overflow-hidden">
                {/* Decorative gradient overlay */}
                <div className="absolute inset-0 bg-gradient-to-br from-purple-500/10 via-transparent to-pink-500/10 pointer-events-none"></div>

                <Target className="w-6 h-6 text-purple-400 drop-shadow-lg relative z-10" strokeWidth={2.5} />
                <div className="relative z-10">
                    <p className="text-[10px] text-purple-300 uppercase font-extrabold tracking-widest">距离球洞</p>
                    <p className="text-3xl font-black text-white drop-shadow-lg">
                        {Math.round(Vec2.dist(ballRef.current.pos, courseRef.current.holePos))}
                        <span className="text-lg ml-1 text-purple-300">码</span>
                    </p>
                </div>
            </div>
        )}

        <div className="flex gap-4 pointer-events-auto">
            <button
                onClick={() => setMinimapVisible(!minimapVisible)}
                className="bg-gradient-to-br from-slate-900/95 to-slate-800/95 hover:from-slate-800/95 hover:to-slate-700/95 backdrop-blur-xl p-4 rounded-3xl border-2 border-slate-600/50 text-white transition-all duration-300 shadow-[0_8px_32px_rgba(0,0,0,0.5)] hover:shadow-[0_8px_40px_rgba(59,130,246,0.4)] hover:border-blue-500/50 active:scale-95"
            >
                <MapIcon size={22} strokeWidth={2.5} />
            </button>

            <button
                onClick={() => setTrajectoryMode(!trajectoryMode)}
                className={`backdrop-blur-xl p-4 rounded-3xl border-2 transition-all duration-300 shadow-[0_8px_32px_rgba(0,0,0,0.5)] active:scale-95 ${
                    trajectoryMode
                        ? 'bg-gradient-to-br from-green-600/95 to-green-700/95 border-green-400/70 shadow-[0_8px_40px_rgba(34,197,94,0.4)]'
                        : 'bg-gradient-to-br from-slate-900/95 to-slate-800/95 border-slate-600/50 hover:from-slate-800/95 hover:to-slate-700/95 hover:border-slate-500'
                } text-white`}
                title={trajectoryMode ? "关闭抛物线模式" : "开启抛物线模式"}
            >
                <Target size={22} strokeWidth={2.5} />
            </button>
        </div>
      </div>

      {/* Top Right: Wind (Below Minimap) - Enhanced UI */}
      {/* Minimap is ~150px tall + 20px margin. Positioning Wind below it. */}
      {minimapVisible && (
        <div className="absolute top-[180px] right-6 pointer-events-none z-10 transition-all duration-300">
             <div className="bg-gradient-to-br from-slate-900/95 via-slate-800/95 to-slate-900/95 backdrop-blur-xl text-white p-4 rounded-3xl border-2 border-slate-600/50 shadow-[0_8px_32px_rgba(0,0,0,0.5)] flex items-center gap-4 relative overflow-hidden">
                {/* Decorative gradient overlay */}
                <div className="absolute inset-0 bg-gradient-to-br from-cyan-500/10 via-transparent to-blue-500/10 pointer-events-none"></div>

                <Wind className="w-6 h-6 text-cyan-400 drop-shadow-lg relative z-10" strokeWidth={2.5} />
                <div className="flex flex-col items-center w-12 h-12 relative justify-center z-10">
                    {gameState.wind && (
                        <div
                            style={{
                                transform: `rotate(${Math.atan2(gameState.wind.y, gameState.wind.x)}rad)`,
                            }}
                            className="transition-transform duration-500"
                        >
                            <div className="w-9 h-1.5 bg-gradient-to-r from-white to-cyan-300 rounded-full shadow-lg"></div>
                            <div className="absolute right-0 top-1/2 -translate-y-1/2 border-y-[6px] border-y-transparent border-l-[10px] border-l-cyan-300 drop-shadow-lg"></div>
                        </div>
                    )}
                </div>
                <div className="text-right leading-none relative z-10">
                    <span className="block text-2xl font-black text-white drop-shadow-lg">{(Vec2.mag(gameState.wind || {x:0,y:0}) * 10).toFixed(1)}</span>
                    <span className="text-[10px] text-cyan-300 uppercase font-bold tracking-wider">MPH</span>
                </div>
            </div>
        </div>
      )}

      {/* Bottom Controls - Enhanced UI */}
      <div className="absolute bottom-10 left-1/2 -translate-x-1/2 flex gap-5 pointer-events-auto z-10">
        {Object.values(ClubType).map((club) => {
            // Logic to disable/hide clubs based on Terrain
            const isDisabled = isOnGreen && club !== ClubType.PUTTER;

            return (
                <button
                    key={club}
                    onClick={() => setSelectedClub(club)}
                    disabled={gameState.isMoving || isDisabled}
                    className={`
                        flex flex-col items-center justify-center w-24 h-28 rounded-3xl transition-all duration-300 border-2 shadow-xl relative overflow-hidden
                        ${selectedClub === club
                            ? 'bg-gradient-to-br from-white to-slate-100 border-blue-400 text-slate-900 -translate-y-6 shadow-[0_8px_40px_rgba(59,130,246,0.6)] scale-110'
                            : 'bg-gradient-to-br from-slate-900/95 to-slate-800/95 border-slate-600/50 text-slate-400 hover:from-slate-800/95 hover:to-slate-700/95 hover:border-slate-500 hover:shadow-[0_8px_32px_rgba(0,0,0,0.5)]'}
                        ${isDisabled ? 'opacity-30 grayscale cursor-not-allowed' : ''}
                        disabled:opacity-50 backdrop-blur-xl active:scale-95
                    `}
                >
                    {/* Background gradient overlay */}
                    {selectedClub === club && (
                        <div className="absolute inset-0 bg-gradient-to-br from-blue-500/20 via-transparent to-green-500/20 pointer-events-none"></div>
                    )}

                    {isDisabled && (
                        <div className="absolute inset-0 flex items-center justify-center text-red-500 z-20">
                            <Ban size={36} strokeWidth={2.5} />
                        </div>
                    )}
                    <div className={`mb-3 p-3 rounded-2xl transition-all duration-300 relative z-10 ${
                        selectedClub === club
                            ? 'bg-gradient-to-br from-blue-500 to-blue-600 text-white shadow-lg'
                            : 'bg-slate-800/80 text-slate-400'
                    }`}>
                        {club === ClubType.WOOD && <Target size={20} strokeWidth={2.5} />}
                        {club === ClubType.IRON && <MapPin size={20} strokeWidth={2.5} />}
                        {club === ClubType.PUTTER && <Flag size={20} strokeWidth={2.5} />}
                    </div>
                    <span className={`text-[11px] font-extrabold uppercase tracking-wider relative z-10 ${
                        selectedClub === club ? 'text-slate-900' : 'text-slate-300'
                    }`}>
                        {club === ClubType.WOOD ? 'Driver' : club === ClubType.IRON ? 'Iron' : 'Putt'}
                    </span>
                    <span className={`text-[10px] mt-1.5 font-bold relative z-10 ${
                        selectedClub === club ? 'text-blue-600' : 'text-slate-500'
                    }`}>
                        {calculateMaxDistance(club)}码
                    </span>
                </button>
            );
        })}
      </div>

      {/* Game Over Modal - Enhanced UI */}
      {gameState.gameOver && (
          <div className="absolute inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-md animate-in fade-in duration-500">
             <div className="bg-gradient-to-br from-white via-slate-50 to-white p-12 rounded-[2.5rem] shadow-[0_20px_80px_rgba(0,0,0,0.4)] max-w-md w-full text-center border-4 border-slate-200/50 relative overflow-hidden">
                {/* Decorative background elements */}
                <div className="absolute top-0 left-0 w-full h-full bg-gradient-to-br from-green-500/5 via-transparent to-blue-500/5 pointer-events-none"></div>
                <div className="absolute -top-20 -right-20 w-40 h-40 bg-green-400/10 rounded-full blur-3xl"></div>
                <div className="absolute -bottom-20 -left-20 w-40 h-40 bg-blue-400/10 rounded-full blur-3xl"></div>

                <h2 className="text-5xl font-black text-transparent bg-clip-text bg-gradient-to-r from-green-600 to-blue-600 mb-4 tracking-tight drop-shadow-sm relative z-10">HOLE OUT!</h2>

                <div className="flex justify-center items-center gap-10 my-10 relative z-10">
                    <div className="text-center">
                        <p className="text-xs text-slate-500 uppercase font-extrabold tracking-widest mb-2">Par</p>
                        <p className="text-5xl font-black text-slate-400 drop-shadow-sm">{gameState.par}</p>
                    </div>
                    <div className="w-0.5 h-16 bg-gradient-to-b from-transparent via-slate-300 to-transparent"></div>
                    <div className="text-center">
                        <p className="text-xs text-slate-500 uppercase font-extrabold tracking-widest mb-2">Score</p>
                        <p className={`text-7xl font-black drop-shadow-lg ${
                            gameState.strokes! <= gameState.par! - 2 ? 'text-transparent bg-clip-text bg-gradient-to-br from-yellow-500 to-orange-600' :
                            gameState.strokes! === gameState.par! - 1 ? 'text-transparent bg-clip-text bg-gradient-to-br from-green-500 to-emerald-600' :
                            gameState.strokes! === gameState.par! ? 'text-transparent bg-clip-text bg-gradient-to-br from-blue-500 to-cyan-600' :
                            'text-transparent bg-clip-text bg-gradient-to-br from-red-500 to-rose-600'
                        }`}>{gameState.strokes}</p>
                    </div>
                </div>

                <div className="mb-10 py-3 px-6 bg-gradient-to-r from-slate-100 via-white to-slate-100 rounded-2xl inline-block shadow-inner border border-slate-200 relative z-10">
                    <p className={`font-bold text-lg ${
                        gameState.strokes! <= gameState.par! - 2 ? 'text-orange-600' :
                        gameState.strokes! === gameState.par! - 1 ? 'text-green-600' :
                        gameState.strokes! === gameState.par! ? 'text-blue-600' :
                        'text-red-600'
                    }`}>
                        {gameState.strokes! <= gameState.par! - 2 ? "Eagle! Absolutely crushing it!" :
                        gameState.strokes! === gameState.par! - 1 ? "Birdie! Great shooting!" :
                        gameState.strokes! === gameState.par! ? "Par. Solid golf." :
                        gameState.strokes! === gameState.par! + 1 ? "Bogey. Shake it off." : "Double Bogey. Ouch."}
                    </p>
                </div>

                <button
                    onClick={nextHole}
                    className="w-full py-5 bg-gradient-to-r from-slate-900 via-slate-800 to-slate-900 text-white rounded-2xl font-black text-lg hover:from-slate-800 hover:via-slate-700 hover:to-slate-800 transition-all duration-300 active:scale-95 flex items-center justify-center gap-3 shadow-[0_8px_32px_rgba(0,0,0,0.3)] hover:shadow-[0_8px_40px_rgba(0,0,0,0.5)] relative z-10 border-2 border-slate-700"
                >
                    <RotateCcw size={24} strokeWidth={2.5} />
                    Next Hole
                </button>
             </div>
          </div>
      )}
      
      {/* Tutorial Hint - Enhanced UI */}
      {gameState.holeNumber === 1 && gameState.strokes === 0 && !dragRef.current.start && (
         <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 mt-32 pointer-events-none text-center">
            <div className="bg-gradient-to-r from-slate-900/90 via-slate-800/90 to-slate-900/90 backdrop-blur-xl text-white px-8 py-4 rounded-full text-base font-bold animate-pulse border-2 border-blue-400/50 shadow-[0_8px_32px_rgba(59,130,246,0.4)] relative overflow-hidden">
                <div className="absolute inset-0 bg-gradient-to-r from-blue-500/10 via-transparent to-green-500/10 pointer-events-none"></div>
                <span className="relative z-10">拖动蓄力 • 松开挥杆</span>
            </div>
         </div>
      )}
    </div>
  );
};

export default GolfGame;