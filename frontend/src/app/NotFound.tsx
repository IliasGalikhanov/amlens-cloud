import { Link } from 'react-router';
import { EmptyState } from '../shared/ui/Notice.tsx';

export function NotFound() {
  return (
    <EmptyState title="Такой страницы нет">
      <Link to="/queue">Открыть очередь на проверку</Link>
    </EmptyState>
  );
}
