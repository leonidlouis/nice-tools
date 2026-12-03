'use client'

import { usePathname } from 'next/navigation'
import { useEffect } from 'react'
import { initializeAnalytics, sendEvent } from '@/lib/analytics'

export default function PostHogPageView() {
  const pathname = usePathname()

  useEffect(() => {
    if (pathname) {
      initializeAnalytics()
      sendEvent('$pageview')
    }
  }, [pathname])

  return null
}
