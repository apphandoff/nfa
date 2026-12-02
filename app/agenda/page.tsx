import { Shell } from '@/components/shell/Shell';
import { loadInitialBoot } from '@/lib/boot/load-initial-boot';

export const dynamic = 'force-dynamic';

interface AgendaIndexPageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

export default async function AgendaIndexPage({
  searchParams,
}: AgendaIndexPageProps) {
  const params = await searchParams;
  const initial = await loadInitialBoot({
    searchParams: params,
    routeView: 'agenda',
  });
  return <Shell initial={initial} />;
}
