'use client'

import { useRef, useState } from 'react'
import { Camera, Loader2 } from 'lucide-react'
import { cn } from '@/lib/utils'

/**
 * Üzerine gelindiğinde kamera simgesi gösteren, tıklandığında dosya seçiciyi açan görünmez katman.
 * Ebeveyn öğe `position: relative` olmalı; bu bileşen `absolute inset-0` ile onu kaplar.
 */
export function ImageUploadOverlay({
  label,
  rounded = 'full',
  onPick,
}: {
  label: string
  rounded?: 'full' | 'xl'
  onPick: (file: File) => Promise<void>
}) {
  const inputRef = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const onChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    setBusy(true)
    setError(null)
    try {
      await onPick(file)
    } catch (err) {
      setError((err as Error).message || 'Görsel yüklenemedi.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <button
        type="button"
        onClick={() => !busy && inputRef.current?.click()}
        disabled={busy}
        aria-label={label}
        title={label}
        className={cn(
          'absolute inset-0 z-10 flex items-center justify-center bg-black/0 text-transparent transition-colors hover:bg-black/55 hover:text-white focus-visible:bg-black/55 focus-visible:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-wait',
          rounded === 'full' ? 'rounded-full' : 'rounded-xl',
        )}
      >
        {busy ? <Loader2 className="size-5 animate-spin" aria-hidden="true" /> : <Camera className="size-5" aria-hidden="true" />}
      </button>
      <input ref={inputRef} type="file" accept="image/*" onChange={onChange} className="sr-only" tabIndex={-1} aria-hidden="true" />
      {error && (
        <p
          role="alert"
          className="absolute left-1/2 top-full z-20 mt-1.5 w-56 -translate-x-1/2 rounded-md bg-dnd px-2.5 py-1.5 text-xs text-white shadow-lg"
        >
          {error}
        </p>
      )}
    </>
  )
}
