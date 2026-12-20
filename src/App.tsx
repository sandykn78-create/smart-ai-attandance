import { Suspense, lazy } from 'react';
import { AuthProvider, useAuth } from './context/AuthContext';
import { LoginView } from './components/LoginView';
import { ThemeProvider } from './context/ThemeContext';

const AdminPortal = lazy(() =>
  import('./portals/AdminPortal').then((m) => ({ default: m.AdminPortal }))
);
const TeacherPortal = lazy(() =>
  import('./portals/TeacherPortal').then((m) => ({ default: m.TeacherPortal }))
);
const StudentPortal = lazy(() =>
  import('./portals/StudentPortal').then((m) => ({ default: m.StudentPortal }))
);

function PortalLoadingFallback() {
  return (
    <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
      <div className="flex flex-col items-center gap-3 text-slate-600">
        <div className="w-8 h-8 border-2 border-blue-600 border-t-transparent rounded-full animate-spin" />
        <p className="text-sm font-medium">Loading portal workspace...</p>
      </div>
    </div>
  );
}

function PortalRouter() {
  const { user, token } = useAuth();

  if (!token || !user) {
    return <LoginView />;
  }

  return (
    <Suspense fallback={<PortalLoadingFallback />}>
      {user.role === 'ADMIN' ? (
        <AdminPortal />
      ) : user.role === 'TEACHER' ? (
        <TeacherPortal />
      ) : (
        <StudentPortal />
      )}
    </Suspense>
  );
}

export default function App() {
  return (
    <ThemeProvider>
      <AuthProvider>
        <PortalRouter />
      </AuthProvider>
    </ThemeProvider>
  );
}
