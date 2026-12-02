import { Shell } from '@/components/shell/Shell';
import { loadInitialBoot } from '@/lib/boot/load-initial-boot';

export const dynamic = 'force-dynamic';

interface HomePageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

export default async function HomePage({ searchParams }: HomePageProps) {
  const params = await searchParams;
  const initial = await loadInitialBoot({
    searchParams: params,
    routeView: 'tasks',
    routeTasksTab: 'todo',
  });
  return <Shell initial={initial} />;
}
