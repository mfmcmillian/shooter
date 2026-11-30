// Small in-place edits to a .glb, with no Blender round trip (which renames clips and materials).
//
//   node tools/glb_edit.cjs prune <file.glb> <regex>   remove every node whose name matches, with its geometry
//   node tools/glb_edit.cjs glow  <file.glb> <0-1>     make every textured material light itself from its own colour map
//
// Both are safe to run twice: the second run finds nothing left to change.
const fs = require('fs')

function read(file) {
  const bytes = fs.readFileSync(file), jsonLength = bytes.readUInt32LE(12)
  const json = JSON.parse(bytes.toString('utf8', 20, 20 + jsonLength))
  const binStart = 20 + jsonLength + 8
  return { json, bin: bytes.subarray(binStart, binStart + bytes.readUInt32LE(20 + jsonLength)) }
}

function write(file, json, bin) {
  let text = Buffer.from(JSON.stringify(json), 'utf8')
  text = Buffer.concat([text, Buffer.alloc((4 - text.length % 4) % 4, 0x20)])
  const body = Buffer.concat([bin, Buffer.alloc((4 - bin.length % 4) % 4)])
  const header = Buffer.alloc(12), jsonHead = Buffer.alloc(8), binHead = Buffer.alloc(8)
  header.writeUInt32LE(0x46546c67, 0); header.writeUInt32LE(2, 4); header.writeUInt32LE(28 + text.length + body.length, 8)
  jsonHead.writeUInt32LE(text.length, 0); jsonHead.writeUInt32LE(0x4e4f534a, 4)
  binHead.writeUInt32LE(body.length, 0); binHead.writeUInt32LE(0x004e4942, 4)
  fs.writeFileSync(file, Buffer.concat([header, jsonHead, text, binHead, body]))
}

/** Keeps the listed entries of `list`, and returns how old indices map to new ones. */
function compact(list, used) {
  const map = new Map(), kept = []
  list.forEach((item, i) => { if (used.has(i)) { map.set(i, kept.length); kept.push(item) } })
  return { map, kept }
}

function prune(file, pattern) {
  const { json, bin } = read(file), match = new RegExp(pattern)
  const gone = new Set()
  const drop = i => { if (gone.has(i)) return; gone.add(i); for (const c of json.nodes[i].children || []) drop(c) }
  json.nodes.forEach((n, i) => { if (match.test(n.name || '')) drop(i) })
  if (gone.size === 0) { console.log(`${file}: nothing matches ${pattern}`); return }
  for (const skin of json.skins || []) if (skin.joints.some(j => gone.has(j))) throw new Error('refusing to remove a skin joint')

  const nodes = compact(json.nodes, new Set(json.nodes.map((_, i) => i).filter(i => !gone.has(i))))
  for (const n of nodes.kept) if (n.children) { n.children = n.children.filter(c => !gone.has(c)).map(c => nodes.map.get(c)); if (!n.children.length) delete n.children }
  for (const s of json.scenes) s.nodes = s.nodes.filter(i => !gone.has(i)).map(i => nodes.map.get(i))
  for (const skin of json.skins || []) { skin.joints = skin.joints.map(j => nodes.map.get(j)); if (skin.skeleton !== undefined) skin.skeleton = nodes.map.get(skin.skeleton) }
  for (const a of json.animations || []) {
    a.channels = a.channels.filter(c => !gone.has(c.target.node))
    for (const c of a.channels) c.target.node = nodes.map.get(c.target.node)
  }
  json.nodes = nodes.kept

  const meshes = compact(json.meshes, new Set(json.nodes.filter(n => n.mesh !== undefined).map(n => n.mesh)))
  for (const n of json.nodes) if (n.mesh !== undefined) n.mesh = meshes.map.get(n.mesh)
  json.meshes = meshes.kept

  const usedAccessors = new Set()
  for (const m of json.meshes) for (const p of m.primitives) {
    for (const a of Object.values(p.attributes)) usedAccessors.add(a)
    if (p.indices !== undefined) usedAccessors.add(p.indices)
    for (const t of p.targets || []) for (const a of Object.values(t)) usedAccessors.add(a)
  }
  for (const a of json.animations || []) for (const c of a.channels) { const s = a.samplers[c.sampler]; usedAccessors.add(s.input); usedAccessors.add(s.output) }
  for (const skin of json.skins || []) if (skin.inverseBindMatrices !== undefined) usedAccessors.add(skin.inverseBindMatrices)
  const accessors = compact(json.accessors, usedAccessors)
  for (const m of json.meshes) for (const p of m.primitives) {
    for (const k of Object.keys(p.attributes)) p.attributes[k] = accessors.map.get(p.attributes[k])
    if (p.indices !== undefined) p.indices = accessors.map.get(p.indices)
    for (const t of p.targets || []) for (const k of Object.keys(t)) t[k] = accessors.map.get(t[k])
  }
  for (const a of json.animations || []) for (const s of a.samplers) { s.input = accessors.map.get(s.input) ?? s.input; s.output = accessors.map.get(s.output) ?? s.output }
  for (const skin of json.skins || []) if (skin.inverseBindMatrices !== undefined) skin.inverseBindMatrices = accessors.map.get(skin.inverseBindMatrices)
  json.accessors = accessors.kept

  const usedViews = new Set()
  for (const a of json.accessors) if (a.bufferView !== undefined) usedViews.add(a.bufferView)
  for (const i of json.images || []) if (i.bufferView !== undefined) usedViews.add(i.bufferView)
  const views = compact(json.bufferViews, usedViews)
  const parts = []; let offset = 0
  for (const v of views.kept) {
    const data = bin.subarray(v.byteOffset || 0, (v.byteOffset || 0) + v.byteLength), pad = (4 - data.length % 4) % 4
    v.byteOffset = offset; parts.push(data, Buffer.alloc(pad)); offset += data.length + pad
  }
  for (const a of json.accessors) if (a.bufferView !== undefined) a.bufferView = views.map.get(a.bufferView)
  for (const i of json.images || []) if (i.bufferView !== undefined) i.bufferView = views.map.get(i.bufferView)
  json.bufferViews = views.kept
  const packed = Buffer.concat(parts); json.buffers[0].byteLength = packed.length
  write(file, json, packed)
  console.log(`${file}: removed ${gone.size} nodes, ${bin.length - packed.length} bytes of geometry`)
}

function glow(file, amount) {
  const { json, bin } = read(file), level = Number(amount); let changed = 0
  for (const m of json.materials || []) {
    const map = m.pbrMetallicRoughness?.baseColorTexture
    if (!map) continue
    m.emissiveTexture = { index: map.index }; m.emissiveFactor = [level, level, level]; changed++
  }
  write(file, json, bin)
  console.log(`${file}: ${changed} materials glow at ${level}`)
}

const [command, file, value] = process.argv.slice(2)
if (command === 'prune' && file && value) prune(file, value)
else if (command === 'glow' && file && value) glow(file, value)
else { console.error('usage: glb_edit.cjs prune <file.glb> <regex> | glow <file.glb> <0-1>'); process.exit(1) }
