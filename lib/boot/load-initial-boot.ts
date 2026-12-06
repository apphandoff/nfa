import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { getAuthenticatedOwner } from '@/lib/auth/owner';
import { checkDatabaseHealth } from '@/lib/db/health';
import { buildDevPreviewData } from '@/lib/preview-data';
import { findCanvasBySlug } from '@/lib/slug';
import { fetchBootDataFromSupabase } from '@/lib/supabase/server-cache';
import {
  CACHE_READY_COOKIE_NAME,
  parsePrefsCookieValue,
  PREFS_COOKIE_NAME,
} from '@/lib/sync/local-cache';
import {
  DEFAULT_USER_SETTINGS,
  type InitialBootData,
  type TasksSubView,
  type UserSettingsData,
  type ViewMode,
} from '@/lib/types';

export interface RouteBootOptions {
  searchParams: Record<string, string | string[] | undefined>;
  routeView: ViewMode;
  routeTasksTab?: TasksSubView;
  canvasSlug?: string;
  flowSlug?: string;
}

export async function loadInitialBoot({
  searchParams,
  routeView,
  routeTasksTab = 'todo',
  canvasSlug,
  flowSlug,
}: RouteBootOptions): Promise<InitialBootData> {
  const previewParam =
    typeof searchParams.preview === 'string' ? searchParams.preview : undefined;

  // Strictly development-only preview harness for Playwright visual QA (never active in production)
  if (
    process.env.NODE_ENV === 'development' &&
    (previewParam === 'empty' || previewParam === 'seeded')
  ) {
    const base = buildDevPreviewData(previewParam);
    const matchedCanvas = canvasSlug
      ? findCanvasBySlug(canvasSlug, base.canvases)
      : null;

    return {
      ...base,
      settings: {
        ...base.settings,
        lastView: routeView,
        lastCanvasId: matchedCanvas?.id ?? base.settings.lastCanvasId,
      },
      initialRouteView: routeView,
      initialTasksTab: routeTasksTab,
      initialCanvasSlug: canvasSlug,
      initialFlowSlug: flowSlug,
    };
  }

  // Check database readiness / schema version first so upgrades & first-run land cleanly in /onboarding
  const health = await checkDatabaseHealth();
  if (!health.ready || !health.onboardingCompleted) {
    redirect('/onboarding');
  }

  const ownerAuth = await getAuthenticatedOwner();
  if (!ownerAuth.ok) {
    if (ownerAuth.reason === 'not_owner') {
      redirect('/login?error=not_owner');
    }
    redirect('/login');
  }

  const cookieStore = await cookies();
  const forceSync = searchParams.sync === '1';
  const prefsFromCookie = parsePrefsCookieValue(
    cookieStore.get(PREFS_COOKIE_NAME)?.value
  );
  const hasClientCache =
    cookieStore.get(CACHE_READY_COOKIE_NAME)?.value === '1';

  // Zero-egress fast path: client already holds fresh local cache
  if (hasClientCache && !forceSync) {
    const cookieSettings: UserSettingsData = {
      ...DEFAULT_USER_SETTINGS,
      ...prefsFromCookie,
      lastView: routeView,
    };

    return {
      userId: ownerAuth.user.id,
      tasks: [],
      canvases: [],
      settings: cookieSettings,
      bootFromLocalCache: true,
      initialRouteView: routeView,
      initialTasksTab: routeTasksTab,
      initialCanvasSlug: canvasSlug,
      initialFlowSlug: flowSlug,
    };
  }

  // Cold device or explicit `?sync=1`: fetch once via server-cached Supabase loader
  const remote = await fetchBootDataFromSupabase({ bypassCache: forceSync });
  const matchedCanvas = canvasSlug
    ? findCanvasBySlug(canvasSlug, remote.canvases)
    : null;

  const mergedSettings: UserSettingsData = {
    ...remote.settings,
    ...prefsFromCookie,
    lastView: routeView,
    lastCanvasId:
      matchedCanvas?.id ??
      prefsFromCookie.lastCanvasId ??
      remote.settings.lastCanvasId,
  };

  return {
    userId: ownerAuth.user.id,
    tasks: remote.tasks,
    canvases: remote.canvases,
    settings: mergedSettings,
    bootFromLocalCache: false,
    initialRouteView: routeView,
    initialTasksTab: routeTasksTab,
    initialCanvasSlug: canvasSlug,
    initialFlowSlug: flowSlug,
  };
}
