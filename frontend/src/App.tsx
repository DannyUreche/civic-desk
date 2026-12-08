import { Route, Routes } from 'react-router'
import { RequireRole } from './auth/RequireRole'
import { Layout } from './components/Layout'
import { AccountPage } from './pages/AccountPage'
import { HomePage } from './pages/HomePage'
import { NotFoundPage } from './pages/NotFoundPage'
import { PlaceholderPage } from './pages/PlaceholderPage'

export function App() {
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route index element={<HomePage />} />
        <Route
          path="citizen"
          element={
            <RequireRole anyOf={['CITIZEN']}>
              <PlaceholderPage titleKey="citizen.title" textKey="citizen.placeholder" />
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
              <PlaceholderPage titleKey="admin.title" textKey="admin.placeholder" />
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
