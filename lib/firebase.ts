import { getApps, initializeApp } from 'firebase/app'
import { getAuth, type Auth } from 'firebase/auth'
import { getFirestore, type Firestore } from 'firebase/firestore'

const config = {
  apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY,
  authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN,
  projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
  storageBucket: process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID,
  appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID,
}

export const firebaseConfigured = Boolean(config.apiKey && config.authDomain && config.projectId && config.appId)

const app = firebaseConfigured ? (getApps()[0] ?? initializeApp(config)) : null

let authInstance: Auth | null = null
let dbInstance: Firestore | null = null

export function getFirebaseAuth(): Auth {
  if (!app) throw new Error('Firebase yapılandırılmamış')
  authInstance ??= getAuth(app)
  return authInstance
}

export function getDb(): Firestore {
  if (!app) throw new Error('Firebase yapılandırılmamış')
  dbInstance ??= getFirestore(app)
  return dbInstance
}
