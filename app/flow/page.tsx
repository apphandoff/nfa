import { Shell } from '@/components/shell/Shell';
import { loadInitialBoot } from '@/lib/boot/load-initial-boot';

export const dynamic = 'force-dynamic';

interface FlowPageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

export default async function FlowPage({ searchParams }: FlowPageProps) {
  const params = await searchParams;
  const initial = await loadInitialBoot({
    searchParams: params,
    routeView: 'tasks',
    routeTasksTab: 'flow',
  });
  return <Shell initial={initial} />;
}
