import type { BubbleKind, Point } from '../core/types'
import type { PxRect } from '../layout/templates'

export interface TailGeometry {
  /** Where the tail leaves the bubble outline. */
  base: Point
  /** The tail's end. Stops at TAIL_REACH of the way from the outline to the anchor. */
  tip: Point
}

export interface BubbleShape {
  /** SVG path data. Draw each with white fill and a black stroke. */
  paths: string[]
  tail: TailGeometry | null
}

/** The tail covers this share of the distance from the outline to the anchor. */
export const TAIL_REACH = 0.6
const MIN_TAIL = 10
const ARC_STEPS = 90

const f = (n: number) => (Math.round(n * 10) / 10).toString()

/**
 * Tail from an elliptical bubble toward an anchor, both in the same pixel space.
 * Returns null when the anchor is inside the bubble or the tail would be a stub.
 */
export function tailGeometry(box: PxRect, anchor: Point): TailGeometry | null {
  const cx = box.x + box.w / 2
  const cy = box.y + box.h / 2
  const a = box.w / 2
  const b = box.h / 2
  const dx = anchor.x - cx
  const dy = anchor.y - cy
  const k = Math.hypot(dx / a, dy / b)
  if (k <= 1) return null
  const base = { x: cx + dx / k, y: cy + dy / k }
  const tip = { x: base.x + (anchor.x - base.x) * TAIL_REACH, y: base.y + (anchor.y - base.y) * TAIL_REACH }
  if (Math.hypot(tip.x - base.x, tip.y - base.y) < MIN_TAIL) return null
  return { base, tip }
}

function ellipsePoint(box: PxRect, t: number): Point {
  return { x: box.x + box.w / 2 + (box.w / 2) * Math.cos(t), y: box.y + box.h / 2 + (box.h / 2) * Math.sin(t) }
}

function polygon(points: Point[]): string {
  return `M${points.map((p) => `${f(p.x)} ${f(p.y)}`).join('L')}Z`
}

/** One closed outline: an ellipse with a wedge cut out where the tail joins. */
function speechPath(box: PxRect, tail: TailGeometry | null): string {
  const pts: Point[] = []
  if (!tail) {
    for (let i = 0; i < ARC_STEPS; i++) pts.push(ellipsePoint(box, (2 * Math.PI * i) / ARC_STEPS))
    return polygon(pts)
  }
  const t = Math.atan2((tail.base.y - box.y - box.h / 2) / (box.h / 2), (tail.base.x - box.x - box.w / 2) / (box.w / 2))
  const half = 0.28
  const span = 2 * Math.PI - 2 * half
  for (let i = 0; i <= ARC_STEPS; i++) pts.push(ellipsePoint(box, t + half + (span * i) / ARC_STEPS))
  pts.push(tail.tip)
  return polygon(pts)
}

function circle(cx: number, cy: number, r: number): string {
  return `M${f(cx - r)} ${f(cy)}a${f(r)} ${f(r)} 0 1 0 ${f(2 * r)} 0a${f(r)} ${f(r)} 0 1 0 ${f(-2 * r)} 0Z`
}

/** Scalloped outline plus a trail of three dots toward the anchor. */
function thoughtPaths(box: PxRect, anchor: Point | null): { paths: string[]; tail: TailGeometry | null } {
  const bumps = 14
  const inner: PxRect = { x: box.x + box.w * 0.04, y: box.y + box.h * 0.04, w: box.w * 0.92, h: box.h * 0.92 }
  const pts: Point[] = []
  for (let i = 0; i < bumps; i++) pts.push(ellipsePoint(inner, (2 * Math.PI * i) / bumps))
  const chord = Math.hypot(pts[1]!.x - pts[0]!.x, pts[1]!.y - pts[0]!.y)
  const r = chord * 0.62
  let d = `M${f(pts[0]!.x)} ${f(pts[0]!.y)}`
  for (let i = 1; i <= bumps; i++) {
    const p = pts[i % bumps]!
    d += `A${f(r)} ${f(r)} 0 0 1 ${f(p.x)} ${f(p.y)}`
  }
  const paths = [d + 'Z']
  const tail = anchor ? tailGeometry(box, anchor) : null
  if (tail) {
    const radius = Math.min(box.w, box.h) * 0.07
    ;[0.2, 0.5, 0.85].forEach((s, i) => {
      const x = tail.base.x + (tail.tip.x - tail.base.x) * s
      const y = tail.base.y + (tail.tip.y - tail.base.y) * s
      paths.push(circle(x, y, radius * (1 - i * 0.28)))
    })
  }
  return { paths, tail }
}

/** Outline paths for a bubble. box and anchor share one pixel space. sfx has no outline. */
export function bubbleShape(kind: BubbleKind, box: PxRect, anchor: Point | null): BubbleShape {
  switch (kind) {
    case 'caption':
      return {
        paths: [`M${f(box.x)} ${f(box.y)}h${f(box.w)}v${f(box.h)}h${f(-box.w)}Z`],
        tail: null,
      }
    case 'thought':
      return thoughtPaths(box, anchor)
    case 'sfx':
      return { paths: [], tail: null }
    case 'speech':
    case 'shout': {
      const tail = anchor ? tailGeometry(box, anchor) : null
      return { paths: [speechPath(box, tail)], tail }
    }
  }
}
