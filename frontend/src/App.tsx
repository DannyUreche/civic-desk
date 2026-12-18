import { Route, Routes } from 'react-router'
import { RequireRole } from './auth/RequireRole'
import { Layout } from './components/Layout'
import { AccountPage } from './pages/AccountPage'
import { AdminAuditPage } from './pages/AdminAuditPage'
import { AdminRequestTypesPage } from './pages/AdminRequestTypesPage'
import { ApplicationPage } from './pages/ApplicationPage'
import { AnalyticsPage } from './pages/AnalyticsPage'
import { AppointmentsPage } from './pages/AppointmentsPage'
import { BackOfficeCasePage } from './pages/BackOfficeCasePage'
import { BackOfficeQueuePage } from './pages/BackOfficeQueuePage'
import { CaseDetailPage } from './pages/CaseDetailPage'
import { CounterPage } from './pages/CounterPage'
import { DossierPage } from './pages/DossierPage'
import { DossiersPage } from './pages/DossiersPage'
import { EmployerApplicationPage } from './pages/EmployerApplicationPage'
import { EmployerDossierPage } from './pages/EmployerDossierPage'
import { EmployerDossiersPage } from './pages/EmployerDossiersPage'
import { HomePage } from './pages/HomePage'
import { IssueMapPage } from './pages/IssueMapPage'
import { MyRequestsPage } from './pages/MyRequestsPage'
import { NewRequestPage } from './pages/NewRequestPage'
import { NotFoundPage } from './pages/NotFoundPage'
import { NotificationsPage } from './pages/NotificationsPage'
import { TrackPage } from './pages/TrackPage'
import { TransparencyPage } from './pages/TransparencyPage'
import { VerifyPage } from './pages/VerifyPage'
import { ServicesCatalogPage } from './pages/ServicesCatalogPage'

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
