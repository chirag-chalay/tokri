import assert from 'node:assert/strict'
import test from 'node:test'
import { getProductReviews } from '../src/services/productReviews.js'

test('product ratings use all approved reviews for one active product and expose only public review fields', async () => {
  const rows = [
    ...Array.from({ length: 6 }, (_, index) => ({ id: String(index), slug: 'fig', isApproved: true, isActive: true, rating: 5 })),
    { id: '6', slug: 'fig', isApproved: true, isActive: true, rating: 1 },
    { slug: 'fig', isApproved: false, isActive: true, rating: 1 },
    { slug: 'fig', isApproved: true, isActive: true, rating: 0 },
    { slug: 'other', isApproved: true, isActive: true, rating: 1 },
    { slug: null, isApproved: true, isActive: true, rating: 1 },
    { slug: 'inactive', isApproved: true, isActive: false, rating: 1 },
  ]
  const read = (where) => rows.filter((row) => row.slug === where.product.slug &&
    row.isActive === where.product.isActive && row.isApproved === where.isApproved &&
    row.rating >= where.rating.gte && row.rating <= where.rating.lte)
  const prisma = {
    review: {
      async aggregate({ where }) {
        const rows = read(where)
        return { _avg: { rating: rows.length ? rows.reduce((sum, row) => sum + row.rating, 0) / rows.length : null }, _count: { _all: rows.length } }
      },
      async findMany({ where, take, select }) {
        assert.deepEqual(select, { id: true, rating: true, title: true, content: true, name: true })
        return read(where).slice(0, take).map(({ id, rating }) => ({ id, rating }))
      },
    },
    $transaction: (reads) => Promise.all(reads),
  }
  const result = await getProductReviews(prisma, 'fig')
  assert.equal(result.count, 7)
  assert.equal(result.average, 31 / 7)
  assert.equal(result.items.length, 6)
  assert.deepEqual(await getProductReviews(prisma, 'inactive'), { average: null, count: 0, items: [] })
})
