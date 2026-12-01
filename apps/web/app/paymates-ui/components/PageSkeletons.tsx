import React from 'react';
import { ScreenId } from '../types';

const block = 'rounded-lg bg-slate-200/80 animate-pulse motion-reduce:animate-none';

const SkeletonBlock: React.FC<{ className?: string }> = ({ className = '' }) => (
  <div className={`${block} ${className}`} aria-hidden="true" />
);

const WorkspaceFrame: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <div className="min-h-screen bg-[#f8f9ff] text-[#0b1c30]" aria-busy="true" aria-label="Đang tải dữ liệu">
    <aside className="fixed left-0 top-0 hidden h-full w-72 flex-col gap-8 border-r border-slate-200/70 bg-white p-6 lg:flex">
      <div className="flex items-center gap-3">
        <SkeletonBlock className="h-9 w-9 rounded-lg" />
        <div className="flex-1 space-y-2"><SkeletonBlock className="h-4 w-28" /><SkeletonBlock className="h-2 w-20" /></div>
      </div>
      <div className="space-y-3"><SkeletonBlock className="h-10 w-full" /><SkeletonBlock className="h-10 w-full" /></div>
      <div className="mt-auto space-y-3"><SkeletonBlock className="h-10 w-full" /><SkeletonBlock className="h-10 w-full" /></div>
    </aside>
    <main className="min-h-screen lg:pl-72">
      <div className="h-16 border-b border-slate-200/70 bg-white px-4 sm:px-8 flex items-center justify-between">
        <SkeletonBlock className="h-4 w-40" />
        <SkeletonBlock className="h-9 w-28 rounded-full" />
      </div>
      {children}
    </main>
  </div>
);

const CardGrid: React.FC<{ count?: number }> = ({ count = 3 }) => (
  <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
    {Array.from({ length: count }).map((_, index) => <div key={index} className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4"><SkeletonBlock className="h-4 w-2/5" /><SkeletonBlock className="h-8 w-3/5" /><SkeletonBlock className="h-3 w-4/5" /></div>)}
  </div>
);

export const BootSkeleton: React.FC<{ screen?: ScreenId }> = ({ screen = 'overview' }) => {
  if (screen === 'activity-detail') return <ActivityDetailSkeleton />;
  if (screen === 'invoice-detail') return <InvoiceDetailSkeleton />;
  if (screen === 'groups') return <GroupsSkeleton />;
  if (screen === 'public-view') return <PublicViewSkeleton />;
  return <OverviewSkeleton />;
};

export const OverviewSkeleton: React.FC = () => (
  <WorkspaceFrame>
    <div className="mx-auto flex max-w-7xl flex-col gap-6 p-4 sm:p-8">
      <div className="space-y-3"><SkeletonBlock className="h-8 w-64" /><SkeletonBlock className="h-4 w-96 max-w-full" /></div>
      <CardGrid />
      <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-5"><SkeletonBlock className="h-5 w-48" />{Array.from({ length: 4 }).map((_, i) => <div key={i} className="flex items-center gap-4"><SkeletonBlock className="h-10 w-10 rounded-xl" /><SkeletonBlock className="h-4 flex-1" /><SkeletonBlock className="h-4 w-24" /></div>)}</div>
    </div>
  </WorkspaceFrame>
);

export const ActivityDetailSkeleton: React.FC = () => (
  <WorkspaceFrame>
    <div className="mx-auto flex max-w-7xl flex-col gap-6 p-4 sm:p-8">
      <div className="space-y-3"><SkeletonBlock className="h-8 w-80 max-w-full" /><SkeletonBlock className="h-4 w-56" /></div>
      <CardGrid count={4} />
      <div className="rounded-2xl border border-slate-200 bg-white p-5 space-y-5"><div className="flex gap-3"><SkeletonBlock className="h-10 w-28" /><SkeletonBlock className="h-10 w-28" /></div>{Array.from({ length: 5 }).map((_, i) => <div key={i} className="flex items-center gap-4 border-t border-slate-100 pt-4"><SkeletonBlock className="h-10 w-10 rounded-full" /><div className="flex-1 space-y-2"><SkeletonBlock className="h-4 w-40" /><SkeletonBlock className="h-3 w-64 max-w-full" /></div><SkeletonBlock className="h-4 w-24" /></div>)}</div>
    </div>
  </WorkspaceFrame>
);

export const InvoiceDetailSkeleton: React.FC = () => (
  <WorkspaceFrame>
    <div className="mx-auto grid max-w-6xl gap-6 p-4 sm:p-8 lg:grid-cols-[1.2fr_.8fr]">
      <div className="rounded-2xl border border-slate-200 bg-white p-6 space-y-6"><SkeletonBlock className="h-8 w-72" /><SkeletonBlock className="h-4 w-48" /><SkeletonBlock className="h-48 w-full rounded-xl" />{Array.from({ length: 4 }).map((_, i) => <div key={i} className="flex justify-between border-t border-slate-100 pt-4"><SkeletonBlock className="h-4 w-40" /><SkeletonBlock className="h-4 w-24" /></div>)}</div>
      <div className="rounded-2xl border border-slate-200 bg-white p-6 space-y-5"><SkeletonBlock className="h-5 w-40" />{Array.from({ length: 5 }).map((_, i) => <div key={i} className="flex items-center gap-3"><SkeletonBlock className="h-9 w-9 rounded-full" /><SkeletonBlock className="h-4 flex-1" /><SkeletonBlock className="h-4 w-20" /></div>)}</div>
    </div>
  </WorkspaceFrame>
);

export const GroupsSkeleton: React.FC = () => (
  <WorkspaceFrame>
    <div className="mx-auto flex max-w-7xl flex-col gap-6 p-4 sm:p-8"><div className="flex items-center justify-between gap-4"><div className="space-y-3"><SkeletonBlock className="h-8 w-48" /><SkeletonBlock className="h-4 w-72" /></div><SkeletonBlock className="h-10 w-32 rounded-xl" /></div><div className="flex gap-3"><SkeletonBlock className="h-10 w-28" /><SkeletonBlock className="h-10 w-28" /></div><CardGrid count={4} /></div>
  </WorkspaceFrame>
);

export const PublicViewSkeleton: React.FC = () => (
  <div className="min-h-screen bg-[#f8f9ff] p-4 sm:p-8" aria-busy="true" aria-label="Đang tải dữ liệu"><div className="mx-auto max-w-5xl space-y-6"><div className="flex justify-between"><SkeletonBlock className="h-10 w-36" /><SkeletonBlock className="h-10 w-24 rounded-full" /></div><div className="rounded-3xl border border-slate-200 bg-white p-6 space-y-4"><SkeletonBlock className="h-8 w-72" /><SkeletonBlock className="h-4 w-96 max-w-full" /><CardGrid count={3} /></div><div className="rounded-2xl border border-slate-200 bg-white p-6 space-y-4"><SkeletonBlock className="h-5 w-48" />{Array.from({ length: 5 }).map((_, i) => <SkeletonBlock key={i} className="h-12 w-full" />)}</div></div></div>
);

