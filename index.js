const crypto = require('hypercore-crypto')
const flat = require('flat-tree')
const b4a = require('b4a')
const Bitfield = require('hypercore/lib/bitfield.js')

module.exports = async function auditCore (storage, { tree = true, blocks = true, bitfield = true, dryRun = false } = {}) {
  const head = await getHead(storage)
  const length = head.length

  const stats = { treeNodes: 0, blocks: 0, bits: 0, droppedTreeNodes: 0, droppedBlocks: 0, droppedBits: 0, corrupt: false }

  const bits = await Bitfield.open(storage, length)

  const treeMap = new Map()
  const bitMap = allBits(bits)

  // load tree
  for await (const node of storage.createTreeNodeStream()) {
    treeMap.set(node.index, node)
  }

  // audit the tree
  if (tree) {
    let tx = null

    const roots = getRoots(treeMap, length)
    const stack = []

    for (const r of roots) {
      if (r.node === null) {
        if (!dryRun) {
          await storage.store.deleteCore(storage.core)
          return null
        }

        stats.corrupt = true
      }

      stack.push(r)
    }

    stats.treeNodes += roots.length

    while (stack.length > 0) {
      const { index, node } = stack.pop()

      if ((index & 1) === 0) continue

      const [left, right] = flat.children(index)

      const leftNode = treeMap.get(left)
      const rightNode = treeMap.get(right)

      if (node === null || isBadTree(node, leftNode, rightNode)) {
        if (!tx) tx = storage.write()
        const [l, r] = flat.spans(index)
        tx.deleteTreeNodeRange(l, r + 1)
        stats.droppedTreeNodes++
        continue
      }

      if (!leftNode) continue

      stats.treeNodes += 2

      stack.push({ index: leftNode.index, node: leftNode })
      stack.push({ index: rightNode.index, node: rightNode })
    }

    if (tx && !dryRun && !stats.corrupt) await tx.flush()
  }

  // audit the blocks
  if (blocks) {
    let tx = null
    let bit = bitMap.next()

    for await (const block of storage.createBlockStream()) {
      if (bitfield) {
        const pages = new Set()

        while (bit.value < block.index) {
          stats.droppedBits++

          if (!dryRun) {
            bits.set(bit.value, false)

            const page = bits.getBitfield(bit.value)
            pages.add(page)
          }

          bit = bitMap.next()
        }

        if (!dryRun) {
          if (!tx) tx = storage.write()

          for (const page of pages) {
            if (!page.bitfield) {
              tx.deleteBitfieldPage(page.index)
              continue
            }

            const buf = b4a.from(
              page.bitfield.buffer,
              page.bitfield.byteOffset,
              page.bitfield.byteLength
            )

            tx.putBitfieldPage(page.index, buf)
          }
        }

        if (bit.done || bit.value > block.index) {
          if (!tx) tx = storage.write()
          tx.deleteBlock(block.index)
          stats.droppedBlocks++
          continue
        }

        stats.bits++
        bit = bitMap.next()
      }

      if (!bits.get(block.index)) {
        if (!tx) tx = storage.write()
        tx.deleteBlock(block.index)
        stats.droppedBlocks++
        continue
      }

      const treeNode = treeMap.get(2 * block.index)

      if (isBadBlock(treeNode, block.value)) {
        if (!tx) tx = storage.write()
        tx.deleteBlock(block.index)
        stats.droppedBlocks++
        continue
      }

      stats.blocks++
    }

    if (tx && !dryRun && !stats.corrupt) await tx.flush()
  }

  return stats
}

function isBadBlock (node, block) {
  if (!node) return true
  const hash = crypto.data(block)
  return !b4a.equals(hash, node.hash) || node.size !== block.byteLength
}

function isBadTree (parent, left, right) {
  if (!left && !right) return false
  if (!left || !right) return true
  const hash = crypto.parent(left, right)
  return !b4a.equals(hash, parent.hash) || parent.size !== (left.size + right.size)
}

function * allBits (bitfield) {
  let i = 0
  if (bitfield.get(0)) yield 0
  while (true) {
    i = bitfield.findFirst(true, i + 1)
    if (i === -1) break
    yield i
  }
}

function getRoots (map, length) {
  const indexes = flat.fullRoots(2 * length)
  const roots = new Array(indexes.length)

  for (let i = 0; i < indexes.length; i++) {
    const index = indexes[i]
    const node = map.get(index) || null
    roots[i] = { index, node }
  }

  return roots
}

function getHead (storage) {
  const rx = storage.read()
  const head = rx.getHead()
  rx.tryFlush()
  return head
}
