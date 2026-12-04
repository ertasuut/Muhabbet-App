'use client'

import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { X } from 'lucide-react'
import { authErrorMessage } from '@/components/auth/auth-provider'

type Field = {
  name: string
  label: string
  placeholder?: string
  defaultValue?: string
  options?: { value: string; label: string }[]
}

export function FormDialog({
  open,
  onClose,
  title,
  description,
  fields,
  submitLabel,
  onSubmit,
  children,
}: {
  open: boolean
  onClose: () => void
  title: string
  description?: string
  fields: Field[]
  submitLabel: string
  onSubmit: (values: Record<string, string>) => Promise<void>
  children?: ReactNode
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const id = useId()
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    const d = ref.current
    if (!d) return
    if (open && !d.open) {
      setError(null)
      d.showModal()
    }
    if (!open && d.open) d.close()
  }, [open])

  return (
    <dialog
      ref={ref}
      onClose={onClose}
      onClick={(e) => e.target === e.currentTarget && onClose()}
      aria-labelledby={`${id}-title`}
      className="m-auto w-[min(92vw,440px)] rounded-2xl border border-border bg-sidebar p-0 text-foreground backdrop:bg-black/70"
    >
      <form
        className="flex flex-col gap-4 p-6"
        onSubmit={async (e) => {
          e.preventDefault()
          const data = new FormData(e.currentTarget)
          const values = Object.fromEntries(fields.map((f) => [f.name, String(data.get(f.name) ?? '')]))
          setPending(true)
          setError(null)
          try {
            await onSubmit(values)
            e.currentTarget?.reset()
            onClose()
          } catch (err) {
            setError(authErrorMessage(err))
          } finally {
            setPending(false)
          }
        }}
      >
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 id={`${id}-title`} className="text-xl font-bold">
              {title}
            </h2>
            {description && <p className="mt-1 text-sm leading-relaxed text-muted-foreground">{description}</p>}
          </div>
          <button type="button" onClick={onClose} aria-label="Kapat" className="rounded-md p-1 text-muted-foreground hover:text-foreground">
            <X className="size-5" aria-hidden="true" />
          </button>
        </div>
        {children}
        {fields.map((f) => (
          <div key={f.name} className="flex flex-col gap-1.5">
            <label htmlFor={`${id}-${f.name}`} className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
              {f.label}
            </label>
            {f.options ? (
              <select
                id={`${id}-${f.name}`}
                name={f.name}
                defaultValue={f.defaultValue}
                className="rounded-lg border border-border bg-input px-3 py-2.5 outline-none focus:border-primary"
              >
                {f.options.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
            ) : (
              <input
                id={`${id}-${f.name}`}
                name={f.name}
                required
                defaultValue={f.defaultValue}
                placeholder={f.placeholder}
                autoComplete="off"
                className="rounded-lg border border-border bg-input px-3 py-2.5 outline-none placeholder:text-muted-foreground focus:border-primary"
              />
            )}
          </div>
        ))}
        {error && (
          <p role="alert" className="text-sm text-dnd">
            {error}
          </p>
        )}
        <button
          type="submit"
          disabled={pending}
          className="rounded-lg bg-primary px-4 py-2.5 font-semibold text-primary-foreground transition-opacity disabled:opacity-60"
        >
          {pending ? 'Bekle...' : submitLabel}
        </button>
      </form>
    </dialog>
  )
}
