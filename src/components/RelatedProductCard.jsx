'use client'

import { Link } from '../lib/navigation'
import CatalogImage from './CatalogImage'
import DeferredCartControl from './DeferredCartControl'

export default function RelatedProductCard({ product }) {
  const price = Number(product.priceValue)
  const previous = Number(product.oldPriceValue)
  const discounted = previous > price && price > 0 && product.oldPrice
  const unavailable = Number.isInteger(product.stock) && product.stock <= 0
  const target = `/product/${encodeURIComponent(product.slug || product.id)}`

  return (
    <article className="product-recommendation flex min-w-0 flex-col rounded-xl p-2.5">
      <Link to={target} className="block rounded-lg hover:underline">
        <CatalogImage
          src={product.image}
          alt=""
          className="aspect-[4/3] w-full rounded-lg bg-[#f5f6f2] object-contain"
        />
        <h3 className="mt-2 line-clamp-2 text-sm font-bold leading-tight">{product.name}</h3>
      </Link>
      {product.weight && <span className="product-secondary-text mt-1 text-xs">{product.weight}</span>}
      <div className="mt-auto flex items-end justify-between gap-1 pt-2">
        <div className="min-w-0">
          <span className="block text-sm font-bold">{product.price}</span>
          {discounted && <del className="product-secondary-text block text-xs">{product.oldPrice}</del>}
        </div>
        <div className="shrink-0">
          {unavailable
            ? <span className="product-secondary-text text-xs">Out of stock</span>
            : <DeferredCartControl defer product={product} />}
        </div>
      </div>
    </article>
  )
}
