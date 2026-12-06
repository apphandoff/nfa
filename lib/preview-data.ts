import { DEFAULT_USER_SETTINGS, type InitialBootData } from '@/lib/types';

export function buildDevPreviewData(mode: 'empty' | 'seeded'): InitialBootData {
  const now = '2026-12-01T08:00:00.000Z';

  if (mode === 'empty') {
    return {
      userId: 'dev-preview-user',
      previewMode: 'empty',
      tasks: [],
      canvases: [
        {
          id: '00000000-0000-4000-8000-000000000101',
          name: 'this week',
          position: 1000,
          created_at: now,
          updated_at: now,
        },
      ],
      settings: {
        ...DEFAULT_USER_SETTINGS,
        lastCanvasId: '00000000-0000-4000-8000-000000000101',
      },
    };
  }

  return {
    userId: 'dev-preview-user',
    previewMode: 'seeded',
    tasks: [
      // now (2) -> first becomes Hero, second stays in NOW section
      {
        id: '00000000-0000-4000-8000-000000000001',
        title: 'Finalize onboarding setup script',
        status: 'now',
        position: 1000,
        mode: 'working',
        completed_at: null,
        created_at: now,
        updated_at: now,
      },
      {
        id: '00000000-0000-4000-8000-000000000002',
        title: 'Review release checklist before shipping',
        status: 'now',
        position: 2000,
        mode: null,
        completed_at: null,
        created_at: now,
        updated_at: now,
      },
      // next (4)
      {
        id: '00000000-0000-4000-8000-000000000003',
        title: 'Review Q1 design architecture notes',
        status: 'next',
        position: 1000,
        mode: 'thinking',
        completed_at: null,
        created_at: now,
        updated_at: now,
      },
      {
        id: '00000000-0000-4000-8000-000000000004',
        title: 'Book dentist appointment for Thursday',
        status: 'next',
        position: 2000,
        completed_at: null,
        created_at: now,
        updated_at: now,
      },
      {
        id: '00000000-0000-4000-8000-000000000005',
        title: 'Draft release changelog for v2.4',
        status: 'next',
        position: 3000,
        completed_at: null,
        created_at: now,
        updated_at: now,
      },
      {
        id: '00000000-0000-4000-8000-000000000006',
        title: 'Order replacement espresso gasket',
        status: 'next',
        position: 4000,
        completed_at: null,
        created_at: now,
        updated_at: now,
      },
      // later (3)
      {
        id: '00000000-0000-4000-8000-000000000007',
        title: 'Archive old tax receipts from 2024',
        status: 'later',
        position: 1000,
        completed_at: null,
        created_at: now,
        updated_at: now,
      },
      {
        id: '00000000-0000-4000-8000-000000000008',
        title: 'Clean studio desk cable tray',
        status: 'later',
        position: 2000,
        completed_at: null,
        created_at: now,
        updated_at: now,
      },
      {
        id: '00000000-0000-4000-8000-000000000009',
        title: 'Sort Kyoto film scans into folders',
        status: 'later',
        position: 3000,
        completed_at: null,
        created_at: now,
        updated_at: now,
      },
      // waiting (3) -> total 12 open tasks across all 4 statuses
      {
        id: '00000000-0000-4000-8000-000000000010',
        title: 'Signed NDA back from studio legal',
        status: 'waiting',
        position: 1000,
        completed_at: null,
        created_at: now,
        updated_at: now,
      },
      {
        id: '00000000-0000-4000-8000-000000000011',
        title: 'Hosting confirmation from provider',
        status: 'waiting',
        position: 2000,
        completed_at: null,
        created_at: now,
        updated_at: now,
      },
      {
        id: '00000000-0000-4000-8000-000000000012',
        title: 'Parcel delivery for monitor arm',
        status: 'waiting',
        position: 3000,
        completed_at: null,
        created_at: now,
        updated_at: now,
      },
      // done (4) for done tray
      {
        id: '00000000-0000-4000-8000-000000000021',
        title: 'Renew domain before Friday',
        status: 'now',
        position: 500,
        completed_at: '2026-12-01T07:30:00.000Z',
        created_at: now,
        updated_at: now,
      },
      {
        id: '00000000-0000-4000-8000-000000000022',
        title: 'Send print specs to binder',
        status: 'next',
        position: 500,
        completed_at: '2026-12-01T06:45:00.000Z',
        created_at: now,
        updated_at: now,
      },
      {
        id: '00000000-0000-4000-8000-000000000023',
        title: 'Pay quarterly studio rent',
        status: 'next',
        position: 750,
        completed_at: '2026-11-30T19:00:00.000Z',
        created_at: now,
        updated_at: now,
      },
      {
        id: '00000000-0000-4000-8000-000000000024',
        title: 'Back up local Postgres dump',
        status: 'later',
        position: 500,
        completed_at: '2026-11-30T14:20:00.000Z',
        created_at: now,
        updated_at: now,
      },
    ],
    canvases: [
      {
        id: '00000000-0000-4000-8000-000000000101',
        name: 'this week',
        position: 1000,
        created_at: now,
        updated_at: now,
      },
      {
        id: '00000000-0000-4000-8000-000000000102',
        name: 'shipping plan',
        position: 2000,
        created_at: now,
        updated_at: now,
      },
      {
        id: '00000000-0000-4000-8000-000000000103',
        name: 'december map',
        position: 3000,
        created_at: now,
        updated_at: now,
      },
    ],
    settings: {
      ...DEFAULT_USER_SETTINGS,
      lastCanvasId: '00000000-0000-4000-8000-000000000101',
    },
  };
}
