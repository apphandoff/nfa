import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { Shell } from '@/components/shell/Shell';
import {
  PERSONAL_OWNER_ID,
  PIN_COOKIE_NAME,
  verifyPinSessionToken,
} from '@/lib/auth/pin';
import {
  createEmptyBoardSnapshot,
  isDocumentRecord,
  toBoardRecordRow,
} from '@/lib/canvas/records-adapter';
import { buildDevPreviewData } from '@/lib/preview-data';
import { getSupabaseAdmin } from '@/lib/supabase/admin';
import {
  DEFAULT_USER_SETTINGS,
  type CanvasMeta,
  type InitialBootData,
  type Task,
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

  const nowIso = new Date().toISOString();
  let tasks: Task[] = [];
  let canvases: CanvasMeta[] = [];
  let settings: UserSettingsData = { ...DEFAULT_USER_SETTINGS };

  const supabase = getSupabaseAdmin();
  if (supabase) {
    // Parallel server boot fetch: open tasks, last 30 done, boards (no records), settings
    const [openTasksRes, doneTasksRes, boardsRes, settingsRes] = await Promise.all([
      supabase
        .from('tasks')
        .select('id, title, status, position, mode, completed_at, created_at, updated_at')
        .is('completed_at', null)
        .order('position', { ascending: true }),
      supabase
        .from('tasks')
        .select('id, title, status, position, mode, completed_at, created_at, updated_at')
        .not('completed_at', 'is', null)
        .order('completed_at', { ascending: false })
        .limit(30),
      supabase
        .from('boards')
        .select('id, name, position, created_at, updated_at')
        .order('position', { ascending: true }),
      supabase
        .from('personal_settings')
        .select('data')
        .eq('key', 'owner')
        .maybeSingle(),
    ]);

    // If `mode` column hasn't been added yet, retry tasks fetch without `mode`
    if (openTasksRes.error?.code === '42703') {
      const [fallbackOpen, fallbackDone] = await Promise.all([
        supabase
          .from('tasks')
          .select('id, title, status, position, completed_at, created_at, updated_at')
          .is('completed_at', null)
          .order('position', { ascending: true }),
        supabase
          .from('tasks')
          .select('id, title, status, position, completed_at, created_at, updated_at')
          .not('completed_at', 'is', null)
          .order('completed_at', { ascending: false })
          .limit(30),
      ]);
      tasks = [
        ...((fallbackOpen.data as Task[] | null) ?? []),
        ...((fallbackDone.data as Task[] | null) ?? []),
      ].map((t) => ({ ...t, mode: null }));
    } else if (!openTasksRes.error) {
      tasks = [
        ...((openTasksRes.data as Task[] | null) ?? []),
        ...((doneTasksRes.data as Task[] | null) ?? []),
      ];
    }

    if (!boardsRes.error) {
      canvases = (boardsRes.data as CanvasMeta[] | null) ?? [];

      if (canvases.length === 0) {
        const emptySnap = createEmptyBoardSnapshot();
        const { data: createdBoard } = await supabase
          .from('boards')
          .insert({
            name: 'this week',
            position: 1000,
            schema: emptySnap.schema,
          })
          .select('id, name, position, created_at, updated_at')
          .single();

        if (createdBoard) {
          canvases = [createdBoard as CanvasMeta];
          const rows = Object.values(emptySnap.store)
            .filter(isDocumentRecord)
            .map((rec) => toBoardRecordRow(createdBoard.id as string, rec));
          if (rows.length > 0) {
            await supabase
              .from('board_records')
              .upsert(rows, { onConflict: 'board_id,record_id' });
          }
        }
      }
    }

    if (settingsRes.data?.data && typeof settingsRes.data.data === 'object') {
      settings = {
        ...settings,
        ...(settingsRes.data.data as Partial<UserSettingsData>),
      };
    } else if (!settingsRes.error) {
      settings = {
        ...settings,
        lastCanvasId: canvases[0]?.id ?? null,
      };
      await supabase.from('personal_settings').upsert({
        key: 'owner',
        data: settings,
      });
    }
  }

  // Always guarantee at least one board (`this week`) so the Agenda view is immediately usable
  if (canvases.length === 0) {
    canvases = [
      {
        id: '00000000-0000-4000-8000-000000000101',
        name: 'this week',
        position: 1000,
        created_at: nowIso,
        updated_at: nowIso,
      },
    ];
  }

  if (!settings.lastCanvasId) {
    settings = {
      ...settings,
      lastCanvasId: canvases[0]?.id ?? null,
    };
  }

  const initial: InitialBootData = {
    userId: PERSONAL_OWNER_ID,
    tasks,
    canvases,
    settings,
  };

  return <Shell initial={initial} />;
}
