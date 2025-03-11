const test = require('brittle')
const b4a = require('b4a')
const createTempDir = require('test-tmp')
const Hypercore = require('hypercore')
const Bitfield = require('hypercore/lib/bitfield.js')

const audit = require('./')

test('audit - basic', async function (t) {
  const dir = await createTempDir(t)
  const core = new Hypercore(dir)

  for (let i = 0; i < 127; i++) {
    await core.append('block-' + i)
  }

  t.is(core.length, 127)

  const report = await audit(core.state.storage, { dryRun: true })

  t.is(report.bits, 127)
  t.is(report.blocks, 127)
  t.is(report.droppedBlocks, 0)
  t.is(report.droppedBits, 0)
  t.is(report.droppedTreeNodes, 0)
  t.is(report.corrupt, false)
})

test('audit - dropped bits', async function (t) {
  const dir = await createTempDir(t)
  const core = new Hypercore(dir)

  for (let i = 0; i < 127; i++) {
    await core.append('block-' + i)
  }

  t.is(core.length, 127)

  await dropBlock(core.state.storage, 100)

  const report = await audit(core.state.storage, { dryRun: true })

  t.is(report.bits, 126)
  t.is(report.blocks, 126)
  t.is(report.droppedBlocks, 0)
  t.is(report.droppedBits, 1)
  t.is(report.droppedTreeNodes, 0)
  t.is(report.corrupt, false)
})

test('audit - dropped blocks', async function (t) {
  const dir = await createTempDir(t)
  const core = new Hypercore(dir)

  for (let i = 0; i < 127; i++) {
    await core.append('block-' + i)
  }

  t.is(core.length, 127)

  await setBit(core.state.storage, 100, false)

  const report = await audit(core.state.storage, { dryRun: true })

  t.is(report.bits, 126)
  t.is(report.blocks, 126)
  t.is(report.droppedBlocks, 1)
  t.is(report.droppedBits, 0)
  t.is(report.droppedTreeNodes, 0)
  t.is(report.corrupt, false)
})

test('audit - dropped tree node', async function (t) {
  const dir = await createTempDir(t)
  const core = new Hypercore(dir)

  for (let i = 0; i < 127; i++) {
    await core.append('block-' + i)
  }

  t.is(core.length, 127)

  await dropTreeNode(core.state.storage, 201)

  const report = await audit(core.state.storage, { dryRun: true })

  t.is(report.bits, 127)
  t.is(report.blocks, 127)
  t.is(report.droppedBlocks, 0)
  t.is(report.droppedBits, 0)
  t.is(report.droppedTreeNodes, 1)
  t.is(report.corrupt, false)
})

test('audit - dropped block hash', async function (t) {
  const dir = await createTempDir(t)
  const core = new Hypercore(dir)

  for (let i = 0; i < 127; i++) {
    await core.append('block-' + i)
  }

  t.is(core.length, 127)

  await dropTreeNode(core.state.storage, 200)

  const report = await audit(core.state.storage, { dryRun: true })

  t.is(report.bits, 127)
  t.is(report.blocks, 126)
  t.is(report.droppedBlocks, 1)
  t.is(report.droppedBits, 0)
  t.is(report.droppedTreeNodes, 1)
  t.is(report.corrupt, false)
})

test('audit - dropped root', async function (t) {
  const dir = await createTempDir(t)
  const core = new Hypercore(dir)

  for (let i = 0; i < 127; i++) {
    await core.append('block-' + i)
  }

  t.is(core.length, 127)

  const index = core.state.roots[0].index
  await dropTreeNode(core.state.storage, index)

  const report = await audit(core.state.storage, { dryRun: true })

  t.is(report.bits, 127)
  t.is(report.blocks, 127)
  t.is(report.droppedBlocks, 0)
  t.is(report.droppedBits, 0)
  t.is(report.droppedTreeNodes, 1)
  t.is(report.corrupt, true)
})

test('audit - correct storage', async function (t) {
  const dir = await createTempDir(t)
  const core = new Hypercore(dir)

  for (let i = 0; i < 127; i++) {
    await core.append('block-' + i)
  }

  t.is(core.length, 127)

  await dropBlock(core.state.storage, 101)
  await dropTreeNode(core.state.storage, 201)
  await setBit(core.state.storage, 100, false)

  const report = await audit(core.state.storage, { dryRun: false })

  t.is(report.bits, 125)
  t.is(report.blocks, 125)
  t.is(report.droppedBlocks, 1)
  t.is(report.droppedBits, 1)
  t.is(report.droppedTreeNodes, 1)
  t.is(report.corrupt, false)

  const report2 = await audit(core.state.storage, { dryRun: true })

  t.is(report2.bits, 125)
  t.is(report2.blocks, 123)
  t.is(report2.droppedBlocks, 2)
  t.is(report2.droppedBits, 0)
  t.is(report2.droppedTreeNodes, 1)
  t.is(report2.corrupt, false)
})

test('audit - clear corrupt core', async function (t) {
  const dir = await createTempDir(t)
  const core = new Hypercore(dir)

  for (let i = 0; i < 127; i++) {
    await core.append('block-' + i)
  }

  t.is(core.length, 127)

  await dropBlock(core.state.storage, 101)
  await dropTreeNode(core.state.storage, 201)
  await setBit(core.state.storage, 100, false)

  const report = await audit(core.state.storage, { dryRun: false })

  t.is(report.bits, 125)
  t.is(report.blocks, 125)
  t.is(report.droppedBlocks, 1)
  t.is(report.droppedBits, 1)
  t.is(report.droppedTreeNodes, 1)
  t.is(report.corrupt, false)

  const report2 = await audit(core.state.storage, { dryRun: true })

  t.is(report2.bits, 125)
  t.is(report2.blocks, 123)
  t.is(report2.droppedBlocks, 2)
  t.is(report2.droppedBits, 0)
  t.is(report2.droppedTreeNodes, 1)
  t.is(report2.corrupt, false)
})

test('audit - clear corrupt core', async function (t) {
  const dir = await createTempDir(t)
  const core = new Hypercore(dir)

  for (let i = 0; i < 127; i++) {
    await core.append('block-' + i)
  }

  t.is(core.length, 127)

  const index = core.state.roots[0].index
  await dropTreeNode(core.state.storage, index)

  const report = await audit(core.state.storage, { dryRun: false })

  t.is(report, null)

  await core.close()

  const reopen = new Hypercore(dir)
  await reopen.ready()

  t.is(reopen.length, 0)
  t.is(await reopen.has(0), false)
  t.is(await reopen.get(0, { wait: false }), null)
})

async function openBitfield (storage) {
  const head = await getHead(storage)
  return Bitfield.open(storage, head.length)
}

async function setBit (storage, indexes, value = false) {
  const bitfield = await openBitfield(storage)

  if (typeof indexes === 'number') indexes = [indexes]

  const pages = new Set()
  for (const index of indexes) {
    bitfield.set(index, value)
    pages.add(bitfield.getBitfield(index))
  }

  const tx = storage.write()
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

  return tx.flush()
}

function dropBlock (storage, indexes) {
  if (typeof indexes === 'number') indexes = [indexes]
  const tx = storage.write()

  for (const index of indexes) {
    tx.deleteBlock(index)
  }

  return tx.flush()
}

function dropTreeNode (storage, indexes) {
  if (typeof indexes === 'number') indexes = [indexes]
  const tx = storage.write()

  for (const index of indexes) {
    tx.deleteTreeNode(index)
  }

  return tx.flush()
}

function getHead (storage) {
  const rx = storage.read()
  const head = rx.getHead()
  rx.tryFlush()
  return head
}
