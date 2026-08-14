import { Navigate, Route, Routes, useLocation } from "react-router-dom";
import { Layout } from "@/components/Layout";
import { buttonStyles } from "@/components/ui/button";
import { LoadingState } from "@/components/ui/feedback";
import { AuthProvider, useAuth } from "@/context/AuthContext";
import { Link } from "react-router-dom";
import type { Role } from "@/lib/types";

import Contracts from "@/pages/Contracts";
import ContractDetail from "@/pages/ContractDetail";
import ContractForm from "@/pages/ContractForm";
import ContractSelection from "@/pages/ContractSelection";
import Dashboard from "@/pages/Dashboard";
import Drivers from "@/pages/Drivers";
import DriverForm from "@/pages/DriverForm";
import Login from "@/pages/Login";
import Maintenance from "@/pages/Maintenance";
import MaintenanceForm from "@/pages/MaintenanceForm";
import Profile from "@/pages/Profile";
import UserForm from "@/pages/UserForm";
import Users from "@/pages/Users";
import VehicleDetail from "@/pages/VehicleDetail";
import VehicleForm from "@/pages/VehicleForm";
import Vehicles from "@/pages/Vehicles";

/** Blocks a route until the session is known, then by role. */
function Protected({ roles, children }: { roles?: Role[]; children: React.ReactNode }) {
  const { user, loading } = useAuth();
  const location = useLocation();

  if (loading) return <LoadingState label="Checking your session…" />;

  if (!user) {
    return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  }

  if (roles && !roles.includes(user.role)) {
    return <Forbidden />;
  }

  return <>{children}</>;
}

function Forbidden() {
  return (
    <div className="flex flex-col items-center justify-center gap-3 py-24 text-center">
      <p className="text-3xl font-semibold tracking-tight">403</p>
      <p className="text-sm text-muted-foreground">
        You don't have permission to view this page.
      </p>
      <Link to="/" className={buttonStyles({ variant: "outline" })}>
        Back to dashboard
      </Link>
    </div>
  );
}

function NotFound() {
  return (
    <div className="flex flex-col items-center justify-center gap-3 py-24 text-center">
      <p className="text-3xl font-semibold tracking-tight">404</p>
      <p className="text-sm text-muted-foreground">That page doesn't exist.</p>
      <Link to="/" className={buttonStyles({ variant: "outline" })}>
        Back to dashboard
      </Link>
    </div>
  );
}

const MANAGERS: Role[] = ["ADMIN", "FLEET_MANAGER"];
const MANAGERS_AND_FINANCE: Role[] = [...MANAGERS, "FINANCE"];

export default function App() {
  return (
    <AuthProvider>
      <Routes>
        <Route path="/login" element={<Login />} />

        {/* Reached from the invitation email — the token in the URL stands
            in for a session, so this route sits outside the layout. */}
        <Route path="/contracts/select/:token" element={<ContractSelection />} />

        <Route
          element={
            <Protected>
              <Layout />
            </Protected>
          }
        >
          <Route index element={<Dashboard />} />

          <Route path="vehicles" element={<Vehicles />} />
          <Route
            path="vehicles/new"
            element={
              <Protected roles={MANAGERS}>
                <VehicleForm />
              </Protected>
            }
          />
          <Route path="vehicles/:id" element={<VehicleDetail />} />
          <Route
            path="vehicles/:id/edit"
            element={
              <Protected roles={MANAGERS}>
                <VehicleForm />
              </Protected>
            }
          />

          <Route path="contracts" element={<Contracts />} />
          <Route
            path="contracts/new"
            element={
              <Protected roles={MANAGERS}>
                <ContractForm />
              </Protected>
            }
          />
          <Route path="contracts/:id" element={<ContractDetail />} />
          <Route
            path="contracts/:id/edit"
            element={
              <Protected roles={MANAGERS}>
                <ContractForm />
              </Protected>
            }
          />

          <Route
            path="maintenance"
            element={
              <Protected roles={MANAGERS_AND_FINANCE}>
                <Maintenance />
              </Protected>
            }
          />
          <Route
            path="maintenance/new"
            element={
              <Protected roles={MANAGERS}>
                <MaintenanceForm />
              </Protected>
            }
          />
          <Route
            path="maintenance/:id/edit"
            element={
              <Protected roles={MANAGERS}>
                <MaintenanceForm />
              </Protected>
            }
          />

          <Route
            path="drivers"
            element={
              <Protected roles={MANAGERS_AND_FINANCE}>
                <Drivers />
              </Protected>
            }
          />
          <Route
            path="drivers/new"
            element={
              <Protected roles={MANAGERS}>
                <DriverForm />
              </Protected>
            }
          />
          <Route
            path="drivers/:id/edit"
            element={
              <Protected roles={MANAGERS}>
                <DriverForm />
              </Protected>
            }
          />

          <Route
            path="users"
            element={
              <Protected roles={["ADMIN"]}>
                <Users />
              </Protected>
            }
          />
          <Route
            path="users/new"
            element={
              <Protected roles={["ADMIN"]}>
                <UserForm />
              </Protected>
            }
          />
          <Route
            path="users/:id/edit"
            element={
              <Protected roles={["ADMIN"]}>
                <UserForm />
              </Protected>
            }
          />

          <Route path="profile" element={<Profile />} />
          <Route path="*" element={<NotFound />} />
        </Route>
      </Routes>
    </AuthProvider>
  );
}
