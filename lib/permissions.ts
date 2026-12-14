import type { Permission, Role, Server, UserProfile } from './types'

// Headmin yetkisi Firestore'daki admins/{uid} belgesinden gelir (bkz. components/auth/auth-provider.tsx).
// Kodda e-posta tutulmaz. Eski içe aktarmaları bozmamak için boş sabit ve işlev bırakıldı.
export const HEAD_ADMIN_EMAIL = ''

export function isHeadAdminEmail(_email?: string | null): boolean {
  return false
}

export function isHeadAdminUser(user?: Pick<UserProfile, 'isHeadAdmin'> | null): boolean {
  return !!user?.isHeadAdmin
}

export const PERMISSION_LIST: { id: Permission; label: string; description: string; dangerous?: boolean }[] = [
  {
    id: 'administrator',
    label: 'Yönetici',
    description: 'Tüm yetkilere sahip olur ve kanal/sunucu kısıtlamalarını aşar. Yalnızca güvendiğin kişilere ver.',
    dangerous: true,
  },
  {
    id: 'manage_server',
    label: 'Sunucuyu Yönet',
    description: 'Sunucu adını ve simge rengini değiştirebilir.',
  },
  {
    id: 'manage_channels',
    label: 'Kanalları Yönet',
    description: 'Metin ve sesli kanallar oluşturabilir veya silebilir.',
  },
  {
    id: 'manage_roles',
    label: 'Rolleri Yönet',
    description: 'Yeni roller oluşturabilir, izinleri düzenleyebilir ve üyelere rol atayabilir.',
  },
  {
    id: 'manage_messages',
    label: 'Mesajları Yönet',
    description: 'Diğer üyelerin kanallardaki mesajlarını silebilir.',
  },
  {
    id: 'pin_messages',
    label: 'Mesajları Sabitle',
    description: 'Kanallardaki mesajları sabitleyebilir ve sabitlemeyi kaldırabilir.',
  },
  {
    id: 'moderate_members',
    label: 'Üyeleri Sustur',
    description: 'Üyelere geçici mesaj gönderme kısıtlaması (zaman aşımı) uygulayabilir veya kaldırabilir.',
  },
  {
    id: 'kick_members',
    label: 'Üyeleri At',
    description: 'Üyeleri sunucudan çıkarabilir.',
  },
  {
    id: 'ban_members',
    label: 'Üyeleri Yasakla',
    description: 'Üyeleri sunucudan yasaklayabilir, yasaklananlar listesini görebilir ve yasağı kaldırabilir.',
    dangerous: true,
  },
]

export const ROLE_PRESETS: {
  label: string
  name: string
  color: string
  hoist: boolean
  position: number
  permissions: Permission[]
}[] = [
  {
    label: 'Yönetici',
    name: 'Yönetici',
    color: '#ef4444',
    hoist: true,
    position: 1,
    permissions: ['administrator'],
  },
  {
    label: 'Moderatör',
    name: 'Moderatör',
    color: '#22c55e',
    hoist: true,
    position: 2,
    permissions: ['manage_messages', 'moderate_members', 'kick_members', 'ban_members', 'manage_channels'],
  },
  {
    label: 'VIP',
    name: 'VIP',
    color: '#eab308',
    hoist: false,
    position: 3,
    permissions: [],
  },
]

export function sortRoles(roles: Role[] = []): Role[] {
  return [...roles].sort((a, b) => (a.position ?? 999) - (b.position ?? 999))
}

export function getMemberRoles(server: Server | undefined, uid: string): Role[] {
  if (!server) return []
  const ids = new Set(server.memberRoles?.[uid] ?? [])
  if (ids.size === 0) return []
  return sortRoles((server.roles ?? []).filter((r) => ids.has(r.id)))
}

export function getTopRole(server: Server | undefined, uid: string): Role | undefined {
  return getMemberRoles(server, uid)[0]
}

export function isServerAdmin(
  server: Server | undefined,
  uid: string,
  isHeadAdmin = false,
): boolean {
  if (isHeadAdmin) return true
  if (!server) return false
  if (server.ownerId === uid) return true
  return getMemberRoles(server, uid).some((r) => (r.permissions ?? []).includes('administrator'))
}

export function hasPermission(
  server: Server | undefined,
  uid: string,
  perm: Permission,
  isHeadAdmin = false,
): boolean {
  if (isHeadAdmin) return true
  if (!server) return false
  if (server.ownerId === uid) return true
  const assigned = getMemberRoles(server, uid)
  return assigned.some((r) => {
    const perms = r.permissions ?? []
    return perms.includes('administrator') || perms.includes(perm)
  })
}

export type ServerSettingsTabId = 'overview' | 'roles' | 'emojis' | 'channels' | 'members' | 'bans'

export function getAccessibleServerTabs(
  server: Server | undefined,
  uid: string,
  isHeadAdmin = false,
): ServerSettingsTabId[] {
  if (!server) return []
  const tabs: ServerSettingsTabId[] = []

  if (hasPermission(server, uid, 'manage_server', isHeadAdmin)) {
    tabs.push('overview')
  }
  if (hasPermission(server, uid, 'manage_roles', isHeadAdmin)) {
    tabs.push('roles')
  }
  if (isServerAdmin(server, uid, isHeadAdmin)) {
    tabs.push('emojis')
  }
  if (hasPermission(server, uid, 'manage_channels', isHeadAdmin)) {
    tabs.push('channels')
  }
  if (
    hasPermission(server, uid, 'manage_roles', isHeadAdmin) ||
    hasPermission(server, uid, 'moderate_members', isHeadAdmin) ||
    hasPermission(server, uid, 'kick_members', isHeadAdmin) ||
    hasPermission(server, uid, 'ban_members', isHeadAdmin)
  ) {
    tabs.push('members')
  }
  if (hasPermission(server, uid, 'ban_members', isHeadAdmin)) {
    tabs.push('bans')
  }

  return tabs
}

export function canAccessServerSettings(
  server: Server | undefined,
  uid: string,
  isHeadAdmin = false,
): boolean {
  return getAccessibleServerTabs(server, uid, isHeadAdmin).length > 0
}

export function computeMemberPerms(
  members: string[],
  roles: Role[],
  memberRoles: Record<string, string[]>,
): Record<string, Permission[]> {
  const roleMap = new Map(roles.map((r) => [r.id, r]))
  const out: Record<string, Permission[]> = {}
  for (const uid of members) {
    const ids = memberRoles[uid] ?? []
    const perms = new Set<Permission>()
    for (const rid of ids) {
      const role = roleMap.get(rid)
      if (role) (role.permissions ?? []).forEach((p) => perms.add(p))
    }
    if (perms.size > 0) out[uid] = [...perms]
  }
  return out
}