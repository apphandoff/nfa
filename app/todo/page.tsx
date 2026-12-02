import { Shell } from '@/components/shell/Shell';
import { loadInitialBoot } from '@/lib/boot/load-initial-boot';

export const dynamic = 'force-dynamic';

interface TodoPageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

export default async function TodoPage({ searchParams }: TodoPageProps) {
  const params = await searchParams;
  const initial = await loadInitialBoot({
    searchParams: params,
    routeView: 'tasks',
    routeTasksTab: 'todo',
  });
  return <Shell initial={initial} />;
}
