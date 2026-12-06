'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { ArrowRight, Check } from 'lucide-react'
import { cn } from '@/lib/utils'
import { firebaseConfigured } from '@/lib/firebase'
import { authErrorMessage, useAuth } from './auth-provider'
import { SetupNotice } from './setup-notice'

function Field({
  id,
  label,
  hint,
  ...props
}: { id: string; label: string; hint?: string } & React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-sm font-medium">
        {label}
      </label>
      <input
        id={id}
        name={id}
        required
        className="rounded-lg border border-border bg-input px-3 py-2.5 outline-none placeholder:text-muted-foreground focus:border-primary"
        {...props}
      />
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  )
}

export function LoginForm() {
  const { user, profile, signIn, signUp, resetPassword } = useAuth()
  const router = useRouter()
  const [mode, setMode] = useState<'signin' | 'signup'>('signin')
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [resetState, setResetState] = useState<'idle' | 'sending' | 'sent'>('idle')
  const [resetError, setResetError] = useState<string | null>(null)

  useEffect(() => {
    if (user && profile) router.replace('/channels')
  }, [user, profile, router])

  useEffect(() => {
    setResetState('idle')
    setResetError(null)
  }, [mode])

  if (!firebaseConfigured) return <SetupNotice />

  const handleReset = async () => {
    // Form kontrolsüz (uncontrolled) olduğu için e-posta değerini doğrudan alandan okuyoruz.
    const email = (document.getElementById('email') as HTMLInputElement | null)?.value.trim() ?? ''
    if (!email) {
      setResetError('Önce yukarıya e-posta adresini yaz.')
      return
    }
    setResetState('sending')
    setResetError(null)
    try {
      await resetPassword(email)
      setResetState('sent')
    } catch (err) {
      setResetError(authErrorMessage(err))
      setResetState('idle')
    }
  }

  return (
    <div className="relative flex min-h-dvh flex-col overflow-hidden bg-background text-foreground lg:flex-row">
      <div
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_top_left,rgba(249,115,22,0.22),transparent_55%)]"
        aria-hidden="true"
      />
      <section className="relative flex flex-col justify-between gap-10 px-6 py-8 md:px-12 lg:w-1/2 lg:py-12">
        <span className="text-2xl font-extrabold tracking-tight">
          Muhabbet<span className="text-primary">.</span>
        </span>
        <div>
          <h1 className="text-balance text-4xl font-extrabold leading-tight tracking-tight md:text-5xl">
            Çay demlendi.
            <br />
            Dostların seni bekliyor.
          </h1>
          <p className="mt-4 max-w-md text-pretty text-lg leading-relaxed text-muted-foreground">
            Sunucular, sesli odalar ve özel mesajlarla gerçek zamanlı muhabbet.
          </p>
        </div>
        <span className="hidden lg:block" />
      </section>

      <main className="relative flex flex-1 items-center justify-center px-6 pb-12 lg:py-12">
        <div className="w-full max-w-sm rounded-2xl border border-border bg-sidebar p-7 shadow-2xl">
          <h2 className="text-center text-xl font-bold">{mode === 'signin' ? 'Tekrar hoş geldin' : 'Hesap oluştur'}</h2>
          <div className="mt-5 grid grid-cols-2 gap-1 rounded-lg bg-rail p-1" role="tablist" aria-label="Giriş türü">
            {(['signin', 'signup'] as const).map((m) => (
              <button
                key={m}
                type="button"
                role="tab"
                aria-selected={mode === m}
                onClick={() => {
                  setMode(m)
                  setError(null)
                }}
                className={cn(
                  'rounded-md py-1.5 text-sm font-medium transition-colors',
                  mode === m ? 'bg-accent text-foreground' : 'text-muted-foreground hover:text-foreground',
                )}
              >
                {m === 'signin' ? 'Giriş yap' : 'Kayıt ol'}
              </button>
            ))}
          </div>

          <form
            className="mt-5 flex flex-col gap-4"
            onSubmit={async (e) => {
              e.preventDefault()
              const data = new FormData(e.currentTarget)
              const email = String(data.get('email') ?? '')
              const password = String(data.get('password') ?? '')
              setPending(true)
              setError(null)
              try {
                if (mode === 'signin') await signIn(email, password)
                else
                  await signUp({
                    email,
                    password,
                    name: String(data.get('name') ?? ''),
                    handle: String(data.get('handle') ?? ''),
                  })
              } catch (err) {
                setError(authErrorMessage(err))
              } finally {
                setPending(false)
              }
            }}
          >
            {mode === 'signup' && (
              <>
                <Field id="name" label="Görünen ad" placeholder="Deniz" maxLength={32} autoComplete="nickname" />
                <Field
                  id="handle"
                  label="Kullanıcı adı"
                  placeholder="deniz"
                  maxLength={20}
                  autoComplete="username"
                  hint="Küçük harf, rakam, nokta ve alt çizgi. Arkadaşların seni bununla bulur."
                />
              </>
            )}
            <Field id="email" label="E-posta adresi" type="email" placeholder="ornek@eposta.com" autoComplete="email" />
            <Field
              id="password"
              label="Şifre"
              type="password"
              minLength={6}
              placeholder="En az 6 karakter"
              autoComplete={mode === 'signin' ? 'current-password' : 'new-password'}
            />

            {mode === 'signin' && (
              <div className="-mt-1 flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                <button
                  type="button"
                  onClick={handleReset}
                  disabled={resetState === 'sending'}
                  className="text-xs font-semibold text-primary hover:underline disabled:opacity-60"
                >
                  {resetState === 'sending' ? 'Gönderiliyor...' : 'Şifremi unuttum'}
                </button>
                {resetState === 'sent' && (
                  <span className="inline-flex items-center gap-1 text-xs font-medium text-online">
                    <Check className="size-3.5" aria-hidden="true" />
                    Sıfırlama bağlantısı e-postana gönderildi
                  </span>
                )}
              </div>
            )}
            {resetError && (
              <p role="alert" className="-mt-2 text-xs text-dnd">
                {resetError}
              </p>
            )}

            {error && (
              <p role="alert" className="text-sm text-dnd">
                {error}
              </p>
            )}
            <button
              type="submit"
              disabled={pending}
              className="mt-1 inline-flex items-center justify-center gap-2 rounded-lg bg-primary px-4 py-2.5 font-semibold text-primary-foreground transition-opacity disabled:opacity-60"
            >
              {pending ? 'Bekle...' : mode === 'signin' ? 'Giriş yap' : 'Hesabı oluştur'}
              {!pending && <ArrowRight className="size-4" aria-hidden="true" />}
            </button>
          </form>
        </div>
      </main>
    </div>
  )
}
