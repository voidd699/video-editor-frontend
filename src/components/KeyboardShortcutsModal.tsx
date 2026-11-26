import React from 'react';
import { X, Command } from 'lucide-react';

interface KeyboardShortcutsModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const KeyboardShortcutsModal: React.FC<KeyboardShortcutsModalProps> = ({
  isOpen,
  onClose
}) => {
  if (!isOpen) return null;

  const shortcuts = [
    { key: 'Space', desc: 'Play / Pause Video Preview' },
    { key: 'S', desc: 'Split Selected Clip at Playhead' },
    { key: 'Del / Backspace', desc: 'Delete Selected Clip or Text Caption' },
    { key: 'Ctrl + Z', desc: 'Undo Last Action' },
    { key: 'Ctrl + Y', desc: 'Redo Action' },
    { key: '+ / -', desc: 'Zoom Timeline Ruler In / Out' }
  ];

  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="panel-enter bg-[#0f1011] border border-white/[0.08] w-full max-w-md rounded-xl overflow-hidden select-none">
        <div className="px-5 py-4 border-b border-white/[0.07] bg-[#08090a] flex items-center justify-between">
          <div className="flex items-center space-x-2 text-white font-medium text-sm">
            <Command className="w-4 h-4 text-[#8a8f98]" />
            <span>Keyboard Shortcuts</span>
          </div>
          <button
            onClick={onClose}
            className="ui-press p-1.5 rounded-md text-[#8a8f98] hover:text-white hover:bg-white/[0.05]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 space-y-2">
          {shortcuts.map((s, i) => (
            <div
              key={i}
              className="flex items-center justify-between px-3 py-2.5 bg-[#08090a]/60 rounded-md border border-white/[0.07] text-xs"
            >
              <span className="text-[#d0d6e0] font-normal">{s.desc}</span>
              <kbd className="bg-[#161718] border border-white/[0.1] text-[#d0d6e0] px-2 py-0.5 rounded font-mono text-[11px]">
                {s.key}
              </kbd>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
