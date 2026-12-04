import type { Metadata, Viewport } from 'next'
import { Plus_Jakarta_Sans } from 'next/font/google'
import { AuthProvider } from '@/components/auth/auth-provider'
import { SettingsProvider } from '@/lib/settings'
import './globals.css'

const jakarta = Plus_Jakarta_Sans({ subsets: ['latin', 'latin-ext'], variable: '--font-jakarta' })

export const metadata: Metadata = {
  title: 'Muhabbet — Dostlarınla sohbetin yeni adresi',
  description:
    'Muhabbet — sunucular, kanallar, özel mesajlar ve sesli/görüntülü odalarla dostlarınla gerçek zamanlı sohbet et.',
  generator: 'v0.app',
}

export const viewport: Viewport = {
  colorScheme: 'dark',
  themeColor: '#0b0f17',
}

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode
}>) {
  return (
    <html lang="tr" className={`dark ${jakarta.variable}`}>
      <body className="font-sans antialiased">
        <SettingsProvider>
          <AuthProvider>{children}</AuthProvider>
        </SettingsProvider>
      </body>
    </html>
  )
}
