const TILE_SIZE = 256

export const clampLatitude = (latitude: number) => Math.max(-85.0511, Math.min(85.0511, latitude))
export const longitudeToWorld = (longitude: number, worldSize: number) => ((longitude + 180) / 360) * worldSize
export const latitudeToWorld = (latitude: number, worldSize: number) => {
  const sin = Math.sin(clampLatitude(latitude) * Math.PI / 180)
  return (0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * worldSize
}
export const worldToLongitude = (x: number, worldSize: number) => x / worldSize * 360 - 180
export const worldToLatitude = (y: number, worldSize: number) => 180 / Math.PI * Math.atan(Math.sinh(Math.PI * (1 - 2 * y / worldSize)))

/** WGS 84 longitude/latitude to the globe renderer's right-handed Cartesian space. */
export const geographicToCartesian = (longitude: number, latitude: number, radius: number) => {
  const phi = (90 - latitude) * Math.PI / 180
  const theta = (longitude + 180) * Math.PI / 180
  return { x: -radius * Math.sin(phi) * Math.cos(theta), y: radius * Math.cos(phi), z: radius * Math.sin(phi) * Math.sin(theta) }
}

export const EARTH_CAMERA_LATITUDE_LIMIT = 75

/** Normalizes an Earth camera vector and clamps it away from pole-crossing navigation flips. */
export function uprightEarthCameraDirection(position: { x: number; y: number; z: number }) {
  const length = Math.hypot(position.x, position.y, position.z)
  if (!Number.isFinite(length) || length === 0) return { x: 0, y: 0, z: 1 }
  const normalized = { x: position.x / length, y: position.y / length, z: position.z / length }
  const maximumY = Math.sin(EARTH_CAMERA_LATITUDE_LIMIT * Math.PI / 180)
  if (Math.abs(normalized.y) <= maximumY) return normalized
  const y = Math.sign(normalized.y) * maximumY
  const horizontalLength = Math.hypot(normalized.x, normalized.z)
  const targetHorizontalLength = Math.sqrt(1 - y * y)
  if (horizontalLength === 0) return { x: 0, y, z: targetHorizontalLength }
  return { x: normalized.x / horizontalLength * targetHorizontalLength, y, z: normalized.z / horizontalLength * targetHorizontalLength }
}

export function nearestWrappedWorldX(longitude: number, centerX: number, worldSize: number): number {
  const base = longitudeToWorld(longitude, worldSize)
  return base + Math.round((centerX - base) / worldSize) * worldSize
}

export function longitudeBounds(longitudes: number[]): { center: number; span: number } {
  if (longitudes.length === 0) return { center: 0, span: 360 }
  const normalized = longitudes.map(value => ((value % 360) + 360) % 360).sort((a, b) => a - b)
  if (normalized.length === 1) return { center: normalized[0] > 180 ? normalized[0] - 360 : normalized[0], span: 0 }
  let largestGap = -1
  let gapStart = 0
  for (let index = 0; index < normalized.length; index += 1) {
    const next = index === normalized.length - 1 ? normalized[0] + 360 : normalized[index + 1]
    const gap = next - normalized[index]
    if (gap > largestGap) { largestGap = gap; gapStart = normalized[index] }
  }
  const span = 360 - largestGap
  const arcStart = (gapStart + largestGap) % 360
  const centerNormalized = (arcStart + span / 2) % 360
  return { center: centerNormalized > 180 ? centerNormalized - 360 : centerNormalized, span }
}

export { TILE_SIZE }
