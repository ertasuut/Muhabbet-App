'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { Check, Eye, EyeOff, Mic, MicOff, Monitor, Moon, Sun, Volume2 } from 'lucide-react'
import { cn } from '@/lib/utils'
import { AVATAR_COLORS, statusLabel, type Status } from '@/lib/types'
import { playCueSound, useUserSettings, type AppTheme, type FontSizeOption, type MessageDensity } from '@/lib/settings'
import {
  describeNotifyResult,
  readNotifyDebug,
  showDesktopNotification,
  type DesktopNotifyResult,
} from '@/lib/desktop-notify'
import { authErrorMessage, useAuth } from '@/components/auth/auth-provider'
import { useChat } from './store'
import { UserAvatar } from './user-avatar'
import { ImageUploadOverlay } from './image-upload-overlay'
import { HeadAdminBadge } from './head-admin-badge'
import { ColorSwatches, SectionTitle, SettingRow, SettingsCard, ToggleSwitch, UnsavedChangesBar } from './settings-controls'

const STATUS_OPTIONS: Status[] = ['online', 'idle', 'dnd', 'offline']
const STATUS_DOT: Record<Status, string> = {
  online: 'bg-online',
  idle: 'bg-idle',
  dnd: 'bg-dnd',
  offline: 'bg-offline',
}

function maskEmail(email: string) {
  const [local, domain] = email.split('@')
  if (!domain) return email
  const visible = local.slice(0, Math.min(2, local.length))
  return `${visible}${'*'.repeat(Math.max(3, local.length - visible.length))}@${domain}`
}

