import * as THREE from 'three';

/**
 * Clamps a frame delta (seconds) so tab switches, breakpoint pauses, or
 * slow initial frames never introduce explosive animation or damping jumps.
 */
export function clampDelta(delta: number, maxDelta: number = 0.05): number {
  if (!Number.isFinite(delta) || delta <= 0) return 0;
  return Math.min(delta, maxDelta);
}

export function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(1, value));
}

/**
 * Frame-rate-independent exponential smoothing for scalar values.
 */
export function dampScalar(
  current: number,
  target: number,
  lambda: number,
  delta: number
): number {
  const dt = clampDelta(delta);
  if (dt === 0) return current;
  return THREE.MathUtils.damp(current, target, lambda, dt);
}

/**
 * Frame-rate-independent exponential smoothing for 3D vectors in-place.
 */
export function dampVector3(
  current: THREE.Vector3,
  target: THREE.Vector3,
  lambda: number,
  delta: number
): void {
  const dt = clampDelta(delta);
  if (dt === 0) return;
  current.x = THREE.MathUtils.damp(current.x, target.x, lambda, dt);
  current.y = THREE.MathUtils.damp(current.y, target.y, lambda, dt);
  current.z = THREE.MathUtils.damp(current.z, target.z, lambda, dt);
}

/**
 * Imperatively toggles group visibility based on opacity without triggering React re-renders.
 */
export function setGroupVisibleByOpacity(
  group: THREE.Object3D | null | undefined,
  opacity: number,
  threshold: number = 0.01
): boolean {
  if (!group) return false;
  const visible = opacity > threshold;
  group.visible = visible;
  return visible;
}

/**
 * Updates troika-three-text fillOpacity directly in useFrame (read by onBeforeRender)
 * so opacity fades execute on the GPU with zero React state churn.
 */
export function setTextFillOpacity(
  textMesh: (THREE.Object3D & { fillOpacity?: number }) | null | undefined,
  opacity: number
): void {
  if (!textMesh) return;
  textMesh.fillOpacity = clamp01(opacity);
}

/**
 * Updates Three.js material opacity directly in-place.
 */
export function setMaterialOpacity(
  material: THREE.Material | null | undefined,
  opacity: number
): void {
  if (!material) return;
  material.opacity = clamp01(opacity);
}
