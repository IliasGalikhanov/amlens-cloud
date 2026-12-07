import { createBrowserRouter, Navigate, Outlet } from 'react-router';
import { AuthProvider } from '../features/auth/AuthProvider.tsx';
import { LoginPage } from '../features/auth/LoginPage.tsx';
import { RequireAuth } from '../features/auth/RequireAuth.tsx';
import { Layout } from './Layout.tsx';
import { NotFound } from './NotFound.tsx';
import { Placeholder } from './Placeholder.tsx';

export const router = createBrowserRouter([
  {
    element: <AuthProvider><Outlet /></AuthProvider>,
    children: [
      { path: 'login', element: <LoginPage /> },
      {
        element: <RequireAuth><Layout /></RequireAuth>,
        children: [
          { index: true, element: <Navigate to="/queue" replace /> },
          { path: 'queue/:transactionId?', element: <Placeholder title="Очередь на проверку" /> },
          { path: 'accounts', element: <Placeholder title="Счета" /> },
          { path: 'rules', element: <Placeholder title="Правила скоринга" /> },
          { path: 'transfers', element: <Placeholder title="Схема переводов" /> },
          { path: '*', element: <NotFound /> },
        ],
      },
    ],
  },
]);
