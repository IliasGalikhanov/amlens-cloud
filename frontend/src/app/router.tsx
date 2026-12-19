import { createBrowserRouter, Navigate, Outlet } from 'react-router';
import { AuthProvider } from '../features/auth/AuthProvider.tsx';
import { AccountPage } from '../features/accounts/AccountPage.tsx';
import { AccountsPage } from '../features/accounts/AccountsPage.tsx';
import { LoginPage } from '../features/auth/LoginPage.tsx';
import { QueuePage } from '../features/queue/QueuePage.tsx';
import { RuleEditPage } from '../features/rules/RuleEditPage.tsx';
import { RulesPage } from '../features/rules/RulesPage.tsx';
import { TransactionPage } from '../features/transactions/TransactionPage.tsx';
import { RequireAuth } from '../features/auth/RequireAuth.tsx';
import { Layout } from './Layout.tsx';
import { NotFound } from './NotFound.tsx';
import { RouteError } from './RouteError.tsx';

export const router = createBrowserRouter([
  {
    element: <AuthProvider><Outlet /></AuthProvider>,
    errorElement: <RouteError />,
    children: [
      { path: 'login', element: <LoginPage /> },
      {
        element: <RequireAuth><Layout /></RequireAuth>,
        children: [
          { index: true, element: <Navigate to="/overview" replace /> },
          // Charts are large: the overview loads with its own chunk.
          { path: 'overview', lazy: async () => ({ Component: (await import('../features/overview/OverviewPage.tsx')).OverviewPage }) },
          { path: 'queue/:transactionId?', element: <QueuePage /> },
          { path: 'accounts', element: <AccountsPage /> },
          { path: 'accounts/:accountId', element: <AccountPage /> },
          { path: 'transactions/:transactionId', element: <TransactionPage /> },
          { path: 'rules', element: <RulesPage /> },
          { path: 'rules/new', element: <RuleEditPage /> },
          { path: 'rules/:ruleId', element: <RuleEditPage /> },
          // The graph library is large: load it only when the screen is opened.
          { path: 'transfers', lazy: async () => ({ Component: (await import('../features/transfers/TransfersPage.tsx')).TransfersPage }) },
          { path: 'monitoring', lazy: async () => ({ Component: (await import('../features/monitoring/MonitoringPage.tsx')).MonitoringPage }) },
          { path: '*', element: <NotFound /> },
        ],
      },
    ],
  },
]);
