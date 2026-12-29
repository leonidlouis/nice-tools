import { currentPath, publicHrefs } from './catalog'

const analyticsPaths = new Set(['/', '/settings', ...publicHrefs()])

export function analyticsPath(path: string) {
  const current = currentPath(path)
  return analyticsPaths.has(current) ? current : '/404'
}

export const analyticsEvents = [
  '$pageview',
  'web_vital',
  'tool_run',
  'tool_export',
  'compression_started',
  'compression_completed',
  'compression_failed',
  'batch_completed',
  'files_added',
  'download_clicked',
  'support_clicked',
  'error_occurred',
  'settings_changed',
  'help_clicked',
  'clear_all_clicked',
  'download_all_clicked',
  'support_menu_opened',
  'preview_opened',
  'preview_toggle_clicked',
  'video_files_added',
  'video_conversion_started',
  'video_batch_completed',
  'video_error_occurred',
  'video_preview_opened',
  'video_download_all',
  'video_settings_changed',
  'video_error_report_clicked',
  'exif_stripping_started',
  'exif_batch_completed',
  'exif_error_occurred',
  'svg_file_added',
  'svg_optimization_started',
  'svg_optimization_completed',
  'svg_optimization_failed',
  'jwt_decoded',
  'cron_expression_parsed',
  'color_palette_generated',
  'unit_converted',
] as const

export type AnalyticsEventName = (typeof analyticsEvents)[number]

export const vitalNames = ['CLS', 'FCP', 'INP', 'LCP', 'TTFB'] as const
