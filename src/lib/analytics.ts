import posthog, { type CaptureResult } from 'posthog-js'
import { publicHrefs } from './catalog'

const events = [
  '$pageview',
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

type EventName = (typeof events)[number]

const eventNames: ReadonlySet<string> = new Set(events)
const paths: ReadonlySet<string> = new Set(['/', ...publicHrefs()])
let ready = false

function cleanEvent(capture: CaptureResult | null, token: string): CaptureResult | null {
  if (!capture || !eventNames.has(capture.event)) return null

  const path = capture.properties.$pathname
  if (typeof path !== 'string' || !paths.has(path)) return null

  return {
    event: capture.event,
    uuid: capture.uuid,
    timestamp: capture.timestamp,
    properties: {
      token,
      distinct_id: capture.properties.distinct_id,
      $pathname: path,
      $current_url: window.location.origin + path,
    },
  }
}

export function initializeAnalytics() {
  const key = process.env.NEXT_PUBLIC_POSTHOG_KEY
  if (ready || !key) return

  posthog.init(key, {
    api_host: '/ingest',
    ui_host: 'https://us.posthog.com',
    person_profiles: 'never',
    capture_pageview: false,
    capture_pageleave: false,
    autocapture: false,
    capture_dead_clicks: false,
    disable_persistence: true,
    disable_session_recording: true,
    disable_surveys: true,
    disable_external_dependency_loading: true,
    advanced_disable_flags: true,
    save_referrer: false,
    save_campaign_params: false,
    before_send: (capture) => cleanEvent(capture, key),
  })
  ready = true
}

export function sendEvent(name: EventName) {
  if (!ready) return
  const path = window.location.pathname
  if (paths.has(path)) posthog.capture(name, { $pathname: path })
}
