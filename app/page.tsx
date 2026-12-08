'use client'

import { useEffect } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { ArrowRight, Hash, MessageCircle, Video } from 'lucide-react'
import { firebaseConfigured } from '@/lib/firebase'
import { useAuth } from '@/components/auth/auth-provider'

const features = [
  { icon: Hash, title: 'Sunucular ve kanallar', text: 'Arkadaş grubun, kulübün ya da ekibin için kendi köşeni kur.' },
  { icon: MessageCircle, title: 'Özel mesajlar', text: 'Birebir sohbetlerle muhabbeti hiç kesme.' },
  { icon: Video, title: 'Sesli ve görüntülü odalar', text: 'Tek tıkla odaya gir, kamerayı aç, sohbete dal.' },
]

export default function HomePage() {
  const { user, loading } = useAuth()
  const router = useRouter()

  useEffect(() => {
    if (firebaseConfigured && !loading && user) {
      router.replace('/channels')
    }
  }, [loading, user, router])

  return (
    <div className="relative flex min-h-dvh flex-col justify-between overflow-x-hidden bg-background text-foreground">
      <div
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_top_left,rgba(249,115,22,0.22),transparent_55%)]"
        aria-hidden="true"
      />
      <header className="relative flex items-center justify-between px-6 py-4 md:px-12">
        <span className="text-2xl font-extrabold tracking-tight">
          Muhabbet<span className="text-primary">.</span>
        </span>
      </header>

      <main className="relative flex flex-1 flex-col justify-center gap-6 px-6 py-4 md:flex-row md:items-center md:justify-between md:px-12">
        <section className="max-w-xl">
          <h1 className="text-balance text-3xl font-extrabold leading-tight tracking-tight md:text-5xl">
            Çay demlendi.
            <br />
            Dostların seni bekliyor.
          </h1>
          <p className="mt-3 max-w-md text-pretty text-base leading-relaxed text-muted-foreground md:text-lg">
            Sunucular, sesli odalar ve özel mesajlarla gerçek zamanlı muhabbet.
          </p>
          <Link
            href="/channels"
            className="mt-5 inline-flex items-center gap-2 rounded-full bg-primary px-6 py-2.5 font-semibold text-primary-foreground transition-transform hover:scale-[1.02]"
          >
            Muhabbete katıl
            <ArrowRight className="size-5" aria-hidden="true" />
          </Link>
        </section>

        <ul className="flex w-full max-w-sm flex-col gap-2.5">
          {features.map(({ icon: Icon, title, text }) => (
            <li key={title} className="flex gap-3.5 rounded-2xl border border-border bg-sidebar/80 p-3.5 backdrop-blur">
              <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary/15 text-primary">
                <Icon className="size-5" aria-hidden="true" />
              </span>
              <span>
                <span className="block text-sm font-semibold">{title}</span>
                <span className="mt-0.5 block text-xs leading-relaxed text-muted-foreground">{text}</span>
              </span>
            </li>
          ))}
        </ul>
      </main>

      <footer className="relative px-6 py-3 text-xs text-muted-foreground md:px-12">
        {'© 2026 Muhabbet'}
      </footer>
    </div>
  )
}