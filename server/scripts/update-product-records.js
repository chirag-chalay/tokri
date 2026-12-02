import '../src/config/env.js'
import { open, readFile, writeFile } from 'node:fs/promises'
import { isAbsolute } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import { getModelByName, Resource } from '@adminjs/prisma'
import { PrismaClient } from '@prisma/client'
import { syncProductTax, validateProductFields } from '../src/admin/product-handlers.js'

const [mode, inputPath, outputPath] = process.argv.slice(2)
// The standalone job records its changes in the receipt and leaves the server's
// background audit outbox to the running server.
const prisma = new PrismaClient()
const include = { categoryLinks: { orderBy: { categoryId: 'asc' } }, taxInfo: true }
const editable = new Set(['name', 'description', 'priceValue', 'weight', 'isActive'])

function databaseTarget() {
  const url = new URL(process.env.DATABASE_URL)
  return { server: url.hostname, port: url.port || '3306', database: url.pathname.slice(1), socket: url.searchParams.get('socket') }
}

function assert(condition, message) {
  if (!condition) throw new Error(message)
}

const snapshot = (row) => JSON.parse(JSON.stringify(row))

async function loadProduct(db, id) {
  const product = await db.product.findUnique({ where: { id }, include })
  return product ? snapshot(product) : null
}

async function saveProduct(db, adapter, id, fields, syncTax) {
  validateProductFields(fields)
  await adapter.update(id, fields)
  if (syncTax) await syncProductTax(id, db)
}

async function prepare(spec) {
  assert(Array.isArray(spec.products) && spec.products.length, 'Provide product IDs and fields to update.')
  const ids = new Set()
  const entries = []
  for (const { id, slug, fields } of spec.products) {
    assert(id && slug && !ids.has(id), `Invalid or duplicate product ID for ${slug}`)
    ids.add(id)
    const before = await loadProduct(prisma, id)
    assert(before?.slug === slug, `Could not confirm product ID and slug for ${slug}`)
    assert(Object.keys(fields).every((key) => editable.has(key)), `Unsupported field for ${slug}`)
    validateProductFields(fields)
    const patch = Object.fromEntries(Object.entries(fields).filter(([key, value]) => String(before[key]) !== String(value)))
    entries.push({ before, patch })
  }
  return { target: databaseTarget(), createdAt: new Date().toISOString(), entries, pending: spec.pending || [] }
}

async function apply(plan) {
  assert(isDeepStrictEqual(plan.target, databaseTarget()), 'The connected database differs from the approved plan.')
  assert(plan.entries.length > 0, 'The plan has no products.')
  // Reserve this receipt before starting. A crash or uncertain commit requires inspection of
  // the receipt and database before retrying. An approved snapshot is never regenerated here.
  const receipt = await open(outputPath, 'wx', 0o600)
  try {
    await prisma.$transaction(async (db) => {
      const adapter = new Resource({ model: getModelByName('Product'), client: db })
      const changes = []
      for (const { before, patch } of plan.entries) {
        assert(Object.keys(patch).every((key) => editable.has(key)), `Unsupported field for ${before.slug}`)
        assert(isDeepStrictEqual(await loadProduct(db, before.id), before), `Product has changed since the dry run: ${before.slug}`)
        if (!Object.keys(patch).length) continue
        const syncTax = Object.hasOwn(patch, 'name')
        await saveProduct(db, adapter, before.id, patch, syncTax)
        const after = await loadProduct(db, before.id)
        for (const [key, value] of Object.entries(patch)) {
          assert(String(after[key]) === String(value), `Could not verify ${key} for ${before.slug}`)
        }
        changes.push({ before, after, fields: Object.keys(patch), syncTax })
      }
      await receipt.writeFile(JSON.stringify({ target: plan.target, changes }, null, 2) + '\n')
      await receipt.sync()
    }, { isolationLevel: 'Serializable', timeout: 30000 })
  } finally {
    await receipt.close()
  }
}

async function rollback(receipt) {
  assert(isDeepStrictEqual(receipt.target, databaseTarget()), 'The connected database differs from the receipt.')
  await prisma.$transaction(async (db) => {
    const adapter = new Resource({ model: getModelByName('Product'), client: db })
    for (const { before, after, fields, syncTax } of receipt.changes) {
      assert(fields.every((key) => editable.has(key)), `Unsupported field for ${before.slug}`)
      assert(isDeepStrictEqual(await loadProduct(db, before.id), after), `Product has changed since the update: ${before.slug}`)
      await saveProduct(db, adapter, before.id, Object.fromEntries(fields.map((field) => [field, before[field]])), false)
      if (syncTax && before.taxInfo) {
        const { id, productId, createdAt, updatedAt, ...data } = before.taxInfo
        await db.productTax.update({ where: { productId }, data })
      } else if (syncTax) {
        await db.productTax.delete({ where: { productId: before.id } })
      }
    }
  }, { isolationLevel: 'Serializable', timeout: 30000 })
}

try {
  assert(['plan', 'apply', 'rollback'].includes(mode) && isAbsolute(inputPath || '') &&
    (mode === 'rollback' ? !outputPath : isAbsolute(outputPath || '')),
  'Usage: node scripts/update-product-records.js plan|apply /absolute/input.json /absolute/output.json, or rollback /absolute/receipt.json')
  const input = JSON.parse(await readFile(inputPath, 'utf8'))
  if (mode === 'plan') {
    const plan = await prepare(input)
    await writeFile(outputPath, JSON.stringify(plan, null, 2) + '\n', { flag: 'wx', mode: 0o600 })
    console.table(plan.entries.map(({ before, patch }) => ({
      slug: before.slug,
      changes: Object.entries(patch).map(([field, value]) => {
        const display = (entry) => field === 'description' ? String(entry).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim() : String(entry)
        return `${field}: ${display(before[field])} → ${display(value)}`
      }).join(' | '),
    })))
    console.log('Database:', plan.target, 'Pending:', plan.pending)
  } else if (mode === 'apply') {
    await apply(input)
    console.log('Catalog changes committed. Backup and verification receipt:', outputPath)
  } else {
    await rollback(input)
    console.log('Catalog changes rolled back.')
  }
} catch (error) {
  console.error(error.message)
  process.exitCode = 1
} finally {
  await prisma.$disconnect()
}
