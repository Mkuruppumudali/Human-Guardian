import { useEffect, useRef } from 'react'
import type React from 'react'
import { FACE_MESH_EDGE_COUNT, FACE_MESH_EDGES } from '../data/faceMeshTessellation'

export type FaceSketchPayload = {
  mesh: [number, number][]
  pose?: [number, number][]
}

type Props = {
  sketch: FaceSketchPayload | null
  live: boolean
  cameraOk?: boolean
}

function lerp(a: number, b: number, t: number) {
  return a + (b - a) * t
}

// Mutates `current` in-place toward `target` — avoids per-frame array allocation.
function lerpMeshInPlace(current: Float32Array, target: [number, number][], t: number): void {
  const len = Math.min(current.length / 2, target.length)
  for (let i = 0; i < len; i++) {
    const j = i * 2
    const [tx, ty] = target[i]!
    current[j] = lerp(current[j]!, tx, t)
    current[j + 1] = lerp(current[j + 1]!, ty, t)
  }
}

// Accepts a flat Float32Array where index i*2=x, i*2+1=y for point i.
function drawWireframe(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  mesh: Float32Array,
  pointCount: number,
) {
  ctx.clearRect(0, 0, width, height)

  const drawW = width
  const drawH = height
  const faceScale = 1.72
  const centerX = drawW / 2
  const centerY = drawH / 2 - drawH * 0.12

  const g = ctx.createLinearGradient(0, 0, 0, height)
  g.addColorStop(0, '#000')
  g.addColorStop(1, '#02060a')
  ctx.fillStyle = g
  ctx.fillRect(0, 0, width, height)

  ctx.save()
  ctx.scale(-1, 1)
  ctx.translate(-drawW, 0)

  ctx.lineJoin = 'round'
  ctx.lineCap = 'round'
  ctx.globalCompositeOperation = 'lighter'

  ctx.strokeStyle = 'rgba(6, 182, 212, 0.12)'
  ctx.lineWidth = Math.max(1.4, Math.min(4, drawW * 0.0028))
  ctx.shadowColor = 'rgba(6, 182, 212, 0.95)'
  ctx.shadowBlur = 32
  ctx.beginPath()
  for (let i = 0; i < FACE_MESH_EDGE_COUNT; i++) {
    const a = FACE_MESH_EDGES[i * 2]!
    const b = FACE_MESH_EDGES[i * 2 + 1]!
    if (a >= pointCount || b >= pointCount) continue
    const ax = (mesh[a * 2]! - 0.5) * drawW * faceScale + centerX
    const ay = (mesh[a * 2 + 1]! - 0.5) * drawH * faceScale + centerY
    const bx = (mesh[b * 2]! - 0.5) * drawW * faceScale + centerX
    const by = (mesh[b * 2 + 1]! - 0.5) * drawH * faceScale + centerY
    ctx.moveTo(ax, ay)
    ctx.lineTo(bx, by)
  }
  ctx.stroke()

  ctx.shadowBlur = 10
  ctx.strokeStyle = 'rgba(56, 189, 248, 0.98)'
  ctx.lineWidth = Math.max(1.0, Math.min(2.4, drawW * 0.0018))
  ctx.beginPath()
  for (let i = 0; i < FACE_MESH_EDGE_COUNT; i++) {
    const a = FACE_MESH_EDGES[i * 2]!
    const b = FACE_MESH_EDGES[i * 2 + 1]!
    if (a >= pointCount || b >= pointCount) continue
    const ax = (mesh[a * 2]! - 0.5) * drawW * faceScale + centerX
    const ay = (mesh[a * 2 + 1]! - 0.5) * drawH * faceScale + centerY
    const bx = (mesh[b * 2]! - 0.5) * drawW * faceScale + centerX
    const by = (mesh[b * 2 + 1]! - 0.5) * drawH * faceScale + centerY
    ctx.moveTo(ax, ay)
    ctx.lineTo(bx, by)
  }
  ctx.stroke()

  ctx.shadowBlur = 6
  ctx.fillStyle = 'rgba(56, 189, 248, 0.95)'
  for (let i = 0; i < pointCount; i += 8) {
    const px = (mesh[i * 2]! - 0.5) * drawW * faceScale + centerX
    const py = (mesh[i * 2 + 1]! - 0.5) * drawH * faceScale + centerY
    ctx.beginPath()
    ctx.arc(px, py, Math.max(1.4, drawW * 0.0032), 0, Math.PI * 2)
    ctx.fill()
  }

  ctx.restore()
}

