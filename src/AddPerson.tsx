import { useEffect, useRef, useState } from 'react'
import * as m from './model'

/** Nav button that opens a small form; stays open so several people can be added in a row. */
export function AddPerson({ state, update, open, setOpen }: {
  state: m.State; update: (fn: (s: m.State) => m.State) => void
  open: boolean; setOpen: (open: boolean) => void
}) {
  const [name, setName] = useState('')
  const wrap = useRef<HTMLDivElement>(null)
  const dup = m.livePeople(state).some((p) => p.name.toLocaleLowerCase() === name.trim().toLocaleLowerCase())

  useEffect(() => {
    if (!open) return
    const close = (e: Event) => {
      if (e instanceof KeyboardEvent ? e.key === 'Escape' : !wrap.current?.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('pointerdown', close)
    document.addEventListener('keydown', close)
    return () => {
      document.removeEventListener('pointerdown', close)
      document.removeEventListener('keydown', close)
    }
  }, [open, setOpen])

  return (
    <div className="add-person" ref={wrap}>
      <button aria-expanded={open} aria-controls="add-person-form" onClick={() => setOpen(!open)}>Add person</button>
      {open && (
        <form
          id="add-person-form" className="popover"
          onSubmit={(e) => { e.preventDefault(); if (!dup) { update((s) => m.addPerson(s, name)); setName('') } }}
        >
          <input
            autoFocus value={name} maxLength={80} placeholder="Name" aria-label="New person’s name"
            onChange={(e) => setName(e.target.value)}
          />
          <button className="solid" disabled={!name.trim() || dup}>Add</button>
          {dup && <p role="status">{name.trim()} is already on the board.</p>}
        </form>
      )}
    </div>
  )
}
