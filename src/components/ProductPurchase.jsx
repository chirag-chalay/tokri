'use client'

import { useSyncExternalStore } from 'react'
import CartControl from './CartControl'

const subscribe = () => () => {}
const clientSnapshot = () => true
const serverSnapshot = () => false

export default function ProductPurchase({ product, hasDiscount, discount }) {
  const ready = useSyncExternalStore(subscribe, clientSnapshot, serverSnapshot)
  const available = !(Number.isInteger(product.stock) && product.stock <= 0) && product.isActive !== false

  return (
    <section className="product-purchase" aria-label="Purchase options">
      <div className="product-price-info min-w-0">
        {product.weight && <span className="product-pack-size">{product.weight}</span>}
        <div className="product-price-line">
          <span className="product-price">{product.price}</span>
          {hasDiscount && product.oldPrice && <del aria-label={`Original price ${product.oldPrice}`}>{product.oldPrice}</del>}
          {discount > 0 && <span className="product-discount">{discount}% off</span>}
        </div>
        <p className="product-tax-note">Inclusive of all taxes</p>
      </div>
      <div className="product-purchase-action">
        {available ? (
          ready ? <CartControl product={product} variant="block" /> : (
            <button type="button" disabled className="product-add-button">Add to cart</button>
          )
        ) : <span className="product-sold-out">Out of stock</span>}
      </div>
    </section>
  )
}
