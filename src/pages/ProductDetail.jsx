import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { fetchJson, normalizeProduct, normalizeProducts } from '../lib/api'
import ProductPageContent from '../components/ProductPageContent'

export default function ProductDetail() {
  const { productId } = useParams()
  const [product, setProduct] = useState(null)
  const [relatedProducts, setRelatedProducts] = useState([])
  const [reviews, setReviews] = useState(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let ignore = false

    // Preserve the existing loading reset when the product changes.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setLoading(true)
    fetchJson(`/products/${encodeURIComponent(productId)}`)
      .then(async (item) => {
        if (ignore) return
        const normalized = normalizeProduct(item)
        setProduct(normalized)
        setReviews(null)
        fetchJson(`/products/${encodeURIComponent(productId)}/reviews`)
          .then((data) => { if (!ignore) setReviews(data) })
          .catch(() => {})

        try {
          const categoryQuery = normalized.categoryId ? `&category=${encodeURIComponent(normalized.categoryId)}` : ''
          const items = await fetchJson(`/products?limit=12${categoryQuery}`)
          const seen = new Set([productId])
          const merged = []
          for (const related of normalizeProducts(items)) {
            if (seen.has(related.id)) continue
            seen.add(related.id)
            merged.push(related)
            if (merged.length >= 10) break
          }
          if (!ignore) setRelatedProducts(merged)
        } catch {
          if (!ignore) setRelatedProducts([])
        }
      })
      .catch(() => {
        if (!ignore) setProduct(null)
      })
      .finally(() => {
        if (!ignore) setLoading(false)
      })

    return () => {
      ignore = true
    }
  }, [productId])

  if (loading) {
    return (
      <main className="product-detail min-h-screen bg-canvas pb-16 pt-6">
        <div className="mx-auto max-w-6xl px-4 sm:px-6">
          <div className="mb-6 h-4 w-40 animate-pulse rounded bg-panel-2" />
          <div className="flex flex-col gap-8 md:flex-row">
            <div className="aspect-square w-full animate-pulse rounded-2xl bg-panel-2 md:w-[360px]" />
            <div className="flex-1 space-y-4 py-2">
              <div className="h-4 w-20 animate-pulse rounded bg-panel-2" />
              <div className="h-8 w-2/3 animate-pulse rounded bg-panel-2" />
              <div className="h-6 w-24 animate-pulse rounded bg-panel-2" />
              <div className="h-12 w-full max-w-xs animate-pulse rounded-xl bg-panel-2" />
            </div>
          </div>
        </div>
      </main>
    )
  }

  if (!product) {
    return (
      <main className="product-detail min-h-screen bg-canvas py-20">
        <div className="mx-auto max-w-lg px-4 text-center">
          <h1 className="text-2xl font-bold text-white">Product not found</h1>
          <p className="mt-3 text-muted">We could not find the product you were looking for.</p>
          <Link
            to="/"
            className="mt-8 inline-flex rounded-full bg-brand px-6 py-3 text-sm font-semibold text-black hover:bg-brand-hover"
          >
            Back to shop
          </Link>
        </div>
      </main>
    )
  }

  return <ProductPageContent product={product} relatedProducts={relatedProducts} reviews={reviews} linkComponent={Link} />
}
