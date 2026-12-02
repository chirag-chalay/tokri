import '../src/config/env.js'
import { createReadStream } from 'node:fs'
import { readdir } from 'node:fs/promises'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { prisma } from '../src/lib/prisma.js'
import { campaignId, historyDigest, historyKeys } from '../src/services/appQrCampaign.js'

const logs = process.env.LOG_DIRECTORY
if (!historyDigest('backfill', 'configured')) throw new Error('Set a stable APP_QR_HISTORY_KEY before backfill.')
if (!logs) throw new Error('Set LOG_DIRECTORY to the directory holding retained activity logs.')
const apply = process.argv.includes('--apply')
const evidence = new Map()
function collect(key, firstSeenAt, source) {
  if (!key || !Number.isFinite(+firstSeenAt)) return
  if (!evidence.has(key) || firstSeenAt < evidence.get(key).firstSeenAt) {
    evidence.set(key, { key, firstSeenAt, source })
  }
}
function addCustomer(customer, timestamp, source) {
  for (const key of Object.values(historyKeys(customer) || {})) collect(key, timestamp, source)
}

try {
  const devices = await prisma.deviceToken.findMany({
    where: { platform: { in: ['android', 'ios'] } },
    select: { updatedAt: true, customer: { select: { id: true, phone: true } } },
  })
  for (const row of devices) addCustomer(row.customer, row.updatedAt, 'device-registration')
  const orders = await prisma.$queryRaw`
    SELECT o.createdAt, c.id, c.phone FROM \`Order\` o INNER JOIN Customer c ON c.id = o.customerId
    WHERE JSON_UNQUOTE(JSON_EXTRACT(o.trackingContext, '$.source')) = 'app'
      AND JSON_UNQUOTE(JSON_EXTRACT(o.trackingContext, '$.platform')) IN ('android','ios')
  `
  for (const row of orders) addCustomer(row, row.createdAt, 'native-order')

  const files = (await readdir(logs, { withFileTypes: true })).filter(file => file.isFile() &&
    /^(?:api|account|website)-\d{4}-\d\d-\d\d\.log$/.test(file.name))
  if (!files.length) throw new Error('No retained activity logs found.')
  let retainedEvents = 0
  for (const file of files) {
    const lines = createInterface({ input: createReadStream(join(logs, file.name)), crlfDelay: Infinity })
    for await (const line of lines) {
      try {
        const row = JSON.parse(line)
        if (!['android', 'ios'].includes(row.platform) || row.visitorKind !== 'customer' ||
            typeof row.verifiedCustomerId !== 'string' || !/^\d{1,10}$/.test(row.appBuild || '') ||
            typeof row.timestamp !== 'string') continue
        const date = new Date(row.timestamp)
        collect(historyDigest('account', row.verifiedCustomerId), date, 'authenticated-app-log')
        if (/^[\da-f]{64}$/.test(row.phoneLookupHash || '')) {
          collect(historyDigest('legacy-phone', row.phoneLookupHash), date, 'authenticated-app-log')
        }
        retainedEvents++
      } catch {
        // Ignore truncated log rows.
      }
    }
  }

  if (apply) {
    const rows = [...evidence.values()]
    await prisma.$transaction(async (tx) => {
      for (const row of rows) {
        await tx.appQrIdentityHistory.upsert({ where: { key: row.key }, create: row, update: {} })
        await tx.appQrIdentityHistory.updateMany({
          where: { key: row.key, firstSeenAt: { gt: row.firstSeenAt } },
          data: { firstSeenAt: row.firstSeenAt, source: row.source },
        })
      }
      const historyBackfilledAt = new Date()
      await tx.appQrCampaign.upsert({ where: { id: campaignId },
        create: { id: campaignId, historyBackfilledAt }, update: { historyBackfilledAt } })
    }, { timeout: 60000 })
  }
  console.log(JSON.stringify({ applied: apply, deviceRows: devices.length, orderRows: orders.length, retainedEvents, historyKeys: evidence.size }))
} finally {
  await prisma.$disconnect()
}
