'use client'

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import {
  createUserWithEmailAndPassword,
  deleteUser,
  onAuthStateChanged,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signOut as fbSignOut,
  updateProfile as fbUpdateProfile,
  type User,
} from 'firebase/auth'
import { doc, getDoc, onSnapshot, serverTimestamp, updateDoc, writeBatch } from 'firebase/firestore'
import { firebaseConfigured, getDb, getFirebaseAuth } from '@/lib/firebase'
import { prepareImageDataUrl } from '@/lib/image-data'
import { HANDLE_PATTERN, randomColor, toProfile, type Status, type UserProfile } from '@/lib/types'

type SignUpInput = { email: string; password: string; name: string; handle: string }

type AuthContextValue = {
  user: User | null
  profile: UserProfile | null
  loading: boolean
  signIn: (email: string, password: string) => Promise<void>
  signUp: (input: SignUpInput) => Promise<void>
  signOut: () => Promise<void>
  resetPassword: (email: string) => Promise<void>
  setStatus: (status: Status) => Promise<void>
  updateProfile: (updates: { name?: string; handle?: string; color?: string; activity?: string }) => Promise<void>
  setAvatarImage: (file: File) => Promise<void>
  setBannerImage: (file: File) => Promise<void>
}

const AuthContext = createContext<AuthContextValue | null>(null)

const errorMessages: Record<string, string> = {
  'auth/invalid-credential': 'E-posta ya da şifre hatalı.',
  'auth/invalid-email': 'Geçerli bir e-posta adresi gir.',
  'auth/user-not-found': 'Bu e-posta ile kayıtlı hesap yok.',
  'auth/wrong-password': 'E-posta ya da şifre hatalı.',
  'auth/email-already-in-use': 'Bu e-posta zaten kullanılıyor.',
  'auth/weak-password': 'Şifre en az 6 karakter olmalı.',
  'auth/too-many-requests': 'Çok fazla deneme yapıldı. Biraz sonra tekrar dene.',
  'auth/operation-not-allowed': 'E-posta/şifre girişi Firebase konsolunda etkin değil.',
  'auth/network-request-failed': 'Bağlantı hatası. İnternetini kontrol et.',
  'permission-denied': 'Bu işlem için yetkin yok. Firestore kurallarını kontrol et.',
}

