import { useEffect, useState, type ReactNode } from 'react'
import { Copy, Download, Eye, RefreshCw, ShieldCheck, Upload, Users } from 'lucide-react'
import { formatCode, generateCode, normalizeCode } from './sync'
import type { SyncStatus } from './useSync'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Separator } from '@/components/ui/separator'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'

export const joinLink = (code: string) => `${location.origin}/#join=${code}`

export function statusText(s: SyncStatus): string {
  switch (s.kind) {
    case 'off': return 'Not syncing'
    case 'syncing': return 'Syncing…'
    case 'ok': return `Synced at ${new Date(s.at).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}`
    case 'offline': return 'Offline. Changes will sync when you’re back online.'
    case 'error': return s.message
  }
}

export function StatusDot({ status, className }: { status: SyncStatus; className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        'size-2 shrink-0 rounded-full',
        status.kind === 'off' && 'ring-[1.5px] ring-muted-foreground ring-inset',
        (status.kind === 'ok' || status.kind === 'syncing') && 'bg-success',
        status.kind === 'syncing' && 'animate-pulse',
        (status.kind === 'offline' || status.kind === 'error') && 'bg-amber-500',
        className,
      )}
    />
  )
}

interface Props {
  open: boolean; setOpen: (open: boolean) => void
  code: string | null; status: SyncStatus
  setCode: (c: string | null) => void; syncNow: () => void
  exportFile: () => void; importFile: () => void
}

export function SyncPanel(p: Props) {
  return (
    <Dialog open={p.open} onOpenChange={p.setOpen}>
      <DialogContent>
        <div className="grid gap-1.5">
          <DialogTitle>Sync &amp; backup</DialogTitle>
          <DialogDescription className="flex gap-2">
            <ShieldCheck className="mt-px size-4 shrink-0 text-success" />
            Chores are encrypted on this device before they’re sent, so the sync server can’t read them.
          </DialogDescription>
        </div>
        {p.code ? <Syncing {...p} code={p.code} /> : <NotSyncing setCode={p.setCode} />}
        <Separator />
        <section className="grid gap-3">
          <div>
            <h3 className="font-semibold">Backup file</h3>
            <p className="text-sm text-muted-foreground">Save everything to a file, or merge one in. Works without sync or an internet connection.</p>
          </div>
          <div className="flex gap-2">
            <Button variant="outline" size="lg" onClick={p.exportFile}><Download />Export</Button>
            <Button variant="outline" size="lg" onClick={p.importFile}><Upload />Import a file…</Button>
          </div>
        </section>
      </DialogContent>
    </Dialog>
  )
}

function Choice({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="grid gap-3 rounded-xl border bg-card p-4">
      <h3 className="font-semibold">{title}</h3>
      {children}
    </div>
  )
}

function NotSyncing({ setCode }: { setCode: (c: string) => void }) {
  const [text, setText] = useState('')
  const [touched, setTouched] = useState(false)
  const code = normalizeCode(text)
  const invalid = touched && !!text.trim() && !code
  return (
    <section className="grid gap-3">
      <Choice title="First device in the family">
        <p className="-mt-2 text-sm text-muted-foreground">Turns on sync and creates a family code for your other devices.</p>
        <Button size="lg" className="justify-self-start" onClick={() => setCode(generateCode())}><RefreshCw />Start syncing</Button>
      </Choice>
      <Choice title="Join your family">
        <p className="-mt-2 text-sm text-muted-foreground">
          Scan the QR code on a device that’s already syncing, or type its family code. Chores on this device are combined with the family’s, never erased.
        </p>
        <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); setTouched(true); if (code) setCode(code) }}>
          <Input
            value={text} onChange={(e) => setText(e.target.value)} onBlur={() => setTouched(true)}
            placeholder="XXXX-XXXX-XXXX-XXXX" aria-label="Family code" autoCapitalize="characters"
            autoComplete="off" spellCheck={false} aria-invalid={invalid} aria-describedby={invalid ? 'code-help' : undefined}
            className="h-9 font-mono tracking-wider uppercase placeholder:normal-case"
          />
          <Button size="lg" disabled={!code}>Join</Button>
        </form>
        {invalid && <p id="code-help" className="-mt-1 text-sm text-destructive">Family codes have 16 letters and numbers.</p>}
      </Choice>
    </section>
  )
}

function Syncing({ code, status, syncNow, setCode }: Props & { code: string }) {
  const [qr, setQr] = useState<string | null>(null)
  const [show, setShow] = useState(false)
  const [copied, setCopied] = useState(false)
  const [stopping, setStopping] = useState(false)
  useEffect(() => {
    // Loaded on demand: only devices that show a QR code need the library.
    import('qrcode')
      .then((QRCode) => QRCode.toDataURL(joinLink(code), { margin: 1, width: 400, errorCorrectionLevel: 'M' }))
      .then(setQr, () => setQr(null))
  }, [code])
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(joinLink(code))
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch { setShow(true) }
  }
  return (
    <section className="grid gap-4">
      <div className="flex items-center justify-between gap-3">
        <p role="status" className="flex min-w-0 items-center gap-2.5 text-sm font-medium">
          <StatusDot status={status} />{statusText(status)}
        </p>
        <Button variant="ghost" onClick={syncNow} disabled={status.kind === 'syncing'}>
          <RefreshCw className={cn(status.kind === 'syncing' && 'animate-spin')} />Sync now
        </Button>
      </div>
      <div className="flex flex-col items-center gap-4 rounded-xl border bg-card p-4 text-center sm:flex-row sm:items-start sm:text-left">
        {qr
          ? <img src={qr} alt="QR code for joining this family’s sync" width={168} height={168} className="shrink-0 rounded-lg bg-white [image-rendering:pixelated]" />
          : <div className="size-42 shrink-0 rounded-lg bg-muted" />}
        <div className="grid justify-items-center gap-2 sm:justify-items-start">
          <h3 className="flex items-center gap-2 font-semibold"><Users className="size-4" />Add another device</h3>
          <p className="text-sm text-muted-foreground">
            Scan this with the other device’s camera, or enter the family code there. Anyone with the code can see and change your chores, so keep it in the family.
          </p>
          {show
            ? <p className="font-mono text-lg font-semibold tracking-wider select-all" aria-label="Family code">{formatCode(code)}</p>
            : <Button variant="outline" onClick={() => setShow(true)}><Eye />Show family code</Button>}
          <Button variant="outline" onClick={copy}><Copy />{copied ? 'Link copied' : 'Copy join link'}</Button>
        </div>
      </div>
      {stopping ? (
        <div role="alertdialog" aria-label="Stop syncing" className="grid gap-3 rounded-xl border border-destructive/40 p-4 text-sm">
          <p>Stop syncing on this device? Its chores stay here and other devices keep syncing. To turn it back on, you’ll need the family code.</p>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setStopping(false)}>Keep syncing</Button>
            <Button variant="destructive" onClick={() => { setCode(null); setStopping(false) }}>Stop syncing</Button>
          </div>
        </div>
      ) : (
        <Button variant="ghost" className="justify-self-start text-muted-foreground" onClick={() => setStopping(true)}>
          Stop syncing on this device
        </Button>
      )}
    </section>
  )
}
