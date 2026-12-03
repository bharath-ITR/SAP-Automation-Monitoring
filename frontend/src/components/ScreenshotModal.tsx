import React from 'react';
import { X, Download } from 'lucide-react';
import { getAuthMediaUrl } from '../services/api';

interface ScreenshotModalProps {
  screenshotId: string | null;
  label?: string;
  onClose: () => void;
}

export const ScreenshotModal: React.FC<ScreenshotModalProps> = ({ screenshotId, label, onClose }) => {
  if (!screenshotId) return null;

  const viewUrl = getAuthMediaUrl(`/screenshots/${screenshotId}`);
  const downloadUrl = getAuthMediaUrl(`/screenshots/${screenshotId}`, true);

  return (
    <div className="animate-backdrop-in fixed inset-0 z-50 flex items-center justify-center bg-stone-950/80 backdrop-blur-sm p-4" onClick={onClose}>
      <div
        className="animate-page-enter relative max-w-6xl w-full bg-white dark:bg-[#161618] rounded-2xl border border-stone-200 dark:border-stone-800 overflow-hidden shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-stone-200 dark:border-stone-800">
          <h3 className="text-sm font-semibold text-stone-900 dark:text-white truncate">{label || 'SAP Screenshot'}</h3>
          <div className="flex items-center gap-2">
            <a
              href={downloadUrl}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-[#f05a28] hover:bg-[#dc4516] text-white text-xs font-semibold transition-colors"
            >
              <Download className="w-3.5 h-3.5" />
              Download PNG
            </a>
            <button
              onClick={onClose}
              className="p-1.5 rounded-xl text-stone-400 hover:text-stone-900 dark:hover:text-white hover:bg-stone-100 dark:hover:bg-stone-800 transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
        <div className="p-4 max-h-[82vh] overflow-auto flex justify-center bg-stone-100 dark:bg-[#0e0e10]">
          <img src={viewUrl} alt={label || 'SAP Screen'} className="max-w-full rounded-xl border border-stone-200 dark:border-stone-800 shadow-sm" />
        </div>
      </div>
    </div>
  );
};
