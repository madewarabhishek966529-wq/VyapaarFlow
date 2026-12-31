import React from 'react';
import { Modal } from './Modal';
import { useLanguage } from '../i18n/LanguageContext';

interface ConfirmModalProps {
  open: boolean;
  title: string;
  description: string;
  confirmLabel?: string;
  destructive?: boolean;
  isLoading?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export const ConfirmModal: React.FC<ConfirmModalProps> = ({
  open,
  title,
  description,
  confirmLabel,
  destructive = false,
  isLoading = false,
  onConfirm,
  onCancel
}) => {
  const { t } = useLanguage();
  return (
    <Modal open={open} onClose={onCancel} title={title} maxWidth="max-w-md">
      <div className="space-y-5">
        <p className="text-sm text-ink-secondary leading-relaxed">{description}</p>
        <div className="flex justify-end gap-2 pt-2 border-t border-khata-rule">
          <button type="button" onClick={onCancel} className="btn-secondary" disabled={isLoading}>
            {t('common.cancel')}
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={isLoading}
            className={
              destructive
                ? 'btn-primary bg-vermilion hover:bg-[#991B1B]'
                : 'btn-primary'
            }
          >
            {confirmLabel || t('common.save')}
          </button>
        </div>
      </div>
    </Modal>
  );
};