export function AccountTab() {
  const { me } = useChat()
  const { user, updateProfile, setStatus, setAvatarImage, setBannerImage } = useAuth()
  const [name, setName] = useState(me.name)
  const [handle, setHandle] = useState(me.handle)
  const [status, setDraftStatus] = useState<Status>(me.status)
  const [showEmail, setShowEmail] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [savedNotice, setSavedNotice] = useState(false)

  useEffect(() => {
    setName(me.name)
    setHandle(me.handle)
    setDraftStatus(me.status)
  }, [me.name, me.handle, me.status])

  const dirty = name.trim() !== me.name || handle.trim().toLowerCase() !== me.handle || status !== me.status

  const handleSave = async () => {
    setSaving(true)
    setError(null)
    setSavedNotice(false)
    try {
      const updates: { name?: string; handle?: string } = {}
      if (name.trim() !== me.name) updates.name = name
      if (handle.trim().toLowerCase() !== me.handle) updates.handle = handle
      if (Object.keys(updates).length > 0) await updateProfile(updates)
      if (status !== me.status) await setStatus(status)
      setSavedNotice(true)
      setTimeout(() => setSavedNotice(false), 2500)
    } catch (err) {
      setError(authErrorMessage(err))
    } finally {
      setSaving(false)
    }
  }

  const email = user?.email ?? '—'

  return (
    <div>
      <SectionTitle title="Hesabım" description="Hesap bilgilerini, kullanıcı adını ve çevrimiçi durumunu yönet." />

      <div className="overflow-hidden rounded-xl border border-border bg-card">
        <div className="relative h-24" style={!me.bannerUrl ? { backgroundColor: me.color } : undefined}>
          {me.bannerUrl && <img src={me.bannerUrl} alt="" className="absolute inset-0 size-full rounded-t-xl object-cover" />}
          <ImageUploadOverlay label="Profil banner görseli yükle" rounded="xl" onPick={setBannerImage} />
        </div>
        <div className="px-5 pb-5">
          <div className="-mt-10 mb-4 flex flex-wrap items-end justify-between gap-3">
            <div className="relative rounded-full bg-card p-1.5">
              <UserAvatar user={{ ...me, status }} size="xl" ringClass="ring-card" interactive={false} />
              <ImageUploadOverlay label="Profil fotoğrafı yükle" rounded="full" onPick={setAvatarImage} />
            </div>
            {savedNotice && (
              <span className="inline-flex items-center gap-1 rounded-full bg-online/15 px-3 py-1 text-xs font-semibold text-online">
                <Check className="size-3.5" aria-hidden="true" />
                Değişiklikler kaydedildi
              </span>
            )}
          </div>

          <div className="mb-5">
            <div className="flex flex-wrap items-center gap-2">
              <p className="text-lg font-bold">{name || me.name}</p>
              {me.isHeadAdmin && <HeadAdminBadge />}
            </div>
            <p className="text-sm text-muted-foreground">@{handle || me.handle}</p>
          </div>

          <div className="grid gap-4 rounded-xl bg-panel p-4">
            <div className="grid gap-1.5">
              <label htmlFor="acc-name" className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                Görünen Ad
              </label>
              <input
                id="acc-name"
                value={name}
                maxLength={32}
                onChange={(e) => setName(e.target.value)}
                className="rounded-lg border border-border bg-input px-3 py-2 text-sm outline-none focus:border-primary"
              />
            </div>

            <div className="grid gap-1.5">
              <label htmlFor="acc-handle" className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                Kullanıcı Adı
              </label>
              <div className="flex items-center rounded-lg border border-border bg-input px-3 focus-within:border-primary">
                <span className="text-sm text-muted-foreground">@</span>
                <input
                  id="acc-handle"
                  value={handle}
                  maxLength={20}
                  onChange={(e) => setHandle(e.target.value)}
                  className="w-full bg-transparent px-1 py-2 text-sm outline-none"
                />
              </div>
              <p className="text-xs text-muted-foreground">3-20 karakter; küçük harf, rakam, nokta ve alt çizgi.</p>
            </div>

            <div className="flex items-center justify-between gap-3 border-t border-border pt-3">
              <div className="min-w-0">
                <p className="text-xs font-bold uppercase tracking-wider text-muted-foreground">E-posta</p>
                <p className="mt-0.5 truncate text-sm font-medium">{showEmail ? email : maskEmail(email)}</p>
              </div>
              <button
                type="button"
                onClick={() => setShowEmail((s) => !s)}
                className="inline-flex items-center gap-1.5 rounded-md bg-secondary px-3 py-1.5 text-xs font-medium text-secondary-foreground hover:bg-accent"
              >
                {showEmail ? <EyeOff className="size-3.5" aria-hidden="true" /> : <Eye className="size-3.5" aria-hidden="true" />}
                {showEmail ? 'Gizle' : 'Göster'}
              </button>
            </div>
          </div>
        </div>
      </div>

      <SettingsCard className="mt-5">
        <p className="mb-3 text-xs font-bold uppercase tracking-wider text-muted-foreground">Çevrimiçi Durumu</p>
        <div className="grid gap-2 sm:grid-cols-2">
          {STATUS_OPTIONS.map((opt) => (
            <button
              key={opt}
              type="button"
              onClick={() => setDraftStatus(opt)}
              aria-pressed={status === opt}
              className={cn(
                'flex items-center gap-2.5 rounded-lg border px-3 py-2.5 text-left text-sm font-medium transition-colors',
                status === opt ? 'border-primary bg-primary/10 text-foreground' : 'border-border bg-panel hover:bg-accent/60',
              )}
            >
              <span className={cn('size-2.5 rounded-full', STATUS_DOT[opt])} aria-hidden="true" />
              <span>{statusLabel[opt]}</span>
              {status === opt && <Check className="ml-auto size-4 text-primary" aria-hidden="true" />}
            </button>
          ))}
        </div>
      </SettingsCard>

      <UnsavedChangesBar
        dirty={dirty}
        saving={saving}
        error={error}
        onReset={() => {
          setName(me.name)
          setHandle(me.handle)
          setDraftStatus(me.status)
          setError(null)
        }}
        onSave={handleSave}
      />
    </div>
  )
}

