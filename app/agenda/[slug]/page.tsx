import { Shell } from '@/components/shell/Shell';
import { loadInitialBoot } from '@/lib/boot/load-initial-boot';

export const dynamic = 'force-dynamic';

interface AgendaSlugPageProps {
  params: Promise<{ slug: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

export default async function AgendaSlugPage({
  params,
  searchParams,
}: AgendaSlugPageProps) {
  const [{ slug }, query] = await Promise.all([params, searchParams]);
  const initial = await loadInitialBoot({
    searchParams: query,
    routeView: 'agenda',
    canvasSlug: slug,
  });
  return <Shell initial={initial} />;
}
