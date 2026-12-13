'use client'

/**
 * Masaüstü bildirimleri için tek giriş noktası.
 *
 * Opera/Chromium tarafında sayfadan `new Notification()` çağrısı bazen
 * sessizce yutuluyor (nesne oluşuyor ama Windows'a toast düşmüyor). Bu yüzden
 * önce service worker üzerinden `showNotification()` denenir; olmazsa sayfa
 * içi `new Notification()` yoluna düşülür. Her deneme `localStorage`'a
 * yazılır ki sorun tarayıcı tarafında mı yoksa işletim sisteminde mi
 * olduğunu görebilelim.
 */

export type NotifyAction =
  | { action: 'test' }
  | { action: 'dm'; dmId: string }
  | { action: 'channel'; serverId: string; channelId: string; replyId?: string }

export type DesktopNotifyResult = {
  ts: number
  /** 'service-worker' | 'page' | 'unsupported' | 'permission' | 'error' */
  channel: 'service-worker' | 'page' | 'unsupported' | 'permission' | 'error'
  detail: string
}

type ShowOptions = {
  body?: string
  tag?: string
  icon?: string
  data?: NotifyAction & Record<string, unknown>
  /** Service worker yolu kullanılamazsa sayfa içi bildirime bağlanacak tıklama. */
  onClick?: () => void
}

const DEBUG_KEY = 'muhabbet:notif-debug'
const SW_PATH = '/sw.js'

let registrationPromise: Promise<ServiceWorkerRegistration | null> | null = null

/** Sayfa içi (fallback) bildirimler; aynı etiketle kapatabilmek için tutulur. */
const pageNotifications = new Map<string, Set<Notification>>()

function record(result: DesktopNotifyResult) {
  try {
    window.localStorage.setItem(DEBUG_KEY, JSON.stringify(result))
  } catch {
    // Depolama kapalıysa sessizce geç.
  }
}

export function readNotifyDebug(): DesktopNotifyResult | null {
  if (typeof window === 'undefined') return null
  try {
    const raw = window.localStorage.getItem(DEBUG_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as DesktopNotifyResult
    if (!parsed || typeof parsed.channel !== 'string') return null
    return parsed
  } catch {
    return null
  }
}

export function notificationsSupported(): boolean {
  return typeof window !== 'undefined' && typeof Notification !== 'undefined'
}

export function notificationPermission(): string {
  if (!notificationsSupported()) return 'unsupported'
  return Notification.permission
}

function normalizeBody(body: string | undefined): string {
  return (body ?? '').replace(/\s+/g, ' ').trim().slice(0, 180)
}

async function getRegistration(): Promise<ServiceWorkerRegistration | null> {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return null
  if (!registrationPromise) {
    registrationPromise = navigator.serviceWorker
      .register(SW_PATH)
      .then(() => navigator.serviceWorker.ready)
      .catch(() => null)
  }
  return registrationPromise
}

/** Service worker'ı önceden hazırla; hata olursa sessizce yok say. */
export function warmUpNotificationWorker(): void {
  void getRegistration()
}

/**
 * Aynı etiketle gösterilmiş masaüstü bildirimlerini kapatır.
 * Örn. bir mesaj "herkes için silindiğinde" bildirim merkezinde kalmasın.
 */
export async function closeDesktopNotifications(tag: string): Promise<void> {
  if (!tag) return

  const pageSet = pageNotifications.get(tag)
  if (pageSet) {
    for (const notification of pageSet) {
      try {
        notification.close()
      } catch {
        // Kapanmıyorsa yok say.
      }
    }
    pageNotifications.delete(tag)
  }

  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return
  try {
    const registration = await navigator.serviceWorker.getRegistration()
    if (!registration) return
    const shown = await registration.getNotifications({ tag })
    for (const notification of shown) notification.close()
  } catch {
    // Bildirimler zaten kapanmışsa yok say.
  }
}

export async function showDesktopNotification(
  title: string,
  options: ShowOptions = {},
): Promise<DesktopNotifyResult> {
  if (!notificationsSupported()) {
    const result: DesktopNotifyResult = {
      ts: Date.now(),
      channel: 'unsupported',
      detail: 'Bu tarayıcıda Notification API yok (mobil tarayıcılar genelde desteklemez).',
    }
    record(result)
    return result
  }

  if (Notification.permission !== 'granted') {
    const result: DesktopNotifyResult = {
      ts: Date.now(),
      channel: 'permission',
      detail: `Bildirim izni verilmemiş (${Notification.permission}).`,
    }
    record(result)
    return result
  }

  const body = normalizeBody(options.body)
  const icon = options.icon ?? '/apple-icon.png'
  const data = options.data ?? { action: 'test' as const }
  let swError = ''

  const registration = await getRegistration()
  if (registration) {
    try {
      await registration.showNotification(title, {
        body,
        tag: options.tag,
        icon,
        badge: '/icon-dark-32x32.png',
        data,
      } as NotificationOptions)
      const result: DesktopNotifyResult = {
        ts: Date.now(),
        channel: 'service-worker',
        detail: 'Service worker üzerinden gösterildi.',
      }
      record(result)
      return result
    } catch (error) {
      swError = error instanceof Error ? error.message : String(error)
    }
  } else {
    swError = 'service worker kaydı yapılamadı'
  }

  try {
    const notification = new Notification(title, {
      body,
      tag: options.tag,
      icon,
      data,
    } as NotificationOptions)
    notification.onerror = () => {
      record({
        ts: Date.now(),
        channel: 'error',
        detail: 'Sayfa bildirimi oluştu ama tarayıcı "error" olayı gönderdi.',
      })
    }
    if (options.onClick) {
      notification.onclick = () => {
        try {
          window.focus()
        } catch {
          // odaklanma engelliyse yok say
        }
        options.onClick?.()
        notification.close()
      }
    }
    const result: DesktopNotifyResult = {
      ts: Date.now(),
      channel: 'page',
      detail: swError ? `Sayfa bildirimi kullanıldı (service worker: ${swError}).` : 'Sayfa bildirimi kullanıldı.',
    }
    if (options.tag) {
      const set = pageNotifications.get(options.tag) ?? new Set<Notification>()
      set.add(notification)
      pageNotifications.set(options.tag, set)
    }
    record(result)
    return result
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    const result: DesktopNotifyResult = {
      ts: Date.now(),
      channel: 'error',
      detail: swError ? `${message} | service worker: ${swError}` : message,
    }
    record(result)
    return result
  }
}

export function describeNotifyResult(result: DesktopNotifyResult): string {
  switch (result.channel) {
    case 'service-worker':
      return 'Bildirim gönderildi (service worker). Görünmediyse Windows tarafında Opera GX bildirimleri kapalı olabilir.'
    case 'page':
      return `Bildirim gönderildi (sayfa). ${result.detail}`
    case 'permission':
      return 'Tarayıcı bildirim izni yok. Adres çubuğundaki kilit simgesinden izin ver.'
    case 'unsupported':
      return 'Bu tarayıcı doğrudan masaüstü bildirimi desteklemiyor.'
    default:
      return `Bildirim gönderilemedi: ${result.detail}`
  }
}
