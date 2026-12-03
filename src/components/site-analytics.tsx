'use client'

import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { usePathname } from 'next/navigation'
import { enableAnalytics, sendEvent } from '@/lib/analytics'

const SiteVitals = lazy(() => import('./site-vitals'))

export default function SiteAnalytics() {
  const pathname = usePathname()
  const previous = useRef<string | null>(null)
  const [entry, setEntry] = useState<string | null>(null)

  useEffect(() => {
    if (pathname && pathname !== previous.current) {
      previous.current = pathname
      enableAnalytics()
      sendEvent('$pageview', pathname)
    }
  }, [pathname])

  useEffect(() => {
    const path = window.location.pathname
    const timeout = window.setTimeout(() => setEntry(path), 1000)
    return () => window.clearTimeout(timeout)
  }, [])

  return entry ? <Suspense fallback={null}><SiteVitals path={entry} /></Suspense> : null
}
