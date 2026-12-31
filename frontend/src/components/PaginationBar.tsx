import React from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import type { PaginationMeta } from '@vyapaarflow/shared';

interface PaginationBarProps {
  pagination?: PaginationMeta;
  onPageChange: (page: number) => void;
}

export const PaginationBar: React.FC<PaginationBarProps> = ({ pagination, onPageChange }) => {
  if (!pagination || pagination.totalPages <= 1) return null;

  return (
    <div className="px-4 py-3 border-t border-khata-rule bg-khata-card flex flex-wrap items-center justify-between gap-3 text-xs text-ink-secondary">
      <span className="num">
        Page {pagination.page} of {pagination.totalPages} · {pagination.total} records
      </span>
      <div className="inline-flex items-center gap-1.5">
        <button
          type="button"
          disabled={pagination.page <= 1}
          onClick={() => onPageChange(pagination.page - 1)}
          className="btn-secondary h-8 px-2.5 text-xs"
        >
          <ChevronLeft className="w-3.5 h-3.5" strokeWidth={1.5} />
          <span>Prev</span>
        </button>
        <button
          type="button"
          disabled={pagination.page >= pagination.totalPages}
          onClick={() => onPageChange(pagination.page + 1)}
          className="btn-secondary h-8 px-2.5 text-xs"
        >
          <span>Next</span>
          <ChevronRight className="w-3.5 h-3.5" strokeWidth={1.5} />
        </button>
      </div>
    </div>
  );
};
