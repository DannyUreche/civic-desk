import { Route, Routes } from 'react-router'
import { RequireRole } from './auth/RequireRole'
import { Layout } from './components/Layout'
import { AccountPage } from './pages/AccountPage'
import { AdminAuditPage } from './pages/AdminAuditPage'
import { AdminRequestTypesPage } from './pages/AdminRequestTypesPage'
import { BackOfficeCasePage } from './pages/BackOfficeCasePage'
import { BackOfficeQueuePage } from './pages/BackOfficeQueuePage'
import { CaseDetailPage } from './pages/CaseDetailPage'
import { HomePage } from './pages/HomePage'
import { MyRequestsPage } from './pages/MyRequestsPage'
import { NewRequestPage } from './pages/NewRequestPage'
import { NotFoundPage } from './pages/NotFoundPage'
import { NotificationsPage } from './pages/NotificationsPage'
import { TrackPage } from './pages/TrackPage'
import { VerifyPage } from './pages/VerifyPage'
import { ServicesCatalogPage } from './pages/ServicesCatalogPage'

export function App() {
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route index element={<HomePage />} />
        <Route path="services" element={<ServicesCatalogPage />} />
        <Route path="track" element={<TrackPage />} />
        <Route path="verify" element={<VerifyPage />} />
        <Route path="verify/:code" element={<VerifyPage />} />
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
              <BackOfficeQueuePage />
            </RequireRole>
          }
        />
        <Route
          path="back-office/cases/:id"
          element={
            <RequireRole anyOf={['CLERK', 'HEAD_OF_DEPARTMENT']}>
              <BackOfficeCasePage />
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
          path="admin/audit"
          element={
            <RequireRole anyOf={['ADMIN']}>
              <AdminAuditPage />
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
        <Route
          path="notifications"
          element={
            <RequireRole anyOf={['CITIZEN', 'CLERK', 'HEAD_OF_DEPARTMENT', 'ADMIN']}>
              <NotificationsPage />
            </RequireRole>
          }
        />
        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Routes>
  )
}
