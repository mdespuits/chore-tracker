import { useState } from 'react'
import { UserPlus } from 'lucide-react'
import * as m from './model'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'

type Update = (fn: (s: m.State) => m.State) => void

/** Stays ready after each add, so several people can be added in a row. */
export function AddPersonForm({ state, update, autoFocus }: { state: m.State; update: Update; autoFocus?: boolean }) {
  const [name, setName] = useState('')
  const dup = m.livePeople(state).some((p) => p.name.toLocaleLowerCase() === name.trim().toLocaleLowerCase())
  return (
    <form onSubmit={(e) => { e.preventDefault(); if (!dup) { update((s) => m.addPerson(s, name)); setName('') } }}>
      <div className="flex gap-2">
        <Input
          autoFocus={autoFocus} value={name} maxLength={80} placeholder="Name" aria-label="New person’s name"
          className="h-9" onChange={(e) => setName(e.target.value)}
        />
        <Button size="lg" disabled={!name.trim() || dup}>Add</Button>
      </div>
      {dup && <p role="status" className="mt-2 text-sm text-muted-foreground">{name.trim()} is already on the board.</p>}
    </form>
  )
}

export function AddPerson({ state, update, open, setOpen }: {
  state: m.State; update: Update; open: boolean; setOpen: (open: boolean) => void
}) {
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button variant="outline" size="lg"><UserPlus />Add person</Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-72">
        <p className="mb-2 text-sm font-medium">Add someone to the family</p>
        <AddPersonForm state={state} update={update} autoFocus />
      </PopoverContent>
    </Popover>
  )
}
