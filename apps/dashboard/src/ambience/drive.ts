import { drivePose } from './motion'
import { createRoad } from './road'
import { drawWheels } from './wheels'

type Context = CanvasRenderingContext2D
type Painter = (context: Context, time: number) => void
const width = 1774
const height = 887
const ridgePeriod = 1510
export const skyUrl = new URL('../assets/solar-sky.png', import.meta.url).href
const canyonUrl = new URL('../assets/solar-canyon.png', import.meta.url).href

function surface(w: number, h: number) {
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  return canvas.getContext('2d')!
}

// The inner contour cuts a window through the arch to the distant dunes.
function canyonPlate(source: HTMLImageElement) {
  const c = surface(width, height)
  const outline = new Path2D(`
    M0 478 L43 413 91 358 103 310 127 262 136 227 161 201 201 196 222 207
    257 184 267 154 282 138 321 144 352 114 402 98 428 105 454 91
    470 69 514 54 541 61 558 53 616 40 660 34 685 48 686 75
    717 70 740 87 717 155 690 194 667 319 680 290 696 291 704 362
    740 348 761 291 786 287 794 342 826 369 867 385 936 406
    994 431 1090 460 1186 453 1232 444 1250 417 1260 417 1263 432
    1289 391 1319 392 1340 383 1363 325 1393 309 1411 311
    1428 339 1474 337 1493 365 1519 306 1557 301 1591 300
    1619 330 1650 362 1774 410 V887 H0 Z
    M512 213 L537 224 552 247 559 281 547 305 537 342 498 380
    487 375 468 325 468 303 461 287 474 274 485 237 Z`)
  c.save()
  c.clip(outline, 'evenodd')
  c.drawImage(source, 0, 0, width, height)
  c.restore()
  // Feather only the low, sandy part of the join. Keep the rocks opaque
  // when the planet travels behind them.
  c.globalCompositeOperation = 'destination-in'
  // Follow the slope of the cliff, then blend into the sand below it.
  const fade = c.createLinearGradient(0, 438, 36, 458)
  fade.addColorStop(0, '#0000')
  fade.addColorStop(1, '#000')
  c.fillStyle = fade
  c.fillRect(0, 0, width, height)
  const sand = c.createLinearGradient(0, 0, 130, 0)
  sand.addColorStop(0, '#0000')
  sand.addColorStop(1, '#000')
  c.fillStyle = sand
  c.fillRect(0, 0, width, height)
  const tile = surface(ridgePeriod, height)
  tile.drawImage(c.canvas, -ridgePeriod, 0)
  tile.drawImage(c.canvas, 0, 0)
  return tile.canvas
}

// Only the vehicle travels with the camera. The open space under its
// suspension stays transparent so terrain can be seen between the axles.
function roverPlate(source: HTMLImageElement) {
  const c = surface(490, 355)
  c.translate(-700, -290)
  const silhouette = new Path2D(`
    M771 448 L773 422 790 411 821 411 840 403 846 394 855 294 850 397
    864 392 892 392 900 396 898 374 931 376 934 388 921 389 922 396
    951 399 954 389 950 381 958 375 972 377 974 386 965 391 967 400
    1028 407 1028 414 1058 438 1082 444 1104 462 1102 489 1083 504
    1050 503 1087 542 1115 570 1112 592 1072 586 1046 579 991 599
    934 580 886 558 870 564 812 552 789 528 818 490 800 488 785 472 Z`)
  // Rear bogie and connecting axle, exposed through the moving wheel gaps.
  c.fillStyle = '#271419'
  c.fill(new Path2D('M733 519 L854 483 861 548 748 549 Z'))
  c.clip(silhouette)
  c.drawImage(source, 0, 0)
  return c.canvas
}

function groundShadow() {
  const c = surface(256, 64)
  const shade = c.createRadialGradient(0, 0, 0, 0, 0, 1)
  shade.addColorStop(0, '#1b0b0af5')
  shade.addColorStop(0.5, '#250c11bc')
  shade.addColorStop(1, '#40151a00')
  c.setTransform(128, 0, 0, 32, 128, 32)
  c.fillStyle = shade
  c.fillRect(-1, -1, 2, 2)
  return c.canvas
}

function buildDrive(original: HTMLImageElement, canyon: HTMLImageElement): Painter {
  const ridge = canyonPlate(canyon)
  const body = roverPlate(original)
  const road = createRoad(canyon)
  const shadow = groundShadow()
  return (c, time) => {
    const pose = drivePose(time)
    const offset = (pose.distance * 0.075) % ridgePeriod
    for (let x = -offset; x < width; x += ridgePeriod) c.drawImage(ridge, x, 0)
    road(c, pose.distance)
    c.save()
    c.translate(989 + pose.x, 604 + pose.x * 0.24)
    c.rotate(0.19)
    c.drawImage(shadow, -371, -41, 768, 112)
    c.restore()
    c.save()
    c.translate(pose.x, pose.x * 0.24)
    for (const [x, y] of [[742, 578], [816, 598], [930, 629], [1120, 631]]) {
      c.drawImage(shadow, x - 85, y - 15, 179, 32)
    }
    c.restore()
    c.save()
    c.translate(932 + pose.x, 550 + pose.y)
    c.rotate(pose.pitch)
    c.translate(-932, -550)
    c.drawImage(body, 700, 290)
    c.restore()
    // The sprung body rocks above the axles, which follow the road grade.
    c.save()
    c.translate(pose.x, pose.x * 0.24)
    drawWheels(c, pose.distance + pose.x)
    c.restore()
  }
}

async function decoded(url: string) {
  const image = new Image()
  image.src = url
  await image.decode()
  return image
}

// Share one set of textures across the Studio card, header and idle preview.
let pending: Promise<Painter> | undefined
export function loadDrive(originalUrl: string) {
  return pending ??= Promise.all([decoded(originalUrl), decoded(canyonUrl), decoded(skyUrl)])
    .then(([original, canyon]) => buildDrive(original, canyon))
    .catch(error => { pending = undefined; throw error })
}
