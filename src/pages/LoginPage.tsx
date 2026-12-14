import { Lock, Mail } from 'lucide-react'
import { useState } from 'react'
import { Alert, Button, Card, Field, Input } from '@/components/ui'
import { friendlyError, supabase } from '@/lib/supabase'

export default function LoginPage() {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)
    setBusy(true)
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password })
    setBusy(false)
    if (error) setError(friendlyError(error))
  }


  return (
    <div className="flex min-h-screen items-center justify-center p-4">
      <div className="w-full max-w-sm">
        <div className="mb-8 text-center">
          <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br from-brand-500 to-brand-800 text-lg font-extrabold text-white shadow-lg shadow-brand-600/30">
            SD
          </div>
          <h1 className="text-2xl font-extrabold tracking-tight text-slate-900">SaraDev Business Manager</h1>
          <p className="mt-1 text-sm text-slate-500">SaraDev Enterprises · Bengaluru</p>
        </div>
        <Card className="p-6">
          <form onSubmit={submit} className="space-y-4">
            <Field label="Email">
              <div className="relative">
                <Mail className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <Input type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} className="pl-9" />
              </div>
            </Field>
            <Field label="Password">
              <div className="relative">
                <Lock className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <Input type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} className="pl-9" />
              </div>
            </Field>
            {error && <Alert tone="error">{error}</Alert>}
            <Button type="submit" loading={busy} className="w-full">Sign in</Button>
            <p className="text-center text-xs text-slate-400">You only sign in once on this device — you stay signed in until you press Sign out.</p>
          </form>
        </Card>
        <p className="mt-6 text-center text-xs text-slate-400">Private business system. Forgot your password? The owner can reset it in Supabase Studio → Authentication.</p>
      </div>
    </div>
  )
}
