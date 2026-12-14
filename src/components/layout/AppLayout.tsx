import {
  BarChart3,
  Download,
  LayoutDashboard,
  LogOut,
  Menu,
  Package,
  PackagePlus,
  Receipt,
  Settings,
  ShoppingBag,
  Truck,
  X,
} from 'lucide-react'
import { useState } from 'react'
import { NavLink, Outlet, useLocation } from 'react-router-dom'
import { useAuth } from '@/auth/AuthProvider'
import { clsx } from '@/components/ui'
import { useInstallApp } from '@/lib/install'

const NAV = [
  { to: '/', label: 'Dashboard', icon: LayoutDashboard, end: true },
  { to: '/products/new', label: 'Add Product', icon: PackagePlus },
  { to: '/products', label: 'My Products', icon: Package, end: true },
  { to: '/purchases', label: 'Purchases', icon: Truck },
  { to: '/sales', label: 'Sales', icon: ShoppingBag },
  { to: '/expenses', label: 'Expenses', icon: Receipt },
  { to: '/reports', label: 'Reports', icon: BarChart3 },
  { to: '/settings', label: 'Settings', icon: Settings },
]

function Logo() {
  return (
    <div className="flex items-center gap-2.5">
      <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-brand-500 to-brand-800 text-sm font-extrabold text-white shadow-md shadow-brand-600/30">
        SD
      </div>
      <div className="leading-tight">
        <div className="text-sm font-extrabold text-slate-900">SaraDev</div>
        <div className="text-[11px] font-medium text-slate-500">Business Manager</div>
      </div>
    </div>
  )
}

function NavItems({ onNavigate }: { onNavigate?: () => void }) {
  return (
    <nav className="flex flex-col gap-1">
      {NAV.map(({ to, label, icon: Icon, end }) => (
        <NavLink
          key={to}
          to={to}
          end={end}
          onClick={onNavigate}
          className={({ isActive }) =>
            clsx(
              'flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-semibold transition-colors',
              isActive ? 'bg-brand-600 text-white shadow-md shadow-brand-600/25' : 'text-slate-600 hover:bg-white hover:text-slate-900',
            )
          }
        >
          <Icon className="h-[18px] w-[18px]" />
          {label}
        </NavLink>
      ))}
    </nav>
  )
}

function InstallButton() {
  const { canInstall, iosHint, install } = useInstallApp()
  if (canInstall) {
    return (
      <button
        onClick={install}
        className="mb-2 flex w-full items-center justify-center gap-2 rounded-xl bg-brand-600 py-2 text-sm font-semibold text-white shadow-md shadow-brand-600/25 hover:bg-brand-700"
      >
        <Download className="h-4 w-4" /> Install app
      </button>
    )
  }
  if (iosHint) {
    return (
      <div className="mb-2 rounded-xl bg-brand-50 px-3 py-2 text-xs text-brand-800">
        To install on iPhone: tap <b>Share</b> → <b>Add to Home Screen</b>
      </div>
    )
  }
  return null
}

function UserBox() {
  const { profile, session, signOut } = useAuth()
  return (
    <div className="rounded-2xl border border-white/80 bg-white/70 p-3">
      <InstallButton />
      <div className="truncate text-sm font-bold text-slate-800">{profile?.full_name ?? session?.user.email}</div>
      <div className="mb-2 text-xs capitalize text-slate-500">{profile?.role}</div>
      <button
        onClick={signOut}
        className="flex w-full items-center justify-center gap-2 rounded-lg bg-slate-100 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-200"
      >
        <LogOut className="h-3.5 w-3.5" /> Sign out
      </button>
    </div>
  )
}

export function AppLayout() {
  const [open, setOpen] = useState(false)
  const location = useLocation()

  return (
    <div className="min-h-screen">
      {/* desktop sidebar */}
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 flex-col justify-between border-r border-white/70 bg-white/50 p-4 backdrop-blur-xl lg:flex">
        <div className="space-y-6">
          <div className="px-2 pt-1"><Logo /></div>
          <NavItems />
        </div>
        <UserBox />
      </aside>

      {/* mobile top bar */}
      <header className="sticky top-0 z-30 flex items-center justify-between border-b border-white/70 bg-white/70 px-4 py-3 backdrop-blur-xl lg:hidden">
        <Logo />
        <button onClick={() => setOpen(true)} className="rounded-xl p-2 text-slate-600 hover:bg-white" aria-label="Open menu">
          <Menu className="h-5 w-5" />
        </button>
      </header>

      {open && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <div className="absolute inset-0 bg-slate-900/30 backdrop-blur-sm" onClick={() => setOpen(false)} />
          <div className="absolute inset-y-0 left-0 flex w-72 flex-col justify-between bg-slate-50 p-4 shadow-2xl">
            <div className="space-y-6">
              <div className="flex items-center justify-between px-2 pt-1">
                <Logo />
                <button onClick={() => setOpen(false)} className="rounded-lg p-1 text-slate-500" aria-label="Close menu">
                  <X className="h-5 w-5" />
                </button>
              </div>
              <NavItems onNavigate={() => setOpen(false)} />
            </div>
            <UserBox />
          </div>
        </div>
      )}

      <main className="lg:pl-64">
        <div key={location.pathname} className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
          <Outlet />
        </div>
      </main>
    </div>
  )
}
