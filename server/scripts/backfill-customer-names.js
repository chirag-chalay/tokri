import { createHash } from 'node:crypto'
import { constants } from 'node:fs'
import { open } from 'node:fs/promises'
import { isDeepStrictEqual } from 'node:util'
import { PrismaClient } from '@prisma/client'
import {
  chooseCustomerName, customerNameFields, customerNameOrders, hasMissingCustomerName, lockCustomerName,
} from '../src/services/customerNameSync.js'

async function writePrivateFile(path, data) {
  const file = await open(path, 'wx', 0o600)
  try {
    await file.writeFile(JSON.stringify(data, null, 2) + '\n')
    await file.sync()
  } finally {
    await file.close()
  }
}

async function readPrivateFile(path, kind, database) {
  const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW)
  try {
    const info = await file.stat()
    if (!info.isFile() || info.uid !== process.getuid() || info.mode & 0o077) throw new Error('Use a private, owner-only file.')
    const data = JSON.parse(await file.readFile('utf8'))
    if (data.kind !== kind || data.database !== database || !Array.isArray(data.rows)) throw new Error('Invalid plan or database mismatch.')
    const ids = new Set()
    for (const row of data.rows) {
      if (typeof row.id !== 'string' || !row.id || ids.has(row.id) ||
          !(row.before === null || typeof row.before === 'string') || !hasMissingCustomerName(row.before) ||
          typeof row.after !== 'string' || hasMissingCustomerName(row.after) || !Number.isFinite(Date.parse(row.updatedAt))) {
        throw new Error('Invalid customer plan row.')
      }
      ids.add(row.id)
    }
    return data
  } finally {
    await file.close()
  }
}

async function dryRun(db, database, output) {
  const summary = { customers: 0, missingNames: 0, eligible: 0, skipped: {} }
  const rows = []
  let lastId
  for (;;) {
    const customers = await db.customer.findMany({
      select: customerNameFields, orderBy: { id: 'asc' }, take: 200,
      ...(lastId ? { where: { id: { gt: lastId } } } : {}),
    })
    if (!customers.length) break
    lastId = customers.at(-1).id
    summary.customers += customers.length
    for (const customer of customers) {
      if (!hasMissingCustomerName(customer.name)) continue
      summary.missingNames++
      const candidate = chooseCustomerName(customer, await customerNameOrders(db, customer.id))
      if (candidate.name) rows.push({ id: customer.id, before: customer.name, after: candidate.name, updatedAt: customer.updatedAt.toISOString() })
      else summary.skipped[candidate.reason] = (summary.skipped[candidate.reason] || 0) + 1
    }
  }
  summary.eligible = rows.length
  await writePrivateFile(output, { kind: 'customer-name-plan', database, createdAt: new Date().toISOString(), rows })
  return summary
}

async function apply(db, database, input, output) {
  const plan = await readPrivateFile(input, 'customer-name-plan', database)
  const batchTime = new Date()
  // Write recoverable before/after values before the first update, including on an interrupted run.
  const journal = { ...plan, kind: 'customer-name-rollback', appliedAt: batchTime.toISOString() }
  await writePrivateFile(output, journal)
  if (!isDeepStrictEqual(await readPrivateFile(output, journal.kind, database), journal)) throw new Error('Rollback backup verification failed.')
  let updated = 0
  for (const row of plan.rows) {
    updated += await db.$transaction(async (tx) => {
      const customer = await lockCustomerName(tx, row.id)
      if (!customer || customer.name !== row.before || customer.updatedAt.toISOString() !== row.updatedAt) return 0
      const candidate = chooseCustomerName(customer, await customerNameOrders(tx, row.id))
      if (candidate.name !== row.after) return 0
      await tx.customer.update({ where: { id: row.id }, data: { name: row.after, updatedAt: batchTime } })
      return 1
    }, { isolationLevel: 'ReadCommitted' })
  }
  return { updated, skipped: plan.rows.length - updated }
}

async function rollback(db, database, input) {
  const backup = await readPrivateFile(input, 'customer-name-rollback', database)
  if (typeof backup.appliedAt !== 'string' || !Number.isFinite(Date.parse(backup.appliedAt))) throw new Error('Invalid rollback timestamp.')
  let restored = 0
  for (const row of backup.rows) {
    restored += await db.$transaction(async (tx) => {
      const customer = await lockCustomerName(tx, row.id)
      if (!customer || customer.name !== row.after || customer.updatedAt.toISOString() !== backup.appliedAt) return 0
      await tx.customer.update({ where: { id: row.id }, data: { name: row.before, updatedAt: new Date(row.updatedAt) } })
      return 1
    }, { isolationLevel: 'ReadCommitted' })
  }
  return { restored, skipped: backup.rows.length - restored }
}

const [mode, input, output, ...extra] = process.argv.slice(2)
if (extra.length || !input || (mode === 'apply' ? !output : output || !['dry-run', 'rollback'].includes(mode))) {
  console.error('Usage: backfill-customer-names.js dry-run <plan> | apply <plan> <rollback-file> | rollback <rollback-file>')
  process.exitCode = 1
} else {
  const db = new PrismaClient()
  try {
    const [identity] = await db.$queryRaw`SELECT @@server_uuid AS serverId, DATABASE() AS databaseName`
    const database = createHash('sha256').update(`${identity.serverId}:${identity.databaseName}`).digest('hex')
    const summary = mode === 'dry-run' ? await dryRun(db, database, input)
      : mode === 'apply' ? await apply(db, database, input, output) : await rollback(db, database, input)
    console.log(JSON.stringify({ mode, ...summary }))
  } catch (error) {
    // Database errors can contain record values. Report the error classification only.
    console.error('Customer name backfill failed:', error.code || error.name)
    process.exitCode = 1
  } finally {
    await db.$disconnect()
  }
}
