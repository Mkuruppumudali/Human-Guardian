import { FACE_MESH_EDGE_COUNT, FACE_MESH_EDGES } from '../data/faceMeshTessellation'

type HandSketchPayload = { points: [number, number][] }
type PoseSketchPayload = { points: [number, number][]; edges: [number, number][]; hands?: HandSketchPayload[] }

export interface Point3D {
  x: number;
  y: number;
  z: number;
}

export interface Mesh3D {
  vertices: Point3D[];
  edges: [number, number][];
}

function distance(a: [number, number], b: [number, number]): number {
  return Math.hypot(a[0] - b[0], a[1] - b[1]);
}

function lerp2D(a: [number, number], b: [number, number], t: number): [number, number] {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
}

export function buildUpperBody3D(
  faceMesh: [number, number][] | null,
  pose: PoseSketchPayload | null,
): Mesh3D {
  const vertices: Point3D[] = [];
  const edges: [number, number][] = [];

  let cx = 0.5;
  let cy = 0.42;
  let rx = 0.12;
  let ry = 0.16;
  let rMax = 0.14;

  // --- 1. Face Mesh (3D Projected) & Skull (Volumetric Back-of-Head) ---
  if (faceMesh && faceMesh.length > 0) {
    let minX = Infinity, maxX = -Infinity;
    let minY = Infinity, maxY = -Infinity;
    for (const pt of faceMesh) {
      if (!pt) continue;
      const [x, y] = pt;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
    cx = (minX + maxX) / 2;
    cy = (minY + maxY) / 2;
    rx = Math.max(0.01, (maxX - minX) / 2);
    ry = Math.max(0.01, (maxY - minY) / 2);
    rMax = Math.max(rx, ry);

    // Add face vertices
    for (const pt of faceMesh) {
      if (!pt) {
        vertices.push({ x: 0.5, y: 0.5, z: 0 });
        continue;
      }
      const [x, y] = pt;
      const dx = (x - cx) / rx;
      const dy = (y - cy) / ry;
      const dSq = dx * dx + dy * dy;
      const dz = Math.sqrt(Math.max(0, 1 - dSq));
      // Face points curve forward in 3D (+z)
      const pz = dz * rMax * 0.72;
      vertices.push({ x, y, z: pz });
    }

    // Add face edges from tessellation
    for (let i = 0; i < FACE_MESH_EDGE_COUNT; i++) {
      const a = FACE_MESH_EDGES[i * 2];
      const b = FACE_MESH_EDGES[i * 2 + 1];
      if (a < faceMesh.length && b < faceMesh.length) {
        edges.push([a, b]);
      }
    }

    // --- Volumetric Skull (Back of Head) ---
    // MediaPipe only tracks the face mask. We mathematically generate the skull
    // behind the face to create a complete, solid 3D head volume.
    const skullRings = 9;
    const skullSectors = 12;
    const skullStartIdx = vertices.length;

    for (let r = 0; r <= skullRings; r++) {
      const theta = (r / skullRings) * Math.PI; // 0 (top) to PI (bottom)
      // Slightly enlarge skull relative to face mask and offset backward
      const ringY = cy + ry * 1.05 * Math.cos(theta) - ry * 0.05;
      const ringRadius = rMax * 1.08 * Math.sin(theta);

      for (let s = 0; s <= skullSectors; s++) {
        // Angle covers the back hemisphere: -PI/2 to PI/2
        const angle = -Math.PI / 2 + (s / skullSectors) * Math.PI;
        const px = cx + Math.sin(angle) * ringRadius;
        // z goes negative (pointing back into the screen)
        const pz = -Math.cos(angle) * ringRadius * 1.12 - rMax * 0.15;
        vertices.push({ x: px, y: ringY, z: pz });
      }
    }

    // Connect skull in a triangulated grid
    for (let r = 0; r < skullRings; r++) {
      const ringStart = skullStartIdx + r * (skullSectors + 1);
      const nextRingStart = skullStartIdx + (r + 1) * (skullSectors + 1);

      for (let s = 0; s < skullSectors; s++) {
        const nextS = s + 1;
        edges.push([ringStart + s, ringStart + nextS]);
        edges.push([ringStart + s, nextRingStart + s]);
        edges.push([ringStart + s, nextRingStart + nextS]); // Triangulation diagonal
      }
    }
  }

  // --- 2. Body Pose Mesh (Organic Torso & Muscle Bulge Arms) ---
  if (pose && pose.points && pose.points.length >= 6) {
    const pts = pose.points;
    const leftSh = pts[0];
    const rightSh = pts[1];
    const leftEl = pts[2];
    const rightEl = pts[3];
    const leftWr = pts[4];
    const rightWr = pts[5];
    const leftHip = pts[12] ?? [leftSh[0], leftSh[1] + 0.35];
    const rightHip = pts[13] ?? [rightSh[0], rightSh[1] + 0.35];

    const shCenter = [(leftSh[0] + rightSh[0]) / 2, (leftSh[1] + rightSh[1]) / 2] as [number, number];
    const shSpan = distance(leftSh, rightSh);

    // --- Torso Mesh with Pectoral / Abdominal definition ---
    const torsoRings = 14;
    const torsoSectors = 16;
    const torsoRingStarts: number[] = [];

    for (let r = 0; r <= torsoRings; r++) {
      const t = r / torsoRings;
      const ptL = lerp2D(leftSh, leftHip, t);
      const ptR = lerp2D(rightSh, rightHip, t);
      const center = lerp2D(ptL, ptR, 0.5);
      const w = distance(ptL, ptR);

      // Human organic contour (wide chest, narrow waist, wider hips)
      const taper = 1.0 - 0.22 * Math.sin(t * Math.PI);
      const radiusX = w / 2;
      const radiusZ = (w / 2) * 0.48 * taper;

      torsoRingStarts.push(vertices.length);

      for (let s = 0; s < torsoSectors; s++) {
        const angle = (s / torsoSectors) * Math.PI * 2;
        
        // Pectoral/breast definition on the front (sin(angle) > 0) at upper torso rings
        let organicProtrusion = 0;
        if (t >= 0.1 && t <= 0.45) {
          const sinA = Math.sin(angle);
          if (sinA > 0) {
            // Generates two symmetric pectoral/breast bumps with a cleft at the sternum (angle = PI/2)
            organicProtrusion = radiusX * 0.18 * sinA * Math.pow(Math.sin(angle * 2), 2);
          }
        }

        const px = center[0] + Math.cos(angle) * radiusX;
        const py = center[1];
        const pz = Math.sin(angle) * radiusZ + organicProtrusion;
        vertices.push({ x: px, y: py, z: pz });
      }

      const start = torsoRingStarts[r];
      const prevStart = r > 0 ? torsoRingStarts[r - 1] : -1;

      for (let s = 0; s < torsoSectors; s++) {
        const nextS = (s + 1) % torsoSectors;
        edges.push([start + s, start + nextS]);
        if (r > 0) {
          edges.push([start + s, prevStart + s]);
          edges.push([start + s, prevStart + nextS]);
        }
      }
    }

    // --- Neck Cylinder with natural forward lean ---
    const neckRings = 4;
    const neckSectors = 10;
    const neckRadius = shSpan * 0.115;
    const neckRingStarts: number[] = [];

    const neckTop = [cx, cy + ry * 0.65] as [number, number];
    const neckBottom = shCenter;

    for (let r = 0; r <= neckRings; r++) {
      const t = r / neckRings;
      const center = lerp2D(neckBottom, neckTop, t);
      // Lean neck forward in 3D space (+z) as it approaches the head
      const centerZ = shSpan * 0.12 * t;
      neckRingStarts.push(vertices.length);

      for (let s = 0; s < neckSectors; s++) {
        const angle = (s / neckSectors) * Math.PI * 2;
        const px = center[0] + Math.cos(angle) * neckRadius;
        const py = center[1];
        const pz = centerZ + Math.sin(angle) * neckRadius;
        vertices.push({ x: px, y: py, z: pz });
      }

      const start = neckRingStarts[r];
      const prevStart = r > 0 ? neckRingStarts[r - 1] : -1;

      for (let s = 0; s < neckSectors; s++) {
        const nextS = (s + 1) % neckSectors;
        edges.push([start + s, start + nextS]);
        if (r > 0) {
          edges.push([start + s, prevStart + s]);
          edges.push([start + s, prevStart + nextS]);
        }
      }
    }

    // --- Arms Cylinders with Bicep & Forearm muscle bulges ---
    const buildArm3D = (A: [number, number], B: [number, number], rA: number, rB: number, isUpperArm: boolean) => {
      const armRings = 8;
      const armSectors = 10;
      const armRingStarts: number[] = [];

      const dx = B[0] - A[0];
      const dy = B[1] - A[1];
      const length = Math.hypot(dx, dy);
      const uDir = length > 1e-5 ? [dx / length, dy / length] as [number, number] : [1, 0] as [number, number];
      const uSide = [-uDir[1], uDir[0]] as [number, number];

      for (let r = 0; r <= armRings; r++) {
        const t = r / armRings;
        const center = lerp2D(A, B, t);
        
        // Base linear taper
        let radius = rA + (rB - rA) * t;
        
        // Add bicep / forearm muscle bulges
        if (isUpperArm) {
          // Bicep peaks around t = 0.4
          radius *= (1.0 + 0.15 * Math.sin(t * Math.PI));
        } else {
          // Forearm peaks around t = 0.3
          radius *= (1.0 + 0.12 * Math.sin(t * Math.PI));
        }

        armRingStarts.push(vertices.length);

        for (let s = 0; s < armSectors; s++) {
          const angle = (s / armSectors) * Math.PI * 2;
          const px = center[0] + uSide[0] * Math.cos(angle) * radius;
          const py = center[1] + uSide[1] * Math.cos(angle) * radius;
          const pz = Math.sin(angle) * radius;
          vertices.push({ x: px, y: py, z: pz });
        }

        const start = armRingStarts[r];
        const prevStart = r > 0 ? armRingStarts[r - 1] : -1;

        for (let s = 0; s < armSectors; s++) {
          const nextS = (s + 1) % armSectors;
          edges.push([start + s, start + nextS]);
          if (r > 0) {
            edges.push([start + s, prevStart + s]);
            edges.push([start + s, prevStart + nextS]);
          }
        }
      }
    };

    const armRadiusStart = shSpan * 0.084;
    const armRadiusElbow = shSpan * 0.07;
    const armRadiusWrist = shSpan * 0.048;

    // Left Arm (Shoulder -> Elbow -> Wrist)
    buildArm3D(leftSh, leftEl, armRadiusStart, armRadiusElbow, true);
    buildArm3D(leftEl, leftWr, armRadiusElbow, armRadiusWrist, false);

    // Right Arm (Shoulder -> Elbow -> Wrist)
    buildArm3D(rightSh, rightEl, armRadiusStart, armRadiusElbow, true);
    buildArm3D(rightEl, rightWr, armRadiusElbow, armRadiusWrist, false);

    // --- Shoulder Domes ---
    const buildShoulderDome = (center: [number, number], radius: number) => {
      const domeRings = 4;
      const domeSectors = 10;
      const domeRingStarts: number[] = [];

      for (let r = 0; r <= domeRings; r++) {
        const t = r / domeRings;
        const ringRadius = radius * Math.sin((t * Math.PI) / 2);
        const ringZ = -radius * Math.cos((t * Math.PI) / 2);
        domeRingStarts.push(vertices.length);

        for (let s = 0; s < domeSectors; s++) {
          const angle = (s / domeSectors) * Math.PI * 2;
          const px = center[0] + Math.cos(angle) * ringRadius;
          const py = center[1] + Math.sin(angle) * ringRadius * 0.35;
          const pz = ringZ;
          vertices.push({ x: px, y: py, z: pz });
        }

        const start = domeRingStarts[r];
        const prevStart = r > 0 ? domeRingStarts[r - 1] : -1;

        for (let s = 0; s < domeSectors; s++) {
          const nextS = (s + 1) % domeSectors;
          edges.push([start + s, start + nextS]);
          if (r > 0) {
            edges.push([start + s, prevStart + s]);
            edges.push([start + s, prevStart + nextS]);
          }
        }
      }
    };

    buildShoulderDome(leftSh, armRadiusStart * 1.22);
    buildShoulderDome(rightSh, armRadiusStart * 1.22);

    // --- Hands Knuckle Glove / Palm Webbing ---
    const addFingerWireframe = (wrist: [number, number], fingerPoints: [number, number][]) => {
      const wristIdx = vertices.length;
      vertices.push({ x: wrist[0], y: wrist[1], z: 0 });

      const fingerStartIdxs: number[] = [];

      for (let f = 0; f < fingerPoints.length; f++) {
        const fPt = fingerPoints[f];
        const fIdx = vertices.length;
        fingerStartIdxs.push(fIdx);

        // Calculate 3 joints per finger
        const j1 = lerp2D(wrist, fPt, 0.38);
        const j2 = lerp2D(wrist, fPt, 0.72);
        const j3 = fPt;

        vertices.push({ x: j1[0], y: j1[1], z: -0.005 });
        vertices.push({ x: j2[0], y: j2[1], z: -0.010 });
        vertices.push({ x: j3[0], y: j3[1], z: -0.012 });

        edges.push([wristIdx, fIdx]);
        edges.push([fIdx, fIdx + 1]);
        edges.push([fIdx + 1, fIdx + 2]);
      }

      // Connect adjacent knuckles (j1) and joints (j2) to create palm/hand webbing
      for (let f = 0; f < fingerPoints.length - 1; f++) {
        const idxA = fingerStartIdxs[f];
        const idxB = fingerStartIdxs[f + 1];
        edges.push([idxA, idxB]);       // palm knuckle connection
        edges.push([idxA + 1, idxB + 1]); // mid-finger webbing
      }
    };

    if (pose.hands && pose.hands.length > 0) {
      for (const hand of pose.hands) {
        if (!hand?.points?.[0]) continue;
        const wrist = hand.points[0];
        const fingerTips = [
          hand.points[4] ?? wrist,
          hand.points[8] ?? wrist,
          hand.points[12] ?? wrist,
          hand.points[16] ?? wrist,
          hand.points[20] ?? wrist,
        ];
        addFingerWireframe(wrist, fingerTips);
      }
    } else {
      const leftTips = [
        [leftWr[0] - shSpan * 0.08, leftWr[1] + shSpan * 0.025],
        [leftWr[0] - shSpan * 0.10, leftWr[1] + shSpan * 0.01],
        [leftWr[0] - shSpan * 0.105, leftWr[1] - shSpan * 0.01],
        [leftWr[0] - shSpan * 0.10, leftWr[1] - shSpan * 0.025],
        [leftWr[0] - shSpan * 0.085, leftWr[1] - shSpan * 0.035],
      ] as [number, number][];

      const rightTips = [
        [rightWr[0] + shSpan * 0.08, rightWr[1] + shSpan * 0.025],
        [rightWr[0] + shSpan * 0.10, rightWr[1] + shSpan * 0.01],
        [rightWr[0] + shSpan * 0.105, rightWr[1] - shSpan * 0.01],
        [rightWr[0] + shSpan * 0.10, rightWr[1] - shSpan * 0.025],
        [rightWr[0] + shSpan * 0.085, rightWr[1] - shSpan * 0.035],
      ] as [number, number][];

      addFingerWireframe(leftWr, leftTips);
      addFingerWireframe(rightWr, rightTips);
    }
  }

  return { vertices, edges };
}

export const IDLE_POSE: PoseSketchPayload = {
  points: [
    [0.34, 0.58], // leftSh
    [0.66, 0.58], // rightSh
    [0.20, 0.58], // leftEl
    [0.80, 0.58], // rightEl
    [0.08, 0.58], // leftWr
    [0.92, 0.58], // rightWr
    [0.02, 0.605],
    [0.98, 0.605],
    [0.01, 0.59],
    [0.99, 0.59],
    [0.015, 0.57],
    [0.985, 0.57],
    [0.41, 0.94], // leftHip
    [0.59, 0.94], // rightHip
  ],
  edges: [],
}
