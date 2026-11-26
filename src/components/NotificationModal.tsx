import React from 'react';
import { X, CheckCircle2, AlertCircle, Info, HelpCircle } from 'lucide-react';

export interface NotificationState {
  isOpen: boolean;
  title: string;
  message: string;
  type: 'success' | 'error' | 'confirm' | 'info';
  onConfirm?: () => void;
  confirmText?: string;
  cancelText?: string;
}

interface NotificationModalProps {
  notification: NotificationState;
  onClose: () => void;
}

export const NotificationModal: React.FC<NotificationModalProps> = ({
  notification,
  onClose
}) => {
  if (!notification.isOpen) return null;

  const { title, message, type, onConfirm, confirmText = 'Confirm', cancelText = 'Cancel' } = notification;

  const getIcon = () => {
    switch (type) {
      case 'success':
        return <CheckCircle2 className="w-7 h-7 text-[#27a644]" />;
      case 'error':
        return <AlertCircle className="w-7 h-7 text-[#eb5757]" />;
      case 'confirm':
        return <HelpCircle className="w-7 h-7 text-[#d0d6e0]" />;
      default:
        return <Info className="w-7 h-7 text-[#d0d6e0]" />;
    }
  };

  const getHeaderBg = () => {
    switch (type) {
      case 'success':
        return 'bg-[#27a644]/10 border-white/[0.07]';
      case 'error':
        return 'bg-[#eb5757]/10 border-white/[0.07]';
      default:
        return 'bg-[#08090a] border-white/[0.07]';
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="panel-enter bg-[#0f1011] border border-white/[0.08] w-full max-w-sm rounded-xl overflow-hidden select-none">
        <div className={`p-5 flex flex-col items-center justify-center text-center border-b ${getHeaderBg()}`}>
          <div className="mb-2">{getIcon()}</div>
          <h3 className="text-sm font-medium text-white">{title}</h3>
        </div>

        <div className="p-5 text-center text-xs text-[#8a8f98] leading-relaxed">
          {message}
        </div>

        <div className="p-4 bg-[#08090a] border-t border-white/[0.07] flex items-center justify-center space-x-2">
          {type === 'confirm' ? (
            <>
              <button
                onClick={onClose}
                className="ui-press linear-ghost flex-1 py-2 px-3 text-xs font-medium"
              >
                {cancelText}
              </button>
              <button
                onClick={() => {
                  if (onConfirm) onConfirm();
                  onClose();
                }}
                className="ui-press linear-cta flex-1 py-2 px-3 text-xs"
              >
                {confirmText}
              </button>
            </>
          ) : (
            <button
              onClick={onClose}
              className="ui-press linear-cta w-full py-2 px-4 text-xs"
            >
              OK
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
