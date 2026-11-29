'use client'

import { ChevronRight, MapPin } from 'lucide-react'
import { useAddress } from '../context/AddressContext'

export default function ProductDelivery() {
  const { selectedAddress, openPicker } = useAddress()
  const pincode = selectedAddress?.pincode

  return (
    <button
      type="button"
      onClick={openPicker}
      className="product-delivery"
    >
      <MapPin size={19} className="product-delivery-icon" aria-hidden="true" />
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-bold">{pincode ? `Deliver to ${pincode}` : 'Check delivery to your address'}</span>
        <span className="product-secondary-text block text-xs">See available slots and fees at checkout.</span>
      </span>
      <ChevronRight size={18} className="product-delivery-icon" aria-hidden="true" />
    </button>
  )
}