export function ProfileTab() {
  const { me } = useChat()
  const { updateProfile } = useAuth()
  const [color, setColor] = useState(me.color)
  const [activity, setActivity] = useState(me.activity ?? '')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [savedNotice, setSavedNotice] = useState(false)

  useEffect(() => {
    setColor(me.color)
    setActivity(me.activity ?? '')
  }, [me.color, me.activity])

  const dirty = color !== me.color || activity.trim() !== (me.activity ?? '')

  const handleSave = async () => {
    setSaving(true)
    setError(null)
    setSavedNotice(false)
    try {
      await updateProfile({ color, activity: activity.trim() })
      setSavedNotice(true)
      setTimeout(() => setSavedNotice(false), 2500)
    } catch (err) {
      setError(authErrorMessage(err))
    } finally {
      setSaving(false)
    }
  }

  return (
    <div>
      <SectionTitle title="Profiller" description="Diğer kullanıcıların gördüğü profil kartını ve özel durum mesajını özelleştir." />

      <div className="grid gap-6 lg:grid-cols-[1fr_280px]">
        <div className="flex flex-col gap-5">
          <SettingsCard>
            <p className="mb-3 text-xs font-bold uppercase tracking-wider text-muted-foreground">Avatar Rengi</p>
            <p className="mb-3 text-xs text-muted-foreground">
              Profil fotoğrafı ve banner yüklemediğinde baş harflerinin arka planı olarak kullanılır. Görsel yüklemek için
              Hesabım sekmesindeki profil fotoğrafının veya banner&apos;ın üzerine gel.
            </p>
            <ColorSwatches colors={AVATAR_COLORS} value={color} onChange={setColor} />
          </SettingsCard>

          <SettingsCard>
            <label htmlFor="profile-activity" className="block text-xs font-bold uppercase tracking-wider text-muted-foreground">
              Özel Durum / Aktivite
            </label>
            <p className="mt-1 text-xs text-muted-foreground">Üye listesinde ve özel mesajlarda adının altında görünür.</p>
            <input
              id="profile-activity"
              value={activity}
              maxLength={60}
              placeholder="ör. Kahve eşliğinde kod yazıyor"
              onChange={(e) => setActivity(e.target.value)}
              className="mt-3 w-full rounded-lg border border-border bg-input px-3 py-2 text-sm outline-none placeholder:text-muted-foreground focus:border-primary"
            />
          </SettingsCard>
        </div>

        <div>
          <p className="mb-2 text-xs font-bold uppercase tracking-wider text-muted-foreground">Canlı Önizleme</p>
          <div className="overflow-hidden rounded-xl border border-border bg-panel shadow-lg">
            <div className="relative h-16" style={!me.bannerUrl ? { backgroundColor: color } : undefined}>
              {me.bannerUrl && <img src={me.bannerUrl} alt="" className="absolute inset-0 size-full object-cover" />}
            </div>
            <div className="px-4 pb-4">
              <div className="-mt-8 mb-3 inline-block rounded-full bg-panel p-1">
                <UserAvatar user={{ ...me, color, activity: activity.trim() || undefined }} size="lg" ringClass="ring-panel" />
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <p className="truncate font-bold">{me.name}</p>
                {me.isHeadAdmin && <HeadAdminBadge />}
              </div>
              <p className="truncate text-xs text-muted-foreground">@{me.handle}</p>
              <div className="mt-3 rounded-lg border border-border bg-card px-3 py-2">
                <p className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Durum</p>
                <p className="mt-0.5 truncate text-sm">
                  {activity.trim() ? activity.trim() : statusLabel[me.status]}
                </p>
              </div>
              {savedNotice && <p className="mt-2 text-xs font-semibold text-online">Profil güncellendi!</p>}
            </div>
          </div>
        </div>
      </div>

      <UnsavedChangesBar
        dirty={dirty}
        saving={saving}
        error={error}
        onReset={() => {
          setColor(me.color)
          setActivity(me.activity ?? '')
          setError(null)
        }}
        onSave={handleSave}
      />
    </div>
  )
}

