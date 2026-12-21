import type { ReactElement } from "react";
import { Navigate, Route, Routes } from "react-router-dom";
import Layout from "./components/Layout";
import { ToastProvider } from "./components/Toast";
import { Button, PageSpinner } from "./components/ui";
import { useAuth } from "./context/AuthContext";
import Admin from "./pages/Admin";
import Approvals from "./pages/Approvals";
import Dashboard from "./pages/Dashboard";
import Login from "./pages/Login";
import NewRequest from "./pages/NewRequest";
import Notifications from "./pages/Notifications";
import Register from "./pages/Register";
import RequestDetail from "./pages/RequestDetail";
import Requests from "./pages/Requests";
import Reimbursements from "./pages/Reimbursements";
import Travel from "./pages/Travel";
import type { Role } from "./lib/types";

function RequireAuth({ children }: { children: ReactElement }) {
  const { user, loading } = useAuth();
  if (loading) return <PageSpinner />;
  if (!user) return <Navigate to="/login" replace />;
  return children;
}

function RequireRole({ roles, children }: { roles: Role[]; children: ReactElement }) {
  const { user } = useAuth();
  if (!user || !roles.includes(user.role)) {
    return (
      <div className="flex flex-col items-center justify-center py-24 text-center">
        <p className="text-lg font-semibold text-slate-800">Access denied</p>
        <p className="mt-1 text-sm text-slate-500">
          You don&apos;t have permission to view this page.
        </p>
        <Button className="mt-4" variant="secondary" onClick={() => window.history.back()}>
          Go back
        </Button>
      </div>
    );
  }
  return children;
}

export default function App() {
  return (
    <ToastProvider>
      <Routes>
      <Route path="/login" element={<Login />} />
      <Route path="/register" element={<Register />} />
      <Route
        element={
          <RequireAuth>
            <Layout />
          </RequireAuth>
        }
      >
        <Route path="/" element={<Dashboard />} />
        <Route path="/requests" element={<Requests />} />
        <Route path="/requests/new" element={<NewRequest />} />
        <Route path="/requests/:id" element={<RequestDetail />} />
        <Route
          path="/approvals"
          element={
            <RequireRole roles={["APPROVER", "ADMIN"]}>
              <Approvals />
            </RequireRole>
          }
        />
        <Route path="/travel" element={<Travel />} />
        <Route path="/reimbursements" element={<Reimbursements />} />
        <Route path="/notifications" element={<Notifications />} />
        <Route
          path="/admin"
          element={
            <RequireRole roles={["ADMIN"]}>
              <Admin />
            </RequireRole>
          }
        />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </ToastProvider>
  );
}