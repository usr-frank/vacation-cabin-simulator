#!/usr/bin/env node
// Mobile asset budget check for public/assets/ (runs in CI).
//
//   node scripts/check-assets.mjs
//
// Fails (exit 1) if:
//   1. A .glb has a mesh primitive that is not Draco-compressed
//      (KHR_draco_mesh_compression), or the file is not a valid GLB.
//   2. A texture (embedded in a .glb or a loose image file) is larger than
//        - 512×512  for anything under public/assets/props/ or characters/
//        - 1024×1024 for everything else (cabin, terrain, ...)
//   3. The estimated runtime GPU memory of all assets exceeds RUNTIME_BUDGET_MB
//      (iOS WebKit reloads tabs at ~300 MB total; assets get half of that).
//   4. The worst character combination in a public/assets/characters/character_*.glb
//      (always-shown parts + glasses + the biggest hairstyle + one outfit and the
//      bare skin it leaves) reaches CHARACTER_TRI_BUDGET triangles. Mesh nodes carry
//      a `part` extra (see tools/blender/build_character_skinned.py).
//
// Zero dependencies on purpose.

import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const ROOT = 'public/assets';
const RUNTIME_BUDGET_MB = 150;
const PROP_MAX = 512;
const CHARACTER_TRI_BUDGET = 10_000;
const DEFAULT_MAX = 1024;
const IMAGE_EXT = /\.(png|jpe?g|webp|ktx2)$/i;

const problems = [];
const rows = [];
let runtimeBytes = 0;
let diskBytes = 0;

const MB = (b) => (b / 1024 / 1024).toFixed(2);
const maxSizeFor = (path) => (/(^|\/)(props|characters)\//.test(path) ? PROP_MAX : DEFAULT_MAX);

/** Worst character combination per file: path → { outfit, tris }. */
const characterWorst = new Map();

/** Width/height of PNG, JPEG, WebP or KTX2 data, or undefined if unrecognised. */
function imageSize(buf) {
  if (buf.length > 24 && buf.readUInt32BE(0) === 0x89504e47) {
    return { w: buf.readUInt32BE(16), h: buf.readUInt32BE(20), kind: 'png' };
  }
  if (buf.length > 4 && buf[0] === 0xff && buf[1] === 0xd8) {
    let i = 2;
    while (i + 9 < buf.length) {
      if (buf[i] !== 0xff) return undefined;
      const marker = buf[i + 1];
      const len = buf.readUInt16BE(i + 2);
      const isSOF = marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker);
      if (isSOF) return { w: buf.readUInt16BE(i + 7), h: buf.readUInt16BE(i + 5), kind: 'jpeg' };
      i += 2 + len;
    }
    return undefined;
  }
  if (
    buf.length > 30 &&
    buf.toString('ascii', 0, 4) === 'RIFF' &&
    buf.toString('ascii', 8, 12) === 'WEBP'
  ) {
    const chunk = buf.toString('ascii', 12, 16);
    if (chunk === 'VP8 ')
      return { w: buf.readUInt16LE(26) & 0x3fff, h: buf.readUInt16LE(28) & 0x3fff, kind: 'webp' };
    if (chunk === 'VP8L') {
      const b = buf.readUInt32LE(21);
      return { w: (b & 0x3fff) + 1, h: ((b >> 14) & 0x3fff) + 1, kind: 'webp' };
    }
    if (chunk === 'VP8X')
      return { w: buf.readUIntLE(24, 3) + 1, h: buf.readUIntLE(27, 3) + 1, kind: 'webp' };
  }
  if (buf.length > 28 && buf.toString('latin1', 1, 7) === 'KTX 20') {
    return { w: buf.readUInt32LE(20), h: buf.readUInt32LE(24), kind: 'ktx2' };
  }
  return undefined;
}

/** GPU bytes for a texture: RGBA8 + mips, or ~1 byte/px for GPU-compressed KTX2. */
function textureBytes({ w, h, kind }) {
  return Math.ceil(w * h * (kind === 'ktx2' ? 1 : 4) * (4 / 3));
}

function checkTexture(label, size, max) {
  if (!size) {
    problems.push(`${label}: unrecognised image format`);
    return 0;
  }
  if (size.w > max || size.h > max) {
    problems.push(`${label}: ${size.w}×${size.h} exceeds ${max}×${max}`);
  }
  return textureBytes(size);
}

const COMPONENTS = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT2: 4, MAT3: 9, MAT4: 16 };
const COMPONENT_BYTES = { 5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4 };

