const vars = [
  'NEXT_PUBLIC_FIREBASE_API_KEY',
  'NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN',
  'NEXT_PUBLIC_FIREBASE_PROJECT_ID',
  'NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET',
  'NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID',
  'NEXT_PUBLIC_FIREBASE_APP_ID',
]

export function SetupNotice() {
  return (
    <div className="flex min-h-dvh items-center justify-center bg-background p-6 text-foreground">
      <div className="w-full max-w-lg rounded-2xl border border-border bg-sidebar p-8">
        <h1 className="text-2xl font-bold">Firebase bağlantısı gerekli</h1>
        <p className="mt-2 leading-relaxed text-muted-foreground">
          Muhabbet, hesaplar için Firebase Authentication ve veriler için Firestore kullanır. Firebase konsolundaki web
          uygulaması yapılandırmanı aşağıdaki ortam değişkenlerine ekle (Ayarlar → Vars).
        </p>
        <ul className="mt-5 flex flex-col gap-1.5 font-mono text-sm">
          {vars.map((v) => (
            <li key={v} className="rounded-md bg-rail px-3 py-2">
              {v}
            </li>
          ))}
        </ul>
      </div>
    </div>
  )
}
