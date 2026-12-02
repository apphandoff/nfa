import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { Shell } from '@/components/shell/Shell';
import {
  PERSONAL_OWNER_ID,
  PIN_COOKIE_NAME,
  verifyPinSessionToken,
} from '@/lib/auth/pin';
import { buildDevPreviewData } from '@/lib/preview-data';
import { fetchBootDataFromSupabase } from '@/lib/supabase/server-cache';
import {
  CACHE_READY_COOKIE_NAME,
  parsePrefsCookieValue,
  PREFS_COOKIE_NAME,
} from '@/lib/sync/local-cache';
import {
  DEFAULT_USER_SETTINGS,
  type InitialBootData,
  type UserSettingsData,
} from '@/lib/types';

export const dynamic = 'force-dynamic';

interface HomePageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

export default async function HomePage({ searchParams }: HomePageProps) {
  const params = await searchParams;
  const previewParam =
    typeof params.preview === 'string' ? params.preview : undefined;

  // Strictly development-only preview harness for Playwright visual QA (never active in production)
  if (
    process.env.NODE_ENV === 'development' &&
    (previewParam === 'empty' || previewParam === 'seeded')
  ) {
    return <Shell initial={buildDevPreviewData(previewParam)} />;
  }

  const cookieStore = await cookies();
  const pinToken = cookieStore.get(PIN_COOKIE_NAME)?.value;
  const authed = await verifyPinSessionToken(pinToken);

  if (!authed) {
    redirect('/login');
  }

  const forceSync = params.sync === '1';
  const prefsFromCookie = parsePrefsCookieValue(
    cookieStore.get(PREFS_COOKIE_NAME)?.value
  );
  const hasClientCache =
    cookieStore.get(CACHE_READY_COOKIE_NAME)?.value === '1';

  // Zero-egress fast path: when this browser already cached tasks/canvases/settings locally,
  // skip all Supabase SSR queries completely and hydrate instantaneously from localStorage + IDB.
  if (hasClientCache && !forceSync) {
    const cookieSettings: UserSettingsData = {
      ...DEFAULT_USER_SETTINGS,
      ...prefsFromCookie,
    };

    const initial: InitialBootData = {
      userId: PERSONAL_OWNER_ID,
      tasks: [],
      canvases: [],
      settings: cookieSettings,
      bootFromLocalCache: true,
    };

    return <Shell initial={initial} />;
  }

  // Cold device or explicit `?sync=1`: fetch once via server-cached Supabase loader
  const remote = await fetchBootDataFromSupabase({ bypassCache: forceSync });
  const mergedSettings: UserSettingsData = {
    ...remote.settings,
    ...prefsFromCookie,
  };

  const initial: InitialBootData = {
    userId: PERSONAL_OWNER_ID,
    tasks: remote.tasks,
    canvases: remote.canvases,
    settings: mergedSettings,
    bootFromLocalCache: false,
  };

  return <Shell initial={initial} />;
}
