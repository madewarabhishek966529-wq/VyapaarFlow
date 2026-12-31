import React from 'react';

export const DashboardSkeleton: React.FC = () => (
  <div className="space-y-6" aria-busy="true" aria-label="Loading dashboard">
    <div className="space-y-2">
      <div className="h-8 w-56 rounded-lg bg-khata-raised" />
      <div className="h-4 w-80 max-w-full rounded bg-khata-raised/80" />
    </div>
    <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
      {[0, 1, 2, 3].map((i) => (
        <div key={i} className="khata-card p-5 space-y-3 h-[118px]">
          <div className="h-3.5 w-24 rounded bg-khata-raised" />
          <div className="h-7 w-32 rounded bg-khata-raised" />
          <div className="h-3 w-20 rounded bg-khata-raised/70" />
        </div>
      ))}
    </div>
    <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
      <div className="khata-card p-6 xl:col-span-2 h-[380px] flex flex-col justify-between">
        <div className="h-5 w-48 rounded bg-khata-raised" />
        <div className="h-[280px] rounded-xl bg-khata-raised/60" />
      </div>
      <div className="khata-card p-6 h-[380px] space-y-4">
        <div className="h-5 w-36 rounded bg-khata-raised" />
        {[0, 1, 2, 3, 4].map((i) => (
          <div key={i} className="h-11 rounded-lg bg-khata-raised/60" />
        ))}
      </div>
    </div>
  </div>
);

export const TableSkeleton: React.FC<{ rows?: number }> = ({ rows = 6 }) => (
  <div className="khata-card overflow-hidden" aria-busy="true">
    <div className="h-11 bg-khata-raised/60 border-b border-khata-rule" />
    <div className="divide-y divide-khata-rule">
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="px-5 py-4 flex items-center justify-between gap-4">
          <div className="space-y-1.5 flex-1">
            <div className="h-4 w-48 max-w-[70%] rounded bg-khata-raised" />
            <div className="h-3 w-32 rounded bg-khata-raised/70" />
          </div>
          <div className="h-6 w-20 rounded bg-khata-raised" />
          <div className="h-8 w-24 rounded-lg bg-khata-raised/80" />
        </div>
      ))}
    </div>
  </div>
);

export const CardListSkeleton: React.FC<{ count?: number }> = ({ count = 4 }) => (
  <div className="space-y-3" aria-busy="true">
    {Array.from({ length: count }).map((_, i) => (
      <div key={i} className="khata-card p-4 space-y-3">
        <div className="flex justify-between gap-3">
          <div className="space-y-1.5 flex-1">
            <div className="h-4 w-40 rounded bg-khata-raised" />
            <div className="h-3 w-28 rounded bg-khata-raised/70" />
          </div>
          <div className="h-6 w-16 rounded bg-khata-raised" />
        </div>
        <div className="h-9 rounded-lg bg-khata-raised/60" />
      </div>
    ))}
  </div>
);

export const ErrorBanner: React.FC<{ message: string; onRetry?: () => void }> = ({
  message,
  onRetry
}) => (
  <div
    role="alert"
    className="px-4 py-3 rounded-xl bg-vermilion-soft border border-vermilion/25 text-vermilion text-sm flex flex-wrap items-center justify-between gap-3"
  >
    <span>{message}</span>
    {onRetry && (
      <button type="button" onClick={onRetry} className="btn-secondary h-8 px-3 text-xs">
        Retry
      </button>
    )}
  </div>
);
