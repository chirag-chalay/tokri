import assert from 'node:assert/strict'
import test from 'node:test'
import { chooseCustomerName, syncCustomerNameFromOrder } from '../src/services/customerNameSync.js'

const customer = { id: 'account', name: ' \t ', phone: '9876543210' }
const cod = {
  id: 'cod', customerId: customer.id, status: 'pending', paymentStatus: 'pending', paymentMode: 'cod',
  codConfirmedAt: new Date(), address: { name: '  Riya   Singh ', phone: '+91 (98765) 43210' },
}

test('only confirmed orders with the same account and registered mobile can supply a name', () => {
  assert.deepEqual(chooseCustomerName(customer, [cod], cod.id), { name: 'Riya Singh' })
  for (const changes of [
    { customerId: 'someone-else' }, { status: 'cancelled' }, { paymentStatus: 'failed' },
    { paymentStatus: 'refunded' }, { codConfirmedAt: null }, { inventoryReleasedAt: new Date() },
    { address: { name: 'Riya', phone: '9876543211' } }, { address: { name: 'Riya', phone: 'invalid9876543210' } },
    { address: { name: 'Customer', phone: '9876543210' } },
  ]) assert.equal(chooseCustomerName(customer, [{ ...cod, ...changes }]).name, undefined)
  const paid = { ...cod, paymentMode: 'online', paymentStatus: 'paid', razorpayOrderId: 'order_x', razorpayPaymentId: 'pay_x' }
  assert.equal(chooseCustomerName(customer, [paid]).name, 'Riya Singh')
  assert.equal(chooseCustomerName(customer, [{ ...paid, razorpayPaymentId: null }]).name, undefined)
  assert.equal(chooseCustomerName({ ...customer, name: 'Already saved' }, [cod]).name, undefined)
})

test('conflicting names and an ineligible trigger are skipped', () => {
  const another = { ...cod, id: 'another', address: { ...cod.address, name: 'Arun' } }
  assert.equal(chooseCustomerName(customer, [cod, another]).reason, 'conflictingNames')
  assert.equal(chooseCustomerName(customer, [cod, { ...another, address: { ...cod.address, name: 'riya singh' } }]).name, 'Riya Singh')
  const differentPhone = { ...another, address: { ...another.address, phone: '9876543211' } }
  assert.equal(chooseCustomerName(customer, [cod, differentPhone], another.id).reason, 'ineligibleConfirmingOrder')
})

test('a name entered while the background job waits for the lock is preserved', async () => {
  const db = {
    customer: { findUnique: async () => customer },
    $transaction: async (work) => work({
      $queryRaw: async () => [],
      customer: { findUnique: async () => ({ ...customer, name: 'Saved by customer' }) },
      order: { findMany: async () => assert.fail('Name already exists') },
    }),
  }
  await syncCustomerNameFromOrder(db, cod)
})
