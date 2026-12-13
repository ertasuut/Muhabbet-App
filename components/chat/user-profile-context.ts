'use client'

import { createContext, useContext } from 'react'
import type { UserProfile } from '@/lib/types'

export type UserProfileCardContextValue = {
  openProfile: (user: UserProfile) => void
}

export const UserProfileCardContext = createContext<UserProfileCardContextValue | null>(null)

export function useUserProfileCard() {
  return useContext(UserProfileCardContext)
}
