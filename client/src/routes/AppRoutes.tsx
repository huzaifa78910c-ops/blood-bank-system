/**
 * Route table.
 *   /                     public home
 *   /login, /register (signs the new user in), /about, /contact, /privacy
 *   /app                  role dashboard (signed in)
 *   /app/admin/...        System Administrator screens
 *   /app/donor/profile    Donor: own profile and eligibility
 *   /app/donors[/:id]     Blood bank staff: donor search and record
 *   /app/donations[...]   Blood bank staff: record and list donations
 *   /app/inventory[...]   Blood bank staff: stock, units, expiry alerts
 *   /app/request-blood    Patients and hospital staff: new request
 *   /app/requests[/:id]   My requests (requesters) or the request queue (blood bank staff)
 *   /app/availability     Any signed-in user: search blood availability
 *   /app/donor/donations  Donor: own donation history (FR-13)
 *   /app/donor/alerts     Donor: donation requests to accept or decline (FR-11)
 *   /app/donor-alerts[...] Blood bank staff: find donors, send alerts, see answers (FR-11)
 *   /app/reports          Blood Bank Administrator: reports and PDF export (FR-15)
 *   /app/camps[...]       Donation camps: staff read, Blood Bank Administrator plans (FR-16)
 *   /respond?token=       public: answer an alert from the email / SMS link
 *   /app/admin/backups    System Administrator: backups (NFR-06)
 *   /about, /donate, /faq, /contact, /privacy   public website pages
 *   /app/messages         Contact-page messages (System / Blood Bank Administrator)
 */
import { lazy, Suspense } from 'react';
import { Route, Routes } from 'react-router-dom';
import { Spinner } from '../components/ui';
import { PublicLayout } from '../layouts/PublicLayout';
import { DashboardLayout } from '../layouts/DashboardLayout';
import { ProtectedRoute } from './ProtectedRoute';
import { HomePage } from '../pages/HomePage';
import { NotFoundPage } from '../pages/NotFoundPage';
import { LoginPage } from '../pages/auth/LoginPage';

// NFR-01: each screen is a separate download, loaded when first opened, so the
// first page (home / sign in) loads fast. Named exports are mapped to default.
const RegisterPage = lazy(() => import('../pages/auth/RegisterPage').then((m) => ({ default: m.RegisterPage })));
const AboutPage = lazy(() => import('../pages/public/AboutPage').then((m) => ({ default: m.AboutPage })));
const DonatePage = lazy(() => import('../pages/public/DonatePage').then((m) => ({ default: m.DonatePage })));
const FaqPage = lazy(() => import('../pages/public/FaqPage').then((m) => ({ default: m.FaqPage })));
const ContactPage = lazy(() => import('../pages/public/ContactPage').then((m) => ({ default: m.ContactPage })));
const PrivacyPage = lazy(() => import('../pages/public/PrivacyPage').then((m) => ({ default: m.PrivacyPage })));
const MessagesPage = lazy(() => import('../pages/admin/MessagesPage').then((m) => ({ default: m.MessagesPage })));
const DashboardHome = lazy(() => import('../pages/app/DashboardHome').then((m) => ({ default: m.DashboardHome })));
const UsersPage = lazy(() => import('../pages/admin/UsersPage').then((m) => ({ default: m.UsersPage })));
const UserFormPage = lazy(() => import('../pages/admin/UserFormPage').then((m) => ({ default: m.UserFormPage })));
const SettingsPage = lazy(() => import('../pages/admin/SettingsPage').then((m) => ({ default: m.SettingsPage })));
const HospitalsPage = lazy(() => import('../pages/admin/HospitalsPage').then((m) => ({ default: m.HospitalsPage })));
const AuditLogPage = lazy(() => import('../pages/admin/AuditLogPage').then((m) => ({ default: m.AuditLogPage })));
const MyDonorProfilePage = lazy(() => import('../pages/donors/MyDonorProfilePage').then((m) => ({ default: m.MyDonorProfilePage })));
const DonorsPage = lazy(() => import('../pages/donors/DonorsPage').then((m) => ({ default: m.DonorsPage })));
const DonorDetailPage = lazy(() => import('../pages/donors/DonorDetailPage').then((m) => ({ default: m.DonorDetailPage })));
const DonationsPage = lazy(() => import('../pages/donations/DonationsPage').then((m) => ({ default: m.DonationsPage })));
const RecordDonationPage = lazy(() => import('../pages/donations/RecordDonationPage').then((m) => ({ default: m.RecordDonationPage })));
const DonationDetailPage = lazy(() => import('../pages/donations/DonationDetailPage').then((m) => ({ default: m.DonationDetailPage })));
const InventoryPage = lazy(() => import('../pages/inventory/InventoryPage').then((m) => ({ default: m.InventoryPage })));
const UnitDetailPage = lazy(() => import('../pages/inventory/UnitDetailPage').then((m) => ({ default: m.UnitDetailPage })));
const NewRequestPage = lazy(() => import('../pages/requests/NewRequestPage').then((m) => ({ default: m.NewRequestPage })));
const RequestsListPage = lazy(() => import('../pages/requests/RequestsListPage').then((m) => ({ default: m.RequestsListPage })));
const RequestDetailPage = lazy(() => import('../pages/requests/RequestDetailPage').then((m) => ({ default: m.RequestDetailPage })));
const AvailabilityPage = lazy(() => import('../pages/requests/AvailabilityPage').then((m) => ({ default: m.AvailabilityPage })));
const MyDonationsPage = lazy(() => import('../pages/donors/MyDonationsPage').then((m) => ({ default: m.MyDonationsPage })));
const FindDonorsPage = lazy(() => import('../pages/alerts/FindDonorsPage').then((m) => ({ default: m.FindDonorsPage })));
const AlertsListPage = lazy(() => import('../pages/alerts/AlertsListPage').then((m) => ({ default: m.AlertsListPage })));
const AlertDetailPage = lazy(() => import('../pages/alerts/AlertDetailPage').then((m) => ({ default: m.AlertDetailPage })));
const MyAlertsPage = lazy(() => import('../pages/alerts/MyAlertsPage').then((m) => ({ default: m.MyAlertsPage })));
const RespondPage = lazy(() => import('../pages/alerts/RespondPage').then((m) => ({ default: m.RespondPage })));
const ReportsPage = lazy(() => import('../pages/reports/ReportsPage').then((m) => ({ default: m.ReportsPage })));
const CampsListPage = lazy(() => import('../pages/camps/CampsListPage').then((m) => ({ default: m.CampsListPage })));
const CampFormPage = lazy(() => import('../pages/camps/CampFormPage').then((m) => ({ default: m.CampFormPage })));
const BackupsPage = lazy(() => import('../pages/admin/BackupsPage').then((m) => ({ default: m.BackupsPage })));
const CampDetailPage = lazy(() => import('../pages/camps/CampDetailPage').then((m) => ({ default: m.CampDetailPage })));

