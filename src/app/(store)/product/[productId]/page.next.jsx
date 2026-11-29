import { notFound } from 'next/navigation'
import ProductView from '../../../_components/ProductView'
import { publicGet } from '../../../../lib/server/public-api'
import { getProduct, cleanHtml, plainText, assetUrl, detailMetadata, jsonLd } from '../../../../lib/server/content'
import { canonicalOrigin } from '../../../../lib/server/indexing'
import { generateProductSeo, toAbsoluteUrl } from '../../../../lib/server/seo-defaults'

export async function generateMetadata({ params }) {
  const { productId } = await params
  const product = await getProduct(productId)
  return product ? detailMetadata('product', product) : {}
}

export default async function ProductPage({ params }) {
  const { productId } = await params
  const item = await getProduct(productId)
  if (!item) notFound()
  const categoryQuery = item.categoryId ? `&category=${encodeURIComponent(item.categoryId)}` : ''
  const [items, reviews] = await Promise.all([
    publicGet(`/products?limit=12${categoryQuery}`).catch(() => []),
    publicGet(`/products/${encodeURIComponent(item.slug)}/reviews`, { timeoutMs: 1800 }).catch(() => null),
  ])
  const seen = new Set([item.slug || productId])
  const relatedProducts = []
  for (const related of Array.isArray(items) ? items : []) {
    const id = related.slug || related.id
    if (seen.has(id)) continue
    seen.add(id)
    relatedProducts.push({ ...related, id, image: assetUrl(related.image) })
    if (relatedProducts.length >= 10) break
  }
  const product = { ...item, id: item.slug || item.id, image: assetUrl(item.image), description: cleanHtml(item.description) }
  const url = `${canonicalOrigin}/product/${encodeURIComponent(item.slug)}`
  const productImg = toAbsoluteUrl(item.image)
  const isAvailable = (item.stock > 0 || item.stock === undefined) && item.isActive !== false

  const seo = generateProductSeo(item)
  const productDescription = seo.description || (item.description ? plainText(item.description) : null)

  const json = {
    '@context': 'https://schema.org',
    '@type': 'Product',
    name: item.name,
    ...(productDescription ? { description: productDescription } : {}),
    ...(productImg ? { image: productImg } : {}),
    sku: item.slug || item.id,
    brand: {
      '@type': 'Brand',
      name: item.isImported ? 'Tokriii Imported' : 'Tokriii',
    },
    ...(reviews?.count > 0 && Number.isFinite(reviews.average) ? {
      aggregateRating: {
        '@type': 'AggregateRating',
        ratingValue: Number(reviews.average.toFixed(1)),
        reviewCount: reviews.count,
        bestRating: 5,
      },
    } : {}),
    ...(item.currency && Number.isFinite(Number(item.priceValue)) ? {
      offers: {
        '@type': 'Offer',
        url,
        priceCurrency: item.currency,
        price: item.priceValue,
        priceValidUntil: '2027-12-31',
        itemCondition: 'https://schema.org/NewCondition',
        availability: isAvailable ? 'https://schema.org/InStock' : 'https://schema.org/OutOfStock',
        seller: {
          '@type': 'Organization',
          name: 'Tokriii',
        },
      },
    } : {}),
  }
  const breadcrumbItems = [{ name: 'Home', item: `${canonicalOrigin}/` }]
  if (item.category?.label && (item.category.slug || item.categoryId)) {
    breadcrumbItems.push({ name: item.category.label, item: `${canonicalOrigin}/shop?category=${encodeURIComponent(item.category.slug || item.categoryId)}` })
  }
  breadcrumbItems.push({ name: item.name, item: url })
  const breadcrumbs = { '@context': 'https://schema.org', '@type': 'BreadcrumbList',
    itemListElement: breadcrumbItems.map((entry, index) => ({ '@type': 'ListItem', position: index + 1, ...entry })) }
  return <><script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLd(json) }} /><script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLd(breadcrumbs) }} /><ProductView product={product} relatedProducts={relatedProducts} reviews={reviews} /></>
}
