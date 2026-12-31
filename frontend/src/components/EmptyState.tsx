import React from 'react';

interface EmptyStateProps {
  title: string;
  description: string;
  actionLabel?: string;
  onAction?: () => void;
}

export const EmptyState: React.FC<EmptyStateProps> = ({
  title,
  description,
  actionLabel,
  onAction
}) => (
  <div className="py-10 px-6 text-center space-y-2.5">
    <div className="text-sm font-medium text-ink-primary">{title}</div>
    <p className="text-xs text-ink-muted max-w-sm mx-auto">{description}</p>
    {actionLabel && onAction && (
      <div className="pt-1">
        <button type="button" onClick={onAction} className="btn-primary h-9 px-4 text-xs">
          {actionLabel}
        </button>
      </div>
    )}
  </div>
);
