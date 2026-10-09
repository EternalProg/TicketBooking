import { BrowserRouter, Route, Routes } from "react-router-dom";
import { AuthProvider } from "./auth/AuthContext.tsx";
import { RequireAuth, RequireAdmin } from "./auth/RequireAuth.tsx";
import { Layout } from "./components/Layout.tsx";
import { HomePage } from "./pages/Home.tsx";
import { EventsPage } from "./pages/Events.tsx";
import { EventDetailPage } from "./pages/EventDetail.tsx";
import { LoginPage } from "./pages/Login.tsx";
import { RegisterPage } from "./pages/Register.tsx";
import { ProfilePage } from "./pages/Profile.tsx";
import { BookingsPage } from "./pages/Bookings.tsx";
import { RecommendationsPage } from "./pages/Recommendations.tsx";
import { InterestsPage } from "./pages/Interests.tsx";
import { AdminDashboardPage } from "./pages/admin/Dashboard.tsx";
import { AdminEventsPage } from "./pages/admin/Events.tsx";
import { AdminCategoriesPage } from "./pages/admin/Categories.tsx";
import { NotFoundPage } from "./pages/NotFound.tsx";

export default function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <Layout>
          <Routes>
            <Route path="/" element={<HomePage />} />
            <Route path="/events" element={<EventsPage />} />
            <Route path="/events/:id" element={<EventDetailPage />} />
            <Route path="/login" element={<LoginPage />} />
            <Route path="/register" element={<RegisterPage />} />
            <Route
              path="/profile"
              element={
                <RequireAuth>
                  <ProfilePage />
                </RequireAuth>
              }
            />
            <Route
              path="/bookings"
              element={
                <RequireAuth>
                  <BookingsPage />
                </RequireAuth>
              }
            />
            <Route
              path="/recommendations"
              element={
                <RequireAuth>
                  <RecommendationsPage />
                </RequireAuth>
              }
            />
            <Route
              path="/interests"
              element={
                <RequireAuth>
                  <InterestsPage />
                </RequireAuth>
              }
            />
            <Route path="*" element={<NotFoundPage />} />
            <Route
              path="/admin"
              element={
                <RequireAdmin>
                  <AdminDashboardPage />
                </RequireAdmin>
              }
            />
            <Route
              path="/admin/events"
              element={
                <RequireAdmin>
                  <AdminEventsPage />
                </RequireAdmin>
              }
            />
            <Route
              path="/admin/categories"
              element={
                <RequireAdmin>
                  <AdminCategoriesPage />
                </RequireAdmin>
              }
            />
          </Routes>
        </Layout>
      </AuthProvider>
    </BrowserRouter>
  );
}
