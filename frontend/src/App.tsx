import { lazy, type ComponentType } from 'react'
import { Route, Routes } from 'react-router'
import { RequireRole } from './auth/RequireRole'
import { Layout } from './components/Layout'
import { HomePage } from './pages/HomePage'
import { NotFoundPage } from './pages/NotFoundPage'

/**
 * Every page but the home page is its own chunk, loaded on the first visit: the first load carries only the
 * shell and the home page (the map library, the admin editor and the back office come when needed).
 */
function page<K extends string>(load: () => Promise<Record<K, ComponentType>>, name: K) {
  return lazy(() => load().then((module) => ({ default: module[name] })))
}

const AccountPage = page(() => import('./pages/AccountPage'), 'AccountPage')
const AdminAuditPage = page(() => import('./pages/AdminAuditPage'), 'AdminAuditPage')
const AdminRequestTypesPage = page(() => import('./pages/AdminRequestTypesPage'), 'AdminRequestTypesPage')
const ApplicationPage = page(() => import('./pages/ApplicationPage'), 'ApplicationPage')
const AnalyticsPage = page(() => import('./pages/AnalyticsPage'), 'AnalyticsPage')
const AppointmentsPage = page(() => import('./pages/AppointmentsPage'), 'AppointmentsPage')
const BackOfficeCasePage = page(() => import('./pages/BackOfficeCasePage'), 'BackOfficeCasePage')
const BackOfficeQueuePage = page(() => import('./pages/BackOfficeQueuePage'), 'BackOfficeQueuePage')
const CaseDetailPage = page(() => import('./pages/CaseDetailPage'), 'CaseDetailPage')
const CounterPage = page(() => import('./pages/CounterPage'), 'CounterPage')
const DossierPage = page(() => import('./pages/DossierPage'), 'DossierPage')
const DossiersPage = page(() => import('./pages/DossiersPage'), 'DossiersPage')
const EmployerApplicationPage = page(() => import('./pages/EmployerApplicationPage'), 'EmployerApplicationPage')
const EmployerDossierPage = page(() => import('./pages/EmployerDossierPage'), 'EmployerDossierPage')
const EmployerDossiersPage = page(() => import('./pages/EmployerDossiersPage'), 'EmployerDossiersPage')
const IssueMapPage = page(() => import('./pages/IssueMapPage'), 'IssueMapPage')
const MyRequestsPage = page(() => import('./pages/MyRequestsPage'), 'MyRequestsPage')
const NewRequestPage = page(() => import('./pages/NewRequestPage'), 'NewRequestPage')
const NotificationsPage = page(() => import('./pages/NotificationsPage'), 'NotificationsPage')
const TrackPage = page(() => import('./pages/TrackPage'), 'TrackPage')
const TransparencyPage = page(() => import('./pages/TransparencyPage'), 'TransparencyPage')
const VerifyPage = page(() => import('./pages/VerifyPage'), 'VerifyPage')
const ServicesCatalogPage = page(() => import('./pages/ServicesCatalogPage'), 'ServicesCatalogPage')

export function App() {
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route index element={<HomePage />} />
        <Route path="services" element={<ServicesCatalogPage />} />
        <Route path="issues" element={<IssueMapPage />} />
        <Route path="track" element={<TrackPage />} />
        <Route path="verify" element={<VerifyPage />} />
        <Route path="transparency" element={<TransparencyPage />} />
        <Route path="verify/:code" element={<VerifyPage />} />
        <Route path="dossiers" element={<DossiersPage />} />
        <Route path="dossiers/:code" element={<DossierPage />} />
        <Route
          path="citizen/dossiers/:id"
          element={
            <RequireRole anyOf={['CITIZEN']}>
              <ApplicationPage />
            </RequireRole>
          }
        />
        <Route
          path="employer"
          element={
            <RequireRole anyOf={['EMPLOYER']}>
              <EmployerDossiersPage />
            </RequireRole>
          }
        />
        <Route
          path="employer/dossiers/new"
          element={
            <RequireRole anyOf={['EMPLOYER']}>
              <EmployerDossierPage />
            </RequireRole>
          }
        />
        <Route
          path="employer/dossiers/:id"
          element={
            <RequireRole anyOf={['EMPLOYER']}>
              <EmployerDossierPage />
            </RequireRole>
          }
        />
        <Route
          path="employer/applications/:id"
          element={
            <RequireRole anyOf={['EMPLOYER']}>
              <EmployerApplicationPage />
            </RequireRole>
          }
        />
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
          path="appointments"
          element={
            <RequireRole anyOf={['CITIZEN']}>
              <AppointmentsPage />
            </RequireRole>
          }
        />
        <Route
          path="analytics"
          element={
            <RequireRole anyOf={['HEAD_OF_DEPARTMENT']}>
              <AnalyticsPage />
            </RequireRole>
          }
        />
        <Route
          path="counter"
          element={
            <RequireRole anyOf={['CLERK', 'HEAD_OF_DEPARTMENT']}>
              <CounterPage />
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
            <RequireRole anyOf={['CITIZEN', 'CLERK', 'HEAD_OF_DEPARTMENT', 'ADMIN', 'EMPLOYER']}>
              <AccountPage />
            </RequireRole>
          }
        />
        <Route
          path="notifications"
          element={
            <RequireRole anyOf={['CITIZEN', 'CLERK', 'HEAD_OF_DEPARTMENT', 'ADMIN', 'EMPLOYER']}>
              <NotificationsPage />
            </RequireRole>
          }
        />
        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Routes>
  )
}
