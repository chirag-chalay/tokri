const PLACEHOLDER_NAMES = new Set(['customer', 'guest', 'unknown', 'n/a', 'null', 'undefined'])

export const customerNameFields = { id: true, name: true, phone: true, updatedAt: true }
const orderNameFields = {
  id: true, customerId: true, address: true, status: true, paymentMode: true, paymentStatus: true,
  codConfirmedAt: true, trackingContext: true, inventoryReleasedAt: true, razorpayOrderId: true, razorpayPaymentId: true,
}

function mobile(value) {
  if (typeof value !== 'string' || !/^[+() .\d-]+$/.test(value.trim())) return null
  const digits = value.replace(/\D/g, '')
  if (digits.length === 10) return digits
  return digits.length === 12 && digits.startsWith('91') ? digits.slice(2) : null
}

export function hasMissingCustomerName(name) {
  return name == null || (typeof name === 'string' && !name.trim())
}

function usableName(value) {
  if (typeof value !== 'string') return null
  const name = value.trim().replace(/\s+/gu, ' ')
  if (!/\p{L}/u.test(name) || /\p{Cc}/u.test(name) || [...name].length > 191 || PLACEHOLDER_NAMES.has(name.toLowerCase())) return null
  return name
}

function confirmed(order) {
  if (!order || order.status === 'cancelled' || order.inventoryReleasedAt || ['failed', 'refunded'].includes(order.paymentStatus)) return false
  if (order.paymentMode === 'cod') return Boolean(order.codConfirmedAt || order.trackingContext?.codConfirmed === true)
  return order.paymentMode === 'online' && order.paymentStatus === 'paid' && Boolean(order.razorpayOrderId && order.razorpayPaymentId)
}

export function chooseCustomerName(customer, orders, triggerId) {
  if (!customer || !hasMissingCustomerName(customer.name)) return { reason: 'alreadyNamedOrMissing' }
  const registered = mobile(customer.phone)
  if (!registered) return { reason: 'invalidRegisteredMobile' }

  const ownOrders = orders.filter((order) => order.customerId === customer.id)
  if (!ownOrders.length) return { reason: 'noOrders' }
  const confirmedOrders = ownOrders.filter(confirmed)
  if (!confirmedOrders.length) return { reason: 'noConfirmedOrders' }
  const matchingOrders = confirmedOrders.filter((order) => mobile(order.address?.phone) === registered)
  if (!matchingOrders.length) return { reason: 'noMatchingMobile' }

  const evidence = matchingOrders.map((order) => ({ id: order.id, name: usableName(order.address?.name) })).filter(({ name }) => name)
  if (!evidence.length) return { reason: 'noUsableName' }
  const names = new Set(evidence.map(({ name }) => name.normalize('NFKC').toLowerCase()))
  if (names.size !== 1) return { reason: 'conflictingNames' }
  if (triggerId && !evidence.some(({ id }) => id === triggerId)) return { reason: 'ineligibleConfirmingOrder' }
  return { name: evidence[0].name }
}

export async function customerNameOrders(db, customerId) {
  return db.order.findMany({
    where: { customerId }, select: orderNameFields, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
  })
}

export async function lockCustomerName(tx, id) {
  await tx.$queryRaw`SELECT id FROM Customer WHERE id = ${id} FOR UPDATE`
  return tx.customer.findUnique({ where: { id }, select: customerNameFields })
}

export async function syncCustomerNameFromOrder(db, order) {
  if (!order?.customerId || !confirmed(order) || !usableName(order.address?.name) || !mobile(order.address?.phone)) return
  const existing = await db.customer.findUnique({ where: { id: order.customerId }, select: { name: true, phone: true } })
  if (!existing || !hasMissingCustomerName(existing.name) || mobile(existing.phone) !== mobile(order.address.phone)) return

  await db.$transaction(async (tx) => {
    const customer = await lockCustomerName(tx, order.customerId)
    if (!customer || !hasMissingCustomerName(customer.name)) return
    const candidate = chooseCustomerName(customer, await customerNameOrders(tx, customer.id), order.id)
    if (candidate.name) await tx.customer.update({ where: { id: customer.id }, data: { name: candidate.name } })
  }, { isolationLevel: 'ReadCommitted', timeout: 3000, maxWait: 1000 })
}
