import { Clock, Settings2 } from 'lucide-react'
import { useAuth } from '@/auth/AuthProvider'
import { Button, Card } from '@/components/ui'

export function PendingApprovalPage() {
  const { session, signOut, refreshProfile } = useAuth()
  return (
    <div className="flex min-h-screen items-center justify-center p-4">
      <Card className="max-w-md p-8 text-center">
        <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-amber-50 text-amber-600">
          <Clock className="h-6 w-6" />
        </div>
        <h1 className="text-lg font-bold text-slate-900">No access to SaraDev</h1>
        <p className="mt-2 text-sm text-slate-500">
          You are signed in as <b>{session?.user.email}</b>, but this login has not been added to SaraDev Business Manager.
          Ask the owner to add your email in <b>Settings → Users</b>.
        </p>
        <div className="mt-6 flex justify-center gap-2">
          <Button variant="secondary" onClick={() => refreshProfile()}>Check again</Button>
          <Button variant="ghost" onClick={signOut}>Sign out</Button>
        </div>
      </Card>
    </div>
  )
}

export function NotConfiguredPage() {
  return (
    <div className="flex min-h-screen items-center justify-center p-4">
      <Card className="max-w-lg p-8">
        <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-brand-50 text-brand-600">
          <Settings2 className="h-6 w-6" />
        </div>
        <h1 className="text-lg font-bold text-slate-900">Connect your Supabase project</h1>
        <p className="mt-2 text-sm text-slate-600">
          Create a file called <code className="rounded bg-slate-100 px-1">.env.local</code> (or add Environment Variables in Vercel) with:
        </p>
        <pre className="mt-3 overflow-x-auto rounded-xl bg-slate-900 p-4 text-xs text-slate-100">
{`VITE_SUPABASE_URL=https://YOUR-PROJECT.supabase.co
VITE_SUPABASE_ANON_KEY=your-anon-public-key`}
        </pre>
        <p className="mt-3 text-sm text-slate-500">See README.md for the full setup steps.</p>
      </Card>
    </div>
  )
}
