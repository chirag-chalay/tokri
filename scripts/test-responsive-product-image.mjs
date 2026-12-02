import assert from 'node:assert/strict'
import { responsiveProductImage } from '../src/lib/responsiveProductImage.js'

for (const src of [undefined, '', 'data:image/svg+xml,x', 'https://other.example/uploads/photo.webp', '/uploads/vector.svg', '/uploads/animated.gif', '/uploads/../private/photo.jpg']) {
  assert.deepEqual(responsiveProductImage(src), {}, `Leave unsupported/original content unchanged: ${src}`)
}
for (const src of ['/uploads/products/fruit.webp', 'https://tokriii.com/uploads/products/fruit.webp', 'https://server.tokriii.com/uploads/products/fruit.webp']) {
  const props = responsiveProductImage(src, '140px')
  const variants = props.srcSet.split(', ')
  assert.ok(variants.length > 1)
  for (const candidate of variants) {
    const [path] = candidate.split(' ')
    const url = new URL(path, 'https://tokriii.com')
    assert.equal(url.origin, 'https://tokriii.com')
    assert.equal(url.pathname, '/_next/image')
    assert.equal(url.searchParams.get('url'), '/uploads/products/fruit.webp')
  }
  assert.equal(props['data-original-src'], src, 'Keep the untouched original for fallback')
  assert.equal(props.sizes, '140px')
}
console.log('PASS: first-party thumbnails are responsive; originals/external/unsupported images remain safe.')