export function VoiceVideoTab() {
  const { prefs, updatePrefs } = useUserSettings()
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([])
  const [permError, setPermError] = useState<string | null>(null)
  const [testingMic, setTestingMic] = useState(false)
  const [micLevel, setMicLevel] = useState(0)
  const testCleanupRef = useRef<(() => void) | null>(null)

  const refreshDevices = useCallback(async () => {
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.enumerateDevices) return
    try {
      const list = await navigator.mediaDevices.enumerateDevices()
      setDevices(list)
    } catch {
      // Ignore enumerate failure
    }
  }, [])

  useEffect(() => {
    refreshDevices()
    const md = typeof navigator !== 'undefined' ? navigator.mediaDevices : undefined
    if (!md?.addEventListener) return
    md.addEventListener('devicechange', refreshDevices)
    return () => md.removeEventListener('devicechange', refreshDevices)
  }, [refreshDevices])

  const stopMicTest = useCallback(() => {
    testCleanupRef.current?.()
    testCleanupRef.current = null
    setTestingMic(false)
    setMicLevel(0)
  }, [])

  useEffect(() => stopMicTest, [stopMicTest])

  const startMicTest = async () => {
    if (testingMic) {
      stopMicTest()
      return
    }
    setPermError(null)
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: prefs.echoCancellation,
          noiseSuppression: prefs.noiseSuppression,
          autoGainControl: prefs.autoGainControl,
          ...(prefs.audioInputId !== 'default' ? { deviceId: { ideal: prefs.audioInputId } } : {}),
        },
        video: false,
      })
      refreshDevices()
      const ctx = new AudioContext()
      await ctx.resume().catch(() => {})
      const source = ctx.createMediaStreamSource(stream)
      const analyser = ctx.createAnalyser()
      analyser.fftSize = 512
      source.connect(analyser)
      const buffer = new Uint8Array(analyser.fftSize)
      const timer = setInterval(() => {
        analyser.getByteTimeDomainData(buffer)
        let sum = 0
        for (const v of buffer) {
          const x = (v - 128) / 128
          sum += x * x
        }
        const rms = Math.sqrt(sum / buffer.length)
        setMicLevel(Math.min(100, Math.round(rms * 280)))
      }, 60)

      testCleanupRef.current = () => {
        clearInterval(timer)
        stream.getTracks().forEach((t) => t.stop())
        ctx.close().catch(() => {})
      }
      setTestingMic(true)
    } catch {
      setPermError('Mikrofon testi için tarayıcıdan mikrofon izni vermen gerekiyor.')
    }
  }

  const audioInputs = devices.filter((d) => d.kind === 'audioinput')
  const audioOutputs = devices.filter((d) => d.kind === 'audiooutput')
  const videoInputs = devices.filter((d) => d.kind === 'videoinput')

  return (
    <div>
      <SectionTitle title="Ses ve Görüntü" description="Sesli odalarda kullanılacak mikrofon, hoparlör, kamera ve ses işleme ayarlarını seç." />

      <div className="flex flex-col gap-5">
        <SettingsCard>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="audio-in" className="block text-xs font-bold uppercase tracking-wider text-muted-foreground">
                Giriş Cihazı (Mikrofon)
              </label>
              <select
                id="audio-in"
                value={prefs.audioInputId}
                onChange={(e) => updatePrefs({ audioInputId: e.target.value })}
                className="mt-1.5 w-full rounded-lg border border-border bg-input px-3 py-2 text-sm outline-none focus:border-primary"
              >
                <option value="default">Varsayılan</option>
                {audioInputs.map((d, i) => (
                  <option key={d.deviceId || i} value={d.deviceId}>
                    {d.label || `Mikrofon ${i + 1}`}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="audio-out" className="block text-xs font-bold uppercase tracking-wider text-muted-foreground">
                Çıkış Cihazı (Hoparlör)
              </label>
              <select
                id="audio-out"
                value={prefs.audioOutputId}
                onChange={(e) => updatePrefs({ audioOutputId: e.target.value })}
                className="mt-1.5 w-full rounded-lg border border-border bg-input px-3 py-2 text-sm outline-none focus:border-primary"
              >
                <option value="default">Varsayılan</option>
                {audioOutputs.map((d, i) => (
                  <option key={d.deviceId || i} value={d.deviceId}>
                    {d.label || `Hoparlör ${i + 1}`}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="mt-5 border-t border-border pt-4">
            <div className="flex items-center justify-between text-xs font-bold uppercase tracking-wider text-muted-foreground">
              <label htmlFor="output-vol">Çıkış Ses Düzeyi</label>
              <span>%{prefs.outputVolume}</span>
            </div>
            <input
              id="output-vol"
              type="range"
              min={0}
              max={100}
              value={prefs.outputVolume}
              onChange={(e) => updatePrefs({ outputVolume: Number(e.target.value) })}
              className="mt-2 w-full accent-primary"
            />
          </div>

          <div className="mt-5 border-t border-border pt-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-sm font-semibold">Mikrofon Testi</p>
                <p className="text-xs text-muted-foreground">Sesli odaya girmeden giriş düzeyini canlı kontrol et.</p>
              </div>
              <button
                type="button"
                onClick={startMicTest}
                className={cn(
                  'inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold transition-colors',
                  testingMic ? 'bg-dnd text-white' : 'bg-primary text-primary-foreground',
                )}
              >
                {testingMic ? <MicOff className="size-4" aria-hidden="true" /> : <Mic className="size-4" aria-hidden="true" />}
                {testingMic ? 'Testi Durdur' : 'Kontrol Et'}
              </button>
            </div>
            <div className="mt-3 h-2.5 overflow-hidden rounded-full bg-panel" aria-label="Mikrofon seviyesi">
              <div
                className="h-full rounded-full bg-online transition-[width] duration-75"
                style={{ width: `${micLevel}%` }}
              />
            </div>
            {permError && (
              <p role="alert" className="mt-2 text-xs text-dnd">
                {permError}
              </p>
            )}
          </div>
        </SettingsCard>

        <SettingsCard>
          <label htmlFor="video-in" className="block text-xs font-bold uppercase tracking-wider text-muted-foreground">
            Kamera Cihazı
          </label>
          <select
            id="video-in"
            value={prefs.videoInputId}
            onChange={(e) => updatePrefs({ videoInputId: e.target.value })}
            className="mt-1.5 w-full rounded-lg border border-border bg-input px-3 py-2 text-sm outline-none focus:border-primary"
          >
            <option value="default">Varsayılan</option>
            {videoInputs.map((d, i) => (
              <option key={d.deviceId || i} value={d.deviceId}>
                {d.label || `Kamera ${i + 1}`}
              </option>
            ))}
          </select>
        </SettingsCard>

        <SettingsCard className="divide-y divide-border">
          <SettingRow label="Yankı Engelleme" description="Hoparlörden gelen sesin mikrofona geri dönmesini önler.">
            <ToggleSwitch
              label="Yankı Engelleme"
              checked={prefs.echoCancellation}
              onChange={(v) => updatePrefs({ echoCancellation: v })}
            />
          </SettingRow>
          <SettingRow label="Gürültü Bastırma" description="Klavye ve arka plan gürültüsünü azaltır.">
            <ToggleSwitch
              label="Gürültü Bastırma"
              checked={prefs.noiseSuppression}
              onChange={(v) => updatePrefs({ noiseSuppression: v })}
            />
          </SettingRow>
          <SettingRow label="Otomatik Kazanç Kontrolü" description="Konuşma ses düzeyini otomatik dengeler.">
            <ToggleSwitch
              label="Otomatik Kazanç Kontrolü"
              checked={prefs.autoGainControl}
              onChange={(v) => updatePrefs({ autoGainControl: v })}
            />
          </SettingRow>
        </SettingsCard>
      </div>
    </div>
  )
}

const THEMES: { id: AppTheme; label: string; desc: string; bg: string; panel: string; text: string; icon: typeof Moon }[] = [
  { id: 'dark', label: 'Koyu', desc: 'Varsayılan Muhabbet koyu teması', bg: '#111722', panel: '#0d121b', text: '#eef1f6', icon: Moon },
  { id: 'midnight', label: 'Gece Yarısı', desc: 'OLED dostu ultra koyu tonlar', bg: '#05070b', panel: '#000000', text: '#f1f5f9', icon: Monitor },
  { id: 'light', label: 'Açık', desc: 'Gündüz kullanımı için aydınlık görünüm', bg: '#f8fafc', panel: '#e2e8f0', text: '#0f172a', icon: Sun },
]

export function AppearanceTab() {
  const { prefs, updatePrefs } = useUserSettings()
  const fontSizes: FontSizeOption[] = [14, 15, 16, 18]

  return (
    <div>
      <SectionTitle title="Görünüm" description="Tema, mesaj yoğunluğu ve sohbet yazı boyutunu kişisel tercihine göre ayarla." />

      <div className="flex flex-col gap-5">
        <SettingsCard>
          <p className="mb-3 text-xs font-bold uppercase tracking-wider text-muted-foreground">Tema</p>
          <div className="grid gap-3 sm:grid-cols-3">
            {THEMES.map((t) => {
              const Icon = t.icon
              const active = prefs.theme === t.id
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => updatePrefs({ theme: t.id })}
                  aria-pressed={active}
                  className={cn(
                    'flex flex-col rounded-xl border p-3 text-left transition-all',
                    active ? 'border-primary ring-2 ring-primary/30' : 'border-border hover:border-muted-foreground/40',
                  )}
                >
                  <div className="mb-3 flex h-14 items-center gap-2 rounded-lg border border-black/10 p-2" style={{ backgroundColor: t.bg }}>
                    <div className="h-full w-6 rounded" style={{ backgroundColor: t.panel }} />
                    <div className="flex-1 space-y-1.5">
                      <div className="h-2 w-3/4 rounded-full opacity-80" style={{ backgroundColor: t.text }} />
                      <div className="h-2 w-1/2 rounded-full opacity-40" style={{ backgroundColor: t.text }} />
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 font-semibold">
                    <Icon className="size-4 text-primary" aria-hidden="true" />
                    <span className="text-sm">{t.label}</span>
                  </div>
                  <p className="mt-0.5 text-xs text-muted-foreground">{t.desc}</p>
                </button>
              )
            })}
          </div>
        </SettingsCard>

        <SettingsCard>
          <p className="mb-3 text-xs font-bold uppercase tracking-wider text-muted-foreground">Mesaj Görünümü</p>
          <div className="grid gap-3 sm:grid-cols-2">
            {(
              [
                { id: 'cozy', label: 'Rahat', desc: 'Avatarlı, ferah sohbet görünümü' },
                { id: 'compact', label: 'Kompakt', desc: 'Daha fazla mesajı tek ekrana sığdır' },
              ] as { id: MessageDensity; label: string; desc: string }[]
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => updatePrefs({ messageDensity: opt.id })}
                aria-pressed={prefs.messageDensity === opt.id}
                className={cn(
                  'rounded-xl border p-3.5 text-left transition-colors',
                  prefs.messageDensity === opt.id ? 'border-primary bg-primary/10' : 'border-border bg-panel hover:bg-accent/50',
                )}
              >
                <p className="text-sm font-semibold">{opt.label}</p>
                <p className="mt-0.5 text-xs text-muted-foreground">{opt.desc}</p>
              </button>
            ))}
          </div>

          <div className="mt-4 rounded-lg border border-border bg-background p-3">
            {prefs.messageDensity === 'cozy' ? (
              <div className="flex gap-3">
                <div className="flex size-9 shrink-0 items-center justify-center rounded-full bg-primary text-xs font-bold text-white">M</div>
                <div>
                  <p className="text-sm font-semibold">
                    Muhabbet <span className="ml-1 text-xs font-normal text-muted-foreground">14:08</span>
                  </p>
                  <p className="text-sm text-foreground/90">Bu akşam sesli odada buluşuyoruz!</p>
                </div>
              </div>
            ) : (
              <p className="text-sm">
                <span className="mr-2 text-xs text-muted-foreground">14:08</span>
                <span className="mr-1.5 font-semibold text-primary">Muhabbet:</span>
                <span className="text-foreground/90">Bu akşam sesli odada buluşuyoruz!</span>
              </p>
            )}
          </div>
        </SettingsCard>

        <SettingsCard>
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm font-semibold">Yazı Tipi Ölçeği</p>
              <p className="text-xs text-muted-foreground">Tüm uygulamadaki metin boyutunu ölçekler.</p>
            </div>
            <div className="flex gap-1.5">
              {fontSizes.map((sz) => (
                <button
                  key={sz}
                  type="button"
                  onClick={() => updatePrefs({ fontSize: sz })}
                  aria-pressed={prefs.fontSize === sz}
                  className={cn(
                    'rounded-md px-2.5 py-1 text-xs font-semibold transition-colors',
                    prefs.fontSize === sz ? 'bg-primary text-primary-foreground' : 'bg-panel text-muted-foreground hover:text-foreground',
                  )}
                >
                  {sz}px
                </button>
              ))}
            </div>
          </div>
        </SettingsCard>
      </div>
    </div>
  )
}

export function NotificationsTab() {
  const { prefs, updatePrefs } = useUserSettings()
  const [permState, setPermState] = useState<string>(() =>
    typeof Notification !== 'undefined' ? Notification.permission : 'unsupported',
  )

  const toggleDesktop = async (next: boolean) => {
    if (!next) {
      updatePrefs({ desktopNotifications: false })
      return
    }
    if (typeof Notification === 'undefined') return
    if (Notification.permission === 'granted') {
      updatePrefs({ desktopNotifications: true })
      return
    }
    const result = await Notification.requestPermission()
    setPermState(result)
    if (result === 'granted') updatePrefs({ desktopNotifications: true })
  }

  // Tanılama: tarayıcı/izin/ayar zincirinin neresinde takıldığını görmek için anında bildirim gönderir.
  const [testResult, setTestResult] = useState<DesktopNotifyResult | null>(null)

  useEffect(() => {
    setTestResult(readNotifyDebug())
  }, [])

  const sendTestNotification = async () => {
    if (typeof Notification === 'undefined') {
      setTestResult({ ts: Date.now(), channel: 'unsupported', detail: 'Bu tarayıcıda Notification API yok.' })
      return
    }
    let permission = Notification.permission
    if (permission !== 'granted') permission = await Notification.requestPermission()
    setPermState(permission)
    if (permission !== 'granted') {
      setTestResult({ ts: Date.now(), channel: 'permission', detail: `Bildirim izni: ${permission}` })
      return
    }
    updatePrefs({ desktopNotifications: true })
    const result = await showDesktopNotification('Muhabbet', {
      body: 'Masaüstü bildirimleri çalışıyor. Bu bildirimi görüyorsan tarayıcı izni tamam.',
      tag: 'muhabbet-test',
      data: { action: 'test' },
    })
    setTestResult(result)
  }

  return (
    <div>
      <SectionTitle title="Bildirimler" description="Sesli oda uyarı seslerini ve masaüstü bildirim tercihlerini yönet." />

      <SettingsCard className="divide-y divide-border">
        <SettingRow
          label="Sesli Oda Uyarı Sesleri"
          description="Sese katıldığında, ayrıldığında veya mikrofonu kapattığında kısa uyarı sesi çalar."
        >
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => playCueSound('join')}
              className="inline-flex items-center gap-1 rounded-md bg-secondary px-2.5 py-1 text-xs font-medium text-secondary-foreground hover:bg-accent"
            >
              <Volume2 className="size-3.5" aria-hidden="true" />
              Test Et
            </button>
            <ToggleSwitch label="Sesli Oda Uyarı Sesleri" checked={prefs.voiceSounds} onChange={(v) => updatePrefs({ voiceSounds: v })} />
          </div>
        </SettingRow>

        <SettingRow label="Mesaj Sesleri" description="Yeni mesajlar geldiğinde hafif bildirim sesi çalar.">
          <ToggleSwitch label="Mesaj Sesleri" checked={prefs.messageSounds} onChange={(v) => updatePrefs({ messageSounds: v })} />
        </SettingRow>

        <SettingRow
          label="Masaüstü Bildirimleri"
          description={
            permState === 'denied'
              ? 'Tarayıcı bildirim izni engellenmiş. Tarayıcı site ayarlarından izin verebilirsin.'
              : permState !== 'granted'
                ? 'Bildirim izni henüz verilmemiş. Ayarı aç ya da "Test Et" ile izin iste.'
                : 'Sekme arka planda ya da pencere odakta değilken özel mesajlar ve mesajlarına gelen yanıtlar için bildirim al. Site kapalıyken çalışmaz.'
          }
        >
          <div className="flex flex-col items-end gap-1">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={sendTestNotification}
                className="inline-flex items-center gap-1 rounded-md bg-secondary px-2.5 py-1 text-xs font-medium text-secondary-foreground hover:bg-accent"
              >
                Test Et
              </button>
              <ToggleSwitch
                label="Masaüstü Bildirimleri"
                checked={prefs.desktopNotifications && permState === 'granted'}
                onChange={toggleDesktop}
              />
            </div>
            {testResult && (
              <p className="max-w-[22rem] text-right text-[11px] leading-tight text-muted-foreground">
                {describeNotifyResult(testResult)}
              </p>
            )}
          </div>
        </SettingRow>
      </SettingsCard>
    </div>
  )
}