export function AppRoutes() {
  return (
    <Suspense fallback={<Spinner />}>
      <Routes>
        <Route element={<PublicLayout />}>
          <Route index element={<HomePage />} />
          <Route path="login" element={<LoginPage />} />
          <Route path="register" element={<RegisterPage />} />
          <Route path="respond" element={<RespondPage />} />
          <Route path="about" element={<AboutPage />} />
          <Route path="donate" element={<DonatePage />} />
          <Route path="faq" element={<FaqPage />} />
          <Route path="contact" element={<ContactPage />} />
          <Route path="privacy" element={<PrivacyPage />} />
        </Route>

        <Route path="app" element={<ProtectedRoute />}>
          <Route element={<DashboardLayout />}>
            <Route index element={<DashboardHome />} />
            <Route path="admin" element={<ProtectedRoute roles={['SYS_ADMIN']} />}>
              <Route path="users" element={<UsersPage />} />
              <Route path="users/new" element={<UserFormPage />} />
              <Route path="users/:id" element={<UserFormPage />} />
              <Route path="settings" element={<SettingsPage />} />
              <Route path="hospitals" element={<HospitalsPage />} />
              <Route path="audit" element={<AuditLogPage />} />
              <Route path="backups" element={<BackupsPage />} />
            </Route>
            <Route path="donor" element={<ProtectedRoute roles={['DONOR']} />}>
              <Route path="profile" element={<MyDonorProfilePage />} />
              <Route path="donations" element={<MyDonationsPage />} />
              <Route path="alerts" element={<MyAlertsPage />} />
            </Route>
            <Route path="donors" element={<ProtectedRoute roles={['BB_STAFF', 'BB_ADMIN']} />}>
              <Route index element={<DonorsPage />} />
              <Route path=":id" element={<DonorDetailPage />} />
            </Route>
            <Route path="donations" element={<ProtectedRoute roles={['BB_STAFF', 'BB_ADMIN']} />}>
              <Route index element={<DonationsPage />} />
              <Route path="new" element={<RecordDonationPage />} />
              <Route path=":id" element={<DonationDetailPage />} />
            </Route>
            <Route path="inventory" element={<ProtectedRoute roles={['BB_STAFF', 'BB_ADMIN']} />}>
              <Route index element={<InventoryPage />} />
              <Route path="units/:id" element={<UnitDetailPage />} />
            </Route>
            <Route path="request-blood" element={<ProtectedRoute roles={['PATIENT', 'HOSPITAL_STAFF']} />}>
              <Route index element={<NewRequestPage />} />
            </Route>
            <Route path="requests" element={<ProtectedRoute roles={['PATIENT', 'HOSPITAL_STAFF', 'BB_STAFF', 'BB_ADMIN']} />}>
              <Route index element={<RequestsListPage />} />
              <Route path=":id" element={<RequestDetailPage />} />
            </Route>
            <Route path="donor-alerts" element={<ProtectedRoute roles={['BB_STAFF', 'BB_ADMIN']} />}>
              <Route index element={<AlertsListPage />} />
              <Route path="new" element={<FindDonorsPage />} />
              <Route path=":id" element={<AlertDetailPage />} />
            </Route>
            <Route path="camps" element={<ProtectedRoute roles={['BB_STAFF', 'BB_ADMIN']} />}>
              <Route index element={<CampsListPage />} />
              <Route path=":id" element={<CampDetailPage />} />
              <Route element={<ProtectedRoute roles={['BB_ADMIN']} />}>
                <Route path="new" element={<CampFormPage />} />
                <Route path=":id/edit" element={<CampFormPage />} />
              </Route>
            </Route>
            <Route path="reports" element={<ProtectedRoute roles={['BB_ADMIN']} />}>
              <Route index element={<ReportsPage />} />
            </Route>
            <Route path="availability" element={<AvailabilityPage />} />
            <Route path="messages" element={<ProtectedRoute roles={['SYS_ADMIN', 'BB_ADMIN']} />}>
              <Route index element={<MessagesPage />} />
            </Route>
            <Route path="*" element={<NotFoundPage />} />
          </Route>
        </Route>

        <Route element={<PublicLayout />}>
          <Route path="*" element={<NotFoundPage />} />
        </Route>
      </Routes>
    </Suspense>
  );
}
