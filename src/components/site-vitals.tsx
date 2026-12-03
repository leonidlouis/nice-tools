'use client'

import { useCallback } from 'react'
import { useReportWebVitals } from 'next/web-vitals'
import { sendVital } from '@/lib/analytics'

export default function SiteVitals({ path }: { path: string }) {
  const report: Parameters<typeof useReportWebVitals>[0] = useCallback(metric => {
    if (['CLS', 'FCP', 'INP', 'LCP', 'TTFB'].includes(metric.name)) sendVital(path, metric.name, metric.value)
  }, [path])
  useReportWebVitals(report)
  return null
}
