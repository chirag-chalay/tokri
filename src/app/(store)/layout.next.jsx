import NextShell from '../_components/NextShell'
import { publicGet } from '../../lib/server/public-api'

export default async function StoreLayout({ children }) {
  const settings = await publicGet('/settings/public', { timeoutMs: 2000 }).catch(() => null)
  return <NextShell earlyDelivery={settings?.store?.earlyDelivery}>{children}</NextShell>
}