// WireframeCanvas owns interpolation — no React state updates per frame.
// It lerps a reused Float32Array toward the latest target mesh on every RAF tick.
function WireframeCanvas({ targetRef }: { targetRef: React.RefObject<FaceSketchPayload | null> }) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const currentMeshRef = useRef<Float32Array | null>(null)

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    let rafId = 0
    const paint = () => {
      const target = targetRef.current?.mesh
      if (target?.length) {
        if (!currentMeshRef.current || currentMeshRef.current.length !== target.length * 2) {
          // First frame or mesh size changed — initialise buffer from target directly.
          const buf = new Float32Array(target.length * 2)
          for (let i = 0; i < target.length; i++) {
            buf[i * 2] = target[i]![0]
            buf[i * 2 + 1] = target[i]![1]
          }
          currentMeshRef.current = buf
        } else {
          lerpMeshInPlace(currentMeshRef.current, target, 0.78)
        }

        const rect = canvas.getBoundingClientRect()
        const dpr = window.devicePixelRatio || 1
        const w = Math.max(1, Math.floor(rect.width * dpr))
        const h = Math.max(1, Math.floor(rect.height * dpr))
        if (canvas.width !== w || canvas.height !== h) {
          canvas.width = w
          canvas.height = h
        }
        drawWireframe(ctx, w, h, currentMeshRef.current, target.length)
      }
      rafId = requestAnimationFrame(paint)
    }

    rafId = requestAnimationFrame(paint)
    return () => cancelAnimationFrame(rafId)
  }, [targetRef])

  return <canvas ref={canvasRef} className="face-sketch__wireframe" aria-hidden />
}

export default function FaceSketch({ sketch, live, cameraOk }: Props) {
  const targetRef = useRef<FaceSketchPayload | null>(null)
  targetRef.current = sketch

  const statusLabel = !live
    ? 'Start Live to mirror your face movements here.'
    : cameraOk === false
      ? 'Waiting for camera…'
      : 'Dense face mesh tracks your movement in real time.'

  return (
    <div className={`face-sketch${live ? ' face-sketch--live' : ''}`}>
      <div className="face-sketch__canvas">
        {live ? (
          <WireframeCanvas targetRef={targetRef} />
        ) : (
          <svg viewBox="0 0 1 1" className="face-sketch__svg face-sketch__svg--idle" aria-hidden>
            {[
              [0.5, 0.26], [0.52, 0.27], [0.54, 0.28], [0.56, 0.3], [0.58, 0.32],
              [0.6, 0.35], [0.62, 0.38], [0.63, 0.42], [0.63, 0.46], [0.62, 0.5],
              [0.6, 0.54], [0.57, 0.57], [0.53, 0.6], [0.5, 0.62], [0.47, 0.6],
              [0.43, 0.57], [0.4, 0.54], [0.38, 0.5], [0.37, 0.46], [0.37, 0.42],
              [0.38, 0.38], [0.4, 0.35], [0.42, 0.32], [0.44, 0.3], [0.46, 0.28],
              [0.48, 0.27],
            ].map((p, i) => (
              <circle key={i} cx={p[0]} cy={p[1]} r="0.006" className="face-sketch__dot" />
            ))}
          </svg>
        )}
      </div>
      <p className="face-sketch__caption">{statusLabel}</p>
    </div>
  )
}
