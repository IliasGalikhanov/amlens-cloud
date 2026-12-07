import { PageHeader } from '../shared/ui/PageHeader.tsx';
import { EmptyState } from '../shared/ui/Notice.tsx';

/** Stand-in for a screen that is not built yet. */
export function Placeholder({ title }: { title: string }) {
  return (
    <>
      <PageHeader title={title} />
      <EmptyState title="Экран в разработке" />
    </>
  );
}
