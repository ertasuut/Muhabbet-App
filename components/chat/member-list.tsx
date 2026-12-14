'use client'

import { Shield } from 'lucide-react'
import { effectiveStatus, type Server, type UserProfile } from '@/lib/types'
import { getTopRole, sortRoles } from '@/lib/permissions'
import { useUsers } from './store'
import { UserAvatar } from './user-avatar'
import { usePresenceNow } from './presence'
import { HeadAdminBadge } from './head-admin-badge'
import { OWNER_BADGE_HEX, OwnerBadge, useOwnerBadgeConfig } from './owner-badge'

function Group({ title, members, server }: { title: string; members: UserProfile[]; server: Server }) {
  const ownerBadgeConfig = useOwnerBadgeConfig(server.id)
  const now = usePresenceNow()
  if (members.length === 0) return null

  return (
    <section className="mb-5" aria-label={title}>
      <h3 className="mb-1 px-2 text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
        {title} — {members.length}
      </h3>
      <ul className="flex flex-col gap-0.5">
        {members.map((u) => {
          const isOwner = u.id === server.ownerId
          const topRole = getTopRole(server, u.id)
          const status = effectiveStatus(u, now)
          const isDuplicateOwnerRole =
            isOwner &&
            topRole &&
            ['kurucu', 'owner'].includes(topRole.name.trim().toLocaleLowerCase('tr'))

          const nameColor =
            status === 'offline'
              ? undefined
              : topRole?.color ?? (isOwner ? OWNER_BADGE_HEX[ownerBadgeConfig.color] : u.color)

          return (
            <li
              key={u.id}
              className={`flex items-center gap-3 rounded-md px-2 py-1.5 hover:bg-accent/60 ${status === 'offline' ? 'opacity-50' : ''}`}
            >
              <UserAvatar user={u} size="sm" />
              <span className="min-w-0 flex-1">
                <span className="flex flex-wrap items-center gap-1.5">
                  <span className="truncate text-sm font-medium" style={{ color: nameColor }}>
                    {u.name}
                  </span>
                  {u.isHeadAdmin && <HeadAdminBadge compact />}
                  {isOwner && <OwnerBadge serverId={server.id} compact />}
                  {topRole && !isDuplicateOwnerRole && (
                    <span
                      className="inline-flex shrink-0 items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-semibold leading-none"
                      style={{
                        backgroundColor: `${topRole.color}22`,
                        color: topRole.color,
                      }}
                    >
                      {topRole.iconUrl ? (
                        <img src={topRole.iconUrl} alt="" className="size-3 rounded-sm object-cover" />
                      ) : (
                        <Shield className="size-3 fill-none" aria-hidden="true" />
                      )}
                      {topRole.name}
                    </span>
                  )}
                </span>
                {u.activity && <span className="block truncate text-xs text-muted-foreground">{u.activity}</span>}
              </span>
            </li>
          )
        })}
      </ul>
    </section>
  )
}

export function MemberList({ server }: { server: Server }) {
  const users = useUsers(server.members)
  const now = usePresenceNow()
  const members = server.members.map((id) => users[id]).filter(Boolean)
  const onlineMembers = members.filter((m) => effectiveStatus(m, now) !== 'offline')
  const offline = members.filter((m) => effectiveStatus(m, now) === 'offline')

  const assignedIds = new Set<string>()

  // 1. Önce Kurucu'yu ayır ve assignedIds setine ekle
  const owner = onlineMembers.filter((m) => m.id === server.ownerId)
  owner.forEach((m) => assignedIds.add(m.id))

  // 2. Ardından diğer yükseltilmiş (hoist) rolleri sırayla grupla
  const hoistedRoles = sortRoles(server.roles ?? []).filter((r) => r.hoist)
  const roleGroups: { title: string; members: UserProfile[] }[] = []

  for (const role of hoistedRoles) {
    const groupMembers = onlineMembers.filter((m) => {
      if (assignedIds.has(m.id)) return false
      const hasRole = (server.memberRoles?.[m.id] ?? []).includes(role.id)
      if (hasRole) assignedIds.add(m.id)
      return hasRole
    })
    if (groupMembers.length > 0) {
      roleGroups.push({ title: role.name, members: groupMembers })
    }
  }

  // 3. Kalan çevrimiçi üyeler
  const remainingOnline = onlineMembers.filter((m) => !assignedIds.has(m.id))

  return (
    <aside className="hidden w-60 shrink-0 overflow-y-auto bg-sidebar px-2 py-5 lg:block" aria-label="Üyeler">
      <Group title="Kurucu" members={owner} server={server} />
      {roleGroups.map((g) => (
        <Group key={g.title} title={g.title} members={g.members} server={server} />
      ))}
      <Group title="Çevrimiçi" members={remainingOnline} server={server} />
      <Group title="Çevrimdışı" members={offline} server={server} />
    </aside>
  )
}