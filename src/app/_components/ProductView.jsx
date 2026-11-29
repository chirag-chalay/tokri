import Link from 'next/link'
import ProductPageContent from '../../components/ProductPageContent'

function ProductLink({ to, ...props }) {
  return <Link href={to} {...props} />
}

export default function ProductView(props) {
  return <ProductPageContent {...props} linkComponent={ProductLink} />
}