function checkGlb(path, buf) {
  if (buf.length < 20 || buf.toString('ascii', 0, 4) !== 'glTF') {
    problems.push(`${path}: not a valid binary glTF (.glb)`);
    return;
  }
  const jsonLen = buf.readUInt32LE(12);
  if (buf.toString('ascii', 16, 20) !== 'JSON') {
    problems.push(`${path}: first GLB chunk is not JSON`);
    return;
  }
  const json = JSON.parse(buf.toString('utf8', 20, 20 + jsonLen));
  const binStart = 20 + jsonLen + 8;
  const max = maxSizeFor(path);

  // 1. Draco on every primitive.
  let primitives = 0;
  let uncompressed = 0;
  for (const mesh of json.meshes ?? []) {
    for (const prim of mesh.primitives ?? []) {
      primitives++;
      if (!prim.extensions?.KHR_draco_mesh_compression) uncompressed++;
    }
  }
  if (uncompressed) {
    problems.push(
      `${path}: ${uncompressed}/${primitives} mesh primitives are not Draco-compressed`,
    );
  }

  // 2. Embedded textures.
  let texBytes = 0;
  for (const [i, img] of (json.images ?? []).entries()) {
    const label = `${path} › image ${i}${img.name ? ` "${img.name}"` : ''}`;
    if (img.bufferView === undefined) {
      problems.push(`${label}: external image URIs are not allowed; embed textures in the .glb`);
      continue;
    }
    const view = json.bufferViews[img.bufferView];
    const start = binStart + (view.byteOffset ?? 0);
    texBytes += checkTexture(label, imageSize(buf.subarray(start, start + view.byteLength)), max);
  }

  // 3. Geometry memory once decoded (accessor sizes are the decoded sizes).
  let geoBytes = 0;
  for (const acc of json.accessors ?? []) {
    geoBytes += acc.count * (COMPONENTS[acc.type] ?? 4) * (COMPONENT_BYTES[acc.componentType] ?? 4);
  }

  // 4. Skinned characters: the worst outfit combination.
  if (/(^|\/)characters\/character_[^/]*\.glb$/i.test(path)) {
    const trisOf = (node) => {
      let tris = 0;
      for (const prim of json.meshes?.[node.mesh]?.primitives ?? []) {
        const acc = json.accessors[prim.indices ?? prim.attributes?.POSITION];
        tris += (acc?.count ?? 0) / 3;
      }
      return tris;
    };
    const parts = (json.nodes ?? []).filter((n) => n.mesh !== undefined && n.extras?.part);
    const sum = (pick) => parts.filter(pick).reduce((t, n) => t + trisOf(n), 0);
    const always = sum((n) => ['skin', 'eyes', 'brows', 'glasses'].includes(n.extras.part));
    const hair = Math.max(0, ...parts.filter((n) => n.extras.part === 'hair').map(trisOf));
    const outfits = parts.filter((n) => n.extras.part === 'outfit');
    if (!outfits.length || !hair)
      problems.push(`${path}: no hair/outfit parts (mesh nodes with part extras)`);
    for (const o of outfits) {
      const id = o.extras.variant;
      const tris =
        always +
        hair +
        trisOf(o) +
        sum((n) => n.extras.part === 'skinFor' && n.extras.outfit === id);
      const best = characterWorst.get(path);
      if (!best || tris > best.tris) characterWorst.set(path, { outfit: id, tris });
    }
  }

  runtimeBytes += texBytes + geoBytes;
  rows.push([
    path,
    MB(buf.length),
    MB(texBytes + geoBytes),
    `${primitives} prims, ${(json.images ?? []).length} tex`,
  ]);
}

function walk(dir) {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) walk(full);
    else {
      const path = relative(ROOT, full).replaceAll('\\', '/');
      const buf = readFileSync(full);
      diskBytes += buf.length;
      if (/\.glb$/i.test(name)) checkGlb(path, buf);
      else if (/\.gltf$/i.test(name))
        problems.push(`${path}: use binary .glb with Draco, not .gltf`);
      else if (IMAGE_EXT.test(name)) {
        const bytes = checkTexture(path, imageSize(buf), maxSizeFor(path));
        runtimeBytes += bytes;
        rows.push([path, MB(buf.length), MB(bytes), 'texture']);
      }
    }
  }
}

if (existsSync(ROOT)) walk(ROOT);

if (rows.length) {
  console.log('Asset                                    disk MB  runtime MB  notes');
  for (const [p, d, r, n] of rows)
    console.log(`${p.padEnd(40)} ${d.padStart(7)} ${r.padStart(11)}  ${n}`);
}
for (const [path, { outfit, tris }] of characterWorst) {
  console.log(
    `Character ${path}: worst ${Math.round(tris)} of ${CHARACTER_TRI_BUDGET} triangles (${outfit})`,
  );
  if (tris >= CHARACTER_TRI_BUDGET)
    problems.push(
      `${path}: worst combination is ${Math.round(tris)} triangles (budget ${CHARACTER_TRI_BUDGET})`,
    );
}
const summary = `runtime ≈ ${MB(runtimeBytes)} MB of ${RUNTIME_BUDGET_MB} MB budget, ${MB(diskBytes)} MB on disk`;
if (runtimeBytes > RUNTIME_BUDGET_MB * 1024 * 1024) {
  problems.push(`public/assets/: ${summary} — over budget`);
}

if (problems.length) {
  console.error('\n✖ Asset budget check failed:\n');
  for (const p of problems) console.error(`  • ${p}`);
  console.error('\nSee README → "3D asset pipeline" for the limits.\n');
  process.exit(1);
}
console.log(`✔ Asset budget check passed (${rows.length} assets; ${summary}).`);
