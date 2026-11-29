'use client'

import { useRef } from 'react'
import { Maximize2, X } from 'lucide-react'
import CatalogImage from './CatalogImage'

export default function ProductPhoto({ product }) {
  const dialogRef = useRef(null)

  return (
    <div className="product-photo">
      <div className="product-photo-frame relative overflow-hidden">
        <CatalogImage
          src={product.image}
          alt={product.name}
          className="absolute inset-0 h-full w-full object-contain"
          loading="eager"
        />
        {product.image && (
          <button
            type="button"
            aria-label="Enlarge product photo"
            aria-haspopup="dialog"
            onClick={() => dialogRef.current.showModal()}
            className="product-photo-zoom"
          >
            <Maximize2 size={18} aria-hidden="true" />
          </button>
        )}
      </div>
      {product.image && (
        <dialog
          ref={dialogRef}
          aria-label={`${product.name} photo`}
          onClick={(event) => { if (event.target === event.currentTarget) event.currentTarget.close() }}
          className="m-auto w-[min(92vw,50rem)] max-h-[90dvh] overflow-auto rounded-2xl bg-[#f5f6f2] p-0 text-canvas backdrop:bg-black/80"
        >
          <div className="relative">
            <button
              type="button"
              aria-label="Close product photo"
              onClick={() => dialogRef.current.close()}
              className="absolute right-3 top-3 flex size-11 items-center justify-center rounded-full border border-black/10 bg-white"
            >
              <X size={20} aria-hidden="true" />
            </button>
            <CatalogImage src={product.image} alt={product.name} className="max-h-[85dvh] w-full object-contain" />
          </div>
        </dialog>
      )}
    </div>
  )
}
