import type { Metadata } from 'next'
import { AppShell } from '@/components/chat/app-shell'

export const metadata: Metadata = {
  title: 'Muhabbet — Sohbet',
}

export default function ChannelsPage() {
  return <AppShell />
}
