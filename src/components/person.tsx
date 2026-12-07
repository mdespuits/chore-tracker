import type { CSSProperties } from 'react'
import type * as m from '@/model'
import { cn } from '@/lib/utils'

/** Sets --tint to this person's colour for everything inside. */
export const tint = (color: number) => ({ '--tint': `var(--p${color})` }) as CSSProperties

export function PersonAvatar({ person, className }: { person: m.Person; className?: string }) {
  return (
    <span
      aria-hidden="true" style={tint(person.color)}
      className={cn(
        'grid size-9 shrink-0 place-items-center rounded-full bg-tint/15 text-sm font-bold text-tint ring-2 ring-tint/40',
        className,
      )}
    >
      {[...person.name][0]?.toLocaleUpperCase()}
    </span>
  )
}

export function tally(entries: m.Entry[]) {
  const done = entries.filter((e) => e.done).length
  return { done, total: entries.length, pct: entries.length ? Math.round((done / entries.length) * 100) : 0 }
}
