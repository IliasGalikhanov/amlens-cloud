import { createBrowserRouter, Navigate } from 'react-router';
import { Layout } from './Layout.tsx';
import { NotFound } from './NotFound.tsx';
import { Placeholder } from './Placeholder.tsx';

export const router = createBrowserRouter([
  {
    element: <Layout />,
    children: [
      { index: true, element: <Navigate to="/queue" replace /> },
      { path: 'queue/:transactionId?', element: <Placeholder title="Очередь на проверку" /> },
      { path: 'accounts', element: <Placeholder title="Счета" /> },
      { path: 'rules', element: <Placeholder title="Правила скоринга" /> },
      { path: 'transfers', element: <Placeholder title="Схема переводов" /> },
      { path: '*', element: <NotFound /> },
    ],
  },
]);
