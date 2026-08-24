/**
 * Low-resolution land outlines for the offline globe fallback.
 * Coordinates are a deliberately reduced tracing of Natural Earth 1:110m land
 * (public domain). They are display context only, never an analytic boundary.
 */
export const LAND_OUTLINES: ReadonlyArray<ReadonlyArray<readonly [number, number]>> = [
  [[-168,72],[-141,70],[-126,72],[-110,68],[-96,72],[-80,65],[-61,52],[-53,47],[-66,44],[-81,26],[-97,18],[-105,23],[-117,32],[-124,49],[-139,58],[-168,72]],
  [[-73,83],[-20,81],[-18,70],[-42,60],[-54,61],[-61,72],[-73,83]],
  [[-81,12],[-73,-7],[-69,-20],[-61,-38],[-69,-55],[-76,-42],[-80,-15],[-81,12]],
  [[-17,37],[-5,36],[10,37],[25,32],[35,31],[51,12],[43,-12],[35,-35],[18,-35],[10,-22],[-5,-5],[-17,15],[-17,37]],
  [[-10,36],[-10,44],[2,51],[20,60],[32,70],[48,70],[60,78],[105,77],[140,63],[180,66],[170,52],[142,45],[130,34],[120,23],[105,5],[92,8],[78,23],[67,25],[52,40],[40,42],[29,40],[20,45],[8,44],[-10,36]],
  [[112,-11],[154,-10],[153,-28],[139,-39],[116,-35],[112,-11]],
  [[130,31],[145,44],[142,31],[130,31]],
  [[47,-13],[51,-26],[44,-25],[47,-13]],
  [[-180,-68],[-120,-72],[-60,-70],[0,-72],[60,-68],[120,-73],[180,-68],[180,-90],[-180,-90],[-180,-68]],
]

export const EARTH_IMAGERY_URL = 'https://unpkg.com/three-globe/example/img/earth-blue-marble.jpg'
export const EARTH_GEOGRAPHY_ATTRIBUTION = 'NASA Blue Marble imagery'
export const EARTH_FALLBACK_ATTRIBUTION = 'Natural Earth 1:110m land (public domain)'
