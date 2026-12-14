import { lazy, Suspense } from 'react'
import { Navigate, Route, Routes } from 'react-router-dom'
import { useAuth } from './auth/AuthProvider'
import { AppLayout } from './components/layout/AppLayout'
import { Spinner } from './components/ui'
import { isConfigured } from './lib/supabase'
import LoginPage from './pages/LoginPage'
import { NotConfiguredPage, PendingApprovalPage } from './pages/StatusPages'

const DashboardPage = lazy(() => import('./pages/DashboardPage'))
const ProductsPage = lazy(() => import('./pages/ProductsPage'))
const ProductFormPage = lazy(() => import('./pages/ProductFormPage'))
const ProductDetailPage = lazy(() => import('./pages/ProductDetailPage'))
const PurchasesPage = lazy(() => import('./pages/PurchasesPage'))
const PurchaseFormPage = lazy(() => import('./pages/PurchaseFormPage'))
const PurchaseDetailPage = lazy(() => import('./pages/PurchaseDetailPage'))
const SalesPage = lazy(() => import('./pages/SalesPage'))
const SaleFormPage = lazy(() => import('./pages/SaleFormPage'))
const ExpensesPage = lazy(() => import('./pages/ExpensesPage'))
const ReportsPage = lazy(() => import('./pages/ReportsPage'))
const SettingsPage = lazy(() => import('./pages/SettingsPage'))

export default function App() {
  const { session, loading, isMember } = useAuth()

  if (!isConfigured) return <NotConfiguredPage />
  if (loading) return <Spinner label="Starting SaraDev Business Manager…" />
  if (!session) return <LoginPage />
  if (!isMember) return <PendingApprovalPage />

  return (
    <Suspense fallback={<Spinner />}>
      <Routes>
        <Route element={<AppLayout />}>
          <Route index element={<DashboardPage />} />
          <Route path="products" element={<ProductsPage />} />
          <Route path="products/new" element={<ProductFormPage />} />
          <Route path="products/:id" element={<ProductDetailPage />} />
          <Route path="products/:id/edit" element={<ProductFormPage />} />
          <Route path="purchases" element={<PurchasesPage />} />
          <Route path="purchases/new" element={<PurchaseFormPage />} />
          <Route path="purchases/:id" element={<PurchaseDetailPage />} />
          <Route path="sales" element={<SalesPage />} />
          <Route path="sales/new" element={<SaleFormPage />} />
          <Route path="expenses" element={<ExpensesPage />} />
          <Route path="reports" element={<ReportsPage />} />
          <Route path="settings" element={<SettingsPage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      </Routes>
    </Suspense>
  )
}