const SHORTCUTS = [
  { keys: ['Ctrl', ','], desc: 'Kullanıcı ayarlarını aç' },
  { keys: ['Esc'], desc: 'Açık ayarlar ekranını kapat' },
  { keys: ['Enter'], desc: 'Mesajı gönder (tercihe bağlı)' },
  { keys: ['Shift', 'Enter'], desc: 'Mesajda alt satıra geç' },
]

export function KeybindsTab() {
  const { prefs, updatePrefs, resetPrefs } = useUserSettings()

  return (
    <div>
      <SectionTitle title="Erişilebilirlik ve Kısayollar" description="Klavye davranışı, animasyon tercihleri ve kısayol listesi." />

      <div className="flex flex-col gap-5">
        <SettingsCard className="divide-y divide-border">
          <SettingRow label="Azaltılmış Hareket" description="Arayüz geçiş animasyonlarını en aza indirir.">
            <ToggleSwitch label="Azaltılmış Hareket" checked={prefs.reducedMotion} onChange={(v) => updatePrefs({ reducedMotion: v })} />
          </SettingRow>
          <SettingRow label="Enter ile Mesaj Gönder" description="Kapalıyken alt satıra geçer; göndermek için Gönder düğmesini kullanırsın.">
            <ToggleSwitch label="Enter ile Mesaj Gönder" checked={prefs.enterToSend} onChange={(v) => updatePrefs({ enterToSend: v })} />
          </SettingRow>
        </SettingsCard>

        <SettingsCard>
          <p className="mb-3 text-xs font-bold uppercase tracking-wider text-muted-foreground">Klavye Kısayolları</p>
          <ul className="divide-y divide-border">
            {SHORTCUTS.map((s) => (
              <li key={s.desc} className="flex items-center justify-between gap-4 py-2.5 first:pt-0 last:pb-0">
                <span className="text-sm text-foreground">{s.desc}</span>
                <span className="flex items-center gap-1">
                  {s.keys.map((k) => (
                    <kbd
                      key={k}
                      className="rounded border border-border bg-panel px-2 py-0.5 font-mono text-xs font-semibold text-foreground"
                    >
                      {k}
                    </kbd>
                  ))}
                </span>
              </li>
            ))}
          </ul>
        </SettingsCard>

        <SettingsCard className="flex items-center justify-between gap-4">
          <div>
            <p className="text-sm font-semibold">Uygulama Tercihlerini Sıfırla</p>
            <p className="text-xs text-muted-foreground">Tema, ses ve bildirim tercihlerini varsayılan değerlere döndürür.</p>
          </div>
          <button
            type="button"
            onClick={resetPrefs}
            className="rounded-lg border border-dnd/40 px-3 py-1.5 text-xs font-semibold text-dnd hover:bg-dnd hover:text-white"
          >
            Varsayılana Dön
          </button>
        </SettingsCard>
      </div>
    </div>
  )
}