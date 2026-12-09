import { Route, Routes } from 'react-router'
import { RequireRole } from './auth/RequireRole'
import { Layout } from './components/Layout'
import { AccountPage } from './pages/AccountPage'
import { AdminRequestTypesPage } from './pages/AdminRequestTypesPage'
import { CaseDetailPage } from './pages/CaseDetailPage'
import { HomePage } from './pages/HomePage'
import { MyRequestsPage } from './pages/MyRequestsPage'
import { NewRequestPage } from './pages/NewRequestPage'
import { NotFoundPage } from './pages/NotFoundPage'
import { PlaceholderPage } from './pages/PlaceholderPage'
import { ServicesCatalogPage } from './pages/ServicesCatalogPage'

export function App() {
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route index element={<HomePage />} />
        <Route path="services" element={<ServicesCatalogPage />} />
        <Route
          path="citizen"
          element={
            <RequireRole anyOf={['CITIZEN']}>
              <MyRequestsPage />
            </RequireRole>
          }
        />
        <Route
          path="citizen/new/:code"
          element={
            <RequireRole anyOf={['CITIZEN']}>
              <NewRequestPage />
            </RequireRole>
          }
        />
        <Route
          path="citizen/cases/:id"
          element={
            <RequireRole anyOf={['CITIZEN']}>
              <CaseDetailPage />
            </RequireRole>
          }
        />
        <Route
          path="back-office"
          element={
            <RequireRole anyOf={['CLERK', 'HEAD_OF_DEPARTMENT']}>
              <PlaceholderPage titleKey="backOffice.title" textKey="backOffice.placeholder" />
            </RequireRole>
          }
        />
        <Route
          path="admin"
          element={
            <RequireRole anyOf={['ADMIN']}>
              <AdminRequestTypesPage />
            </RequireRole>
          }
        />
        <Route
          path="account"
          element={
            <RequireRole anyOf={['CITIZEN', 'CLERK', 'HEAD_OF_DEPARTMENT', 'ADMIN']}>
              <AccountPage />
            </RequireRole>
          }
        />
        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Routes>
  )
}
