import { ArrowUpRight, ChevronRight, CreditCard, Leaf, ShieldCheck, Star } from 'lucide-react'
import TrackingProduct from './TrackingProduct'
import ProductDetailsBlock from './ProductDetailsBlock'
import ProductPhoto from './ProductPhoto'
import ProductPurchase from './ProductPurchase'
import ProductDelivery from './ProductDelivery'
import RelatedProductCard from './RelatedProductCard'

const benefits = [
  { icon: Leaf, title: 'Quality checked', description: 'We inspect fresh fruit and pack it with care before dispatch.', link: '/freshness-guarantee' },
  { icon: CreditCard, title: 'Flexible payment', description: 'Pay online or choose cash on delivery where available.' },
  { icon: ShieldCheck, title: 'Help if something is wrong', description: 'See how to request help for damaged, missing or incorrect items.', link: '/returns-policy' },
]

export default function ProductPageContent({ product, reviews, linkComponent, relatedProducts }) {
  const Link = linkComponent
  const category = product.category
  const categorySlug = category?.slug || product.categoryId
  const categoryUrl = categorySlug ? `/shop?category=${encodeURIComponent(categorySlug)}` : '/shop'
  const categoryLabel = category?.label || 'Shop'
  const price = Number(product.priceValue)
  const previous = Number(product.oldPriceValue)
  const hasDiscount = Number.isFinite(previous) && previous > price && price > 0
  const discount = hasDiscount ? Math.round((1 - price / previous) * 100) : 0
  const hasRatings = reviews?.count > 0 && Number.isFinite(reviews.average)

  return (
    <main className="product-detail product-page">
      <TrackingProduct product={product} />
      <div className="product-page-inner">
        <nav aria-label="Breadcrumb" className="product-breadcrumb">
          <Link to="/" className="hover:underline">Home</Link>
          <ChevronRight size={14} aria-hidden="true" />
          <Link to={categoryUrl} className="hover:underline">{categoryLabel}</Link>
        </nav>

        <div className="product-hero">
          <div className="product-summary min-w-0">
            <h1 className="product-title">{product.name}</h1>
            {(product.badge || hasRatings) && (
              <div className="mt-2 flex flex-wrap items-center gap-2 text-sm">
                {product.badge && <span className="product-pack-size">{product.badge}</span>}
                {hasRatings && (
                  <a href="#product-reviews" className="product-rating-link hover:underline">
                    <Star size={14} className="fill-current" aria-hidden="true" />
                    <span aria-label={`${reviews.average.toFixed(1)} out of 5`}>{reviews.average.toFixed(1)}</span>
                    <span className="product-secondary-text text-xs">({reviews.count} {reviews.count === 1 ? 'review' : 'reviews'})</span>
                  </a>
                )}
              </div>
            )}
          </div>

          <ProductPhoto key={product.id} product={product} />
          <ProductPurchase product={product} hasDiscount={hasDiscount} discount={discount} />
          <ProductDelivery />

          <section aria-labelledby="product-benefits-title" className="product-benefits">
            <h2 id="product-benefits-title" className="product-section-title">Why shop with Tokriii?</h2>
            <ul className="product-benefits-list">
              {benefits.map(({ icon, title, description, link }) => {
                const Icon = icon
                return (
                  <li key={title} className="product-benefit">
                    <span className="product-benefit-icon"><Icon size={19} aria-hidden="true" /></span>
                    <div>
                      {link ? (
                        <Link to={link} className="product-benefit-title hover:underline">
                          {title}<ArrowUpRight size={13} aria-hidden="true" />
                        </Link>
                      ) : <strong className="product-benefit-title">{title}</strong>}
                      <p className="product-secondary-text text-sm">{description}</p>
                    </div>
                  </li>
                )
              })}
            </ul>
          </section>
        </div>

        {(product.description || product.weight) && <ProductDetailsBlock html={product.description} weight={product.weight} />}

        {reviews && (
          <section id="product-reviews" aria-labelledby="product-reviews-title" className="product-lower-section scroll-mt-36">
            <h2 id="product-reviews-title" className="product-section-title">Customer reviews</h2>
            {hasRatings ? (
              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                {reviews.items.map((review) => (
                  <article key={review.id} className="product-review-card min-w-0 rounded-xl p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                      <span className="break-words font-semibold">{review.name}</span>
                      <span className="inline-flex items-center gap-1 text-amber-300" aria-label={`${review.rating} out of 5 stars`}>
                        <Star size={14} className="fill-current" aria-hidden="true" />{review.rating} / 5
                      </span>
                    </div>
                    <h3 className="mt-2 break-words text-sm font-bold">{review.title}</h3>
                    <p className="product-secondary-text break-words text-sm leading-relaxed">{review.content}</p>
                  </article>
                ))}
              </div>
            ) : <div className="product-secondary-text mt-2 text-sm">No reviews for this product yet.</div>}
          </section>
        )}

        {relatedProducts.length > 0 && (
          <section className="product-lower-section">
            <div className="mb-3 flex items-baseline justify-between gap-3">
              <h2 className="product-section-title">More from {category?.label || 'Tokriii'}</h2>
              <Link to={categoryUrl} className="product-text-link shrink-0 text-sm font-bold hover:underline">View all</Link>
            </div>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 sm:gap-3 md:grid-cols-4 lg:grid-cols-5">
              {relatedProducts.map((item) => <RelatedProductCard key={item.id} product={item} />)}
            </div>
          </section>
        )}
      </div>
    </main>
  )
}
