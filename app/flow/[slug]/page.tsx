import { Shell } from '@/components/shell/Shell';
import { loadInitialBoot } from '@/lib/boot/load-initial-boot';

export const dynamic = 'force-dynamic';

interface FlowSlugPageProps {
  params: Promise<{ slug: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

export default async function FlowSlugPage({
  params,
  searchParams,
}: FlowSlugPageProps) {
  const [{ slug }, query] = await Promise.all([params, searchParams]);
  const initial = await loadInitialBoot({
    searchParams: query,
    routeView: 'tasks',
    routeTasksTab: 'flow',
    flowSlug: slug,
  });
  return <Shell initial={initial} />;
}