export function authErrorMessage(err: unknown): string {
  const code = (err as { code?: string })?.code
  if (code && errorMessages[code]) return errorMessages[code]
  if (err instanceof Error && !code) return err.message
  return 'Bir şeyler ters gitti. Tekrar dene.'
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null)
  const [rawProfile, setProfile] = useState<UserProfile | null>(null)
  const [profileLoaded, setProfileLoaded] = useState(false)
  const [isHead, setIsHead] = useState(false)
  const [authReady, setAuthReady] = useState(!firebaseConfigured)
  const presenceSet = useRef(false)

  // Headmin bilgisi yalnızca admins/{uid} belgesinden gelir. Bu belge Firebase konsolundan elle eklenir,
  // kullanıcılar kendi belgelerine yazdıkları bir alanla headmin olamaz.
  const profile = useMemo(() => (rawProfile ? { ...rawProfile, isHeadAdmin: isHead } : null), [rawProfile, isHead])
  const loading = firebaseConfigured ? (!authReady || (!!user && !profileLoaded && !rawProfile)) : false

  useEffect(() => {
    if (!firebaseConfigured) return
    return onAuthStateChanged(getFirebaseAuth(), (u) => {
      setUser(u)
      presenceSet.current = false
      if (!u) {
        setProfile(null)
        setProfileLoaded(false)
        setIsHead(false)
      } else {
        setProfileLoaded(false)
      }
      setAuthReady(true)
    })
  }, [])

  useEffect(() => {
    if (!user) return
    let alive = true
    getDoc(doc(getDb(), 'admins', user.uid))
      .then((snap) => {
        if (alive) setIsHead(snap.exists())
      })
      .catch(() => {
        if (alive) setIsHead(false)
      })
    return () => {
      alive = false
    }
  }, [user])

  useEffect(() => {
    if (!user) return
    const ref = doc(getDb(), 'users', user.uid)
    const unsub = onSnapshot(
      ref,
      (snap) => {
        if (!snap.exists()) {
          setProfile(null)
          setProfileLoaded(true)
          return
        }
        const p = toProfile(snap.id, snap.data())
        setProfile(p)
        setProfileLoaded(true)
        if (!presenceSet.current) {
          presenceSet.current = true
          if (p.status === 'offline') {
            updateDoc(ref, { status: 'online', lastSeen: Date.now() }).catch(() => {})
          } else {
            updateDoc(ref, { lastSeen: Date.now() }).catch(() => {})
          }
        }
      },
      () => {
        setProfileLoaded(true)
      },
    )

    // Heartbeat: sayfa açık kaldığı sürece lastSeen tazelenir. Sekme arka plana
    // geçse bile tarayıcı zamanlayıcıyı kısarak çalıştırır; bayatlayan kullanıcı
    // arayüzde çevrimdışı görünür.
    const touch = () => {
      updateDoc(ref, { lastSeen: Date.now() }).catch(() => {})
    }
    const heartbeat = window.setInterval(touch, 30_000)
    const onVisible = () => {
      if (document.visibilityState === 'visible') touch()
    }
    const markOffline = () => {
      updateDoc(ref, { status: 'offline', lastSeen: Date.now() }).catch(() => {})
    }

    document.addEventListener('visibilitychange', onVisible)
    window.addEventListener('pagehide', markOffline)
    window.addEventListener('beforeunload', markOffline)
    return () => {
      unsub()
      window.clearInterval(heartbeat)
      document.removeEventListener('visibilitychange', onVisible)
      window.removeEventListener('pagehide', markOffline)
      window.removeEventListener('beforeunload', markOffline)
    }
  }, [user])

  const signIn = useCallback(async (email: string, password: string) => {
    await signInWithEmailAndPassword(getFirebaseAuth(), email.trim(), password)
  }, [])

  const signUp = useCallback(async ({ email, password, name, handle }: SignUpInput) => {
    const cleanHandle = handle.trim().toLowerCase()
    const cleanName = name.trim()
    if (!cleanName || cleanName.length > 32) throw new Error('Görünen ad 1-32 karakter olmalı.')
    if (!HANDLE_PATTERN.test(cleanHandle))
      throw new Error('Kullanıcı adı 3-20 karakter olmalı; yalnızca küçük harf, rakam, nokta ve alt çizgi.')

    const db = getDb()
    const handleRef = doc(db, 'handles', cleanHandle)
    if ((await getDoc(handleRef)).exists()) throw new Error('Bu kullanıcı adı alınmış.')

    const cred = await createUserWithEmailAndPassword(getFirebaseAuth(), email.trim(), password)
    try {
      await fbUpdateProfile(cred.user, { displayName: cleanName })
      const batch = writeBatch(db)
      batch.set(handleRef, { uid: cred.user.uid })
      batch.set(doc(db, 'users', cred.user.uid), {
        name: cleanName,
        handle: cleanHandle,
        color: randomColor(),
        status: 'online',
        activity: '',
        createdAt: serverTimestamp(),
      })
      await batch.commit()
    } catch (err) {
      await deleteUser(cred.user).catch(() => {})
      throw err
    }
  }, [])

  const signOut = useCallback(async () => {
    const auth = getFirebaseAuth()
    const uid = auth.currentUser?.uid
    if (uid) await updateDoc(doc(getDb(), 'users', uid), { status: 'offline' }).catch(() => {})
    await fbSignOut(auth)
  }, [])

  // Kayıtlı e-posta adresine Firebase'in kendi sıfırlama bağlantısını gönderir; hesap olup olmadığını
  // sızdırmamak ve hesap keşfini zorlaştırmak için kullanıcı-olmayan e-postada da Firebase sessizce başarı döner.
  const resetPassword = useCallback(async (email: string) => {
    const clean = email.trim()
    if (!clean) throw new Error('Önce e-posta adresini yaz.')
    await sendPasswordResetEmail(getFirebaseAuth(), clean)
  }, [])

  const setStatus = useCallback(
    async (status: Status) => {
      if (!user) return
      await updateDoc(doc(getDb(), 'users', user.uid), { status })
    },
    [user],
  )

  const updateProfile = useCallback(
    async (updates: { name?: string; handle?: string; color?: string; activity?: string }) => {
      if (!user || !profile) return
      const db = getDb()
      const data: Record<string, any> = {}
      if (updates.name !== undefined) {
        const cleanName = updates.name.trim()
        if (!cleanName || cleanName.length > 32) throw new Error('Görünen ad 1-32 karakter olmalı.')
        data.name = cleanName
        await fbUpdateProfile(user, { displayName: cleanName }).catch(() => {})
      }
      if (updates.color !== undefined) data.color = updates.color
      if (updates.activity !== undefined) data.activity = updates.activity.trim()

      if (updates.handle !== undefined) {
        const cleanHandle = updates.handle.trim().toLowerCase()
        if (!HANDLE_PATTERN.test(cleanHandle))
          throw new Error('Kullanıcı adı 3-20 karakter olmalı; yalnızca küçük harf, rakam, nokta ve alt çizgi.')
        if (cleanHandle !== profile.handle) {
          const handleRef = doc(db, 'handles', cleanHandle)
          if ((await getDoc(handleRef)).exists()) throw new Error('Bu kullanıcı adı alınmış.')
          const batch = writeBatch(db)
          if (profile.handle) {
            batch.delete(doc(db, 'handles', profile.handle))
          }
          batch.set(handleRef, { uid: user.uid })
          batch.update(doc(db, 'users', user.uid), { ...data, handle: cleanHandle })
          await batch.commit()
          return
        }
      }

      if (Object.keys(data).length > 0) {
        await updateDoc(doc(db, 'users', user.uid), data)
      }
    },
    [user, profile],
  )

  // Görsel, Cloud Storage'a değil küçültülmüş bir data URL olarak doğrudan kullanıcı belgesine yazılır
  // (bkz. lib/image-data.ts). Böylece proje ücretsiz Spark planında kalabilir.
  const setAvatarImage = useCallback(
    async (file: File) => {
      if (!user) return
      const url = await prepareImageDataUrl(file, 'avatar')
      await updateDoc(doc(getDb(), 'users', user.uid), { avatarUrl: url }).catch((err) => {
        throw new Error(authErrorMessage(err))
      })
    },
    [user],
  )

  const setBannerImage = useCallback(
    async (file: File) => {
      if (!user) return
      const url = await prepareImageDataUrl(file, 'userBanner')
      await updateDoc(doc(getDb(), 'users', user.uid), { bannerUrl: url }).catch((err) => {
        throw new Error(authErrorMessage(err))
      })
    },
    [user],
  )

  const value = useMemo(
    () => ({
      user,
      profile,
      loading,
      signIn,
      signUp,
      signOut,
      resetPassword,
      setStatus,
      updateProfile,
      setAvatarImage,
      setBannerImage,
    }),
    [user, profile, loading, signIn, signUp, signOut, resetPassword, setStatus, updateProfile, setAvatarImage, setBannerImage],
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth() {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used within AuthProvider')
  return ctx
}