export default function ProductDetailsBlock({ html, weight }) {
  const description = typeof html === 'string'
    ? html.replace(/^\s*<h([1-4])\b[^>]*>\s*Product Details\s*<\/h\1>/i, '')
    : ''

  return (
    <section id="product-details" className="product-lower-section scroll-mt-36" aria-labelledby="product-details-title">
      <div className="product-information">
        <h2 id="product-details-title" className="product-section-title">Product details</h2>
        {description && <div className="product-details" dangerouslySetInnerHTML={{ __html: description }} />}
        {weight && (
          <dl className="product-facts">
            <div>
              <dt className="product-secondary-text text-xs">Pack size</dt>
              <dd className="font-semibold">{weight}</dd>
            </div>
          </dl>
        )}
      </div>
    </section>
  )
}
