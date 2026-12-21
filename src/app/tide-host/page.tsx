import { notFound } from 'next/navigation'
import { TideHostClient } from './TideHostClient'

export const dynamic = 'force-dynamic'

export default function TideHostPage() {
  if (process.env.NODE_ENV === 'production' && process.env.NEXT_PUBLIC_TIDE_HOST !== '1') {
    notFound()
  }
  return <TideHostClient />
}
