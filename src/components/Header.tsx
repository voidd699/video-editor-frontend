import React from 'react';
import { Film, Save, FolderOpen, Undo2, Redo2, Download, HelpCircle, Plus, CheckCircle2 } from 'lucide-react';

interface HeaderProps {
  projectName: string;
  onProjectNameChange: (name: string) => void;
  onSaveProject: () => void;
  onOpenProjectManager: () => void;
  onNewProject: () => void;
  onUndo: () => void;
  onRedo: () => void;
  canUndo: boolean;
  canRedo: boolean;
  onOpenExport: () => void;
  onOpenShortcuts: () => void;
  isSaving?: boolean;
  autoSaveTime?: string | null;
}

export const Header: React.FC<HeaderProps> = ({
  projectName,
  onProjectNameChange,
  onSaveProject,
  onOpenProjectManager,
  onNewProject,
  onUndo,
  onRedo,
  canUndo,
  canRedo,
  onOpenExport,
  onOpenShortcuts,
  isSaving = false,
  autoSaveTime = null
}) => {
  return (
    <header className="h-14 bg-[#08090a] border-b border-white/[0.07] px-5 flex items-center justify-between z-20 select-none">
      <div className="flex items-center space-x-3.5">
        <div className="flex items-center space-x-2.5 text-white font-medium text-sm tracking-[-0.012em]">
          <Film className="w-4 h-4 text-white/90" />
          <span>CineCraft</span>
          <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-white/[0.06] text-[#8a8f98]">
            PRO
          </span>
        </div>

        <div className="h-4 w-px bg-white/[0.08]" />

        <div className="flex items-center space-x-2.5">
          <input
            type="text"
            value={projectName}
            onChange={(e) => onProjectNameChange(e.target.value)}
            className="bg-transparent text-[13px] font-normal text-[#d0d6e0] px-2.5 py-1.5 rounded-md border border-transparent hover:bg-white/[0.04] focus:bg-[#0f1011] focus:border-white/[0.14] focus:outline-none transition-colors w-48"
            placeholder="Project Title..."
          />

          {autoSaveTime && (
            <span className="text-[11px] font-mono text-[#8a8f98] bg-white/[0.04] px-2 py-0.5 rounded flex items-center gap-1.5">
              <CheckCircle2 className="w-3 h-3 text-[#27a644]" /> Saved
            </span>
          )}
        </div>
      </div>

      <div className="flex items-center space-x-1 bg-[#0f1011] p-1 rounded-md border border-white/[0.07]">
        <button
          onClick={onUndo}
          disabled={!canUndo}
          title="Undo (Ctrl+Z)"
          className="ui-press p-1.5 rounded text-[#8a8f98] hover:text-[#d0d6e0] hover:bg-white/[0.05] disabled:opacity-30 disabled:hover:bg-transparent"
        >
          <Undo2 className="w-3.5 h-3.5" />
        </button>
        <button
          onClick={onRedo}
          disabled={!canRedo}
          title="Redo (Ctrl+Y)"
          className="ui-press p-1.5 rounded text-[#8a8f98] hover:text-[#d0d6e0] hover:bg-white/[0.05] disabled:opacity-30 disabled:hover:bg-transparent"
        >
          <Redo2 className="w-3.5 h-3.5" />
        </button>
      </div>

      <div className="flex items-center space-x-2.5">
        <button
          onClick={onOpenShortcuts}
          title="Keyboard Shortcuts"
          className="ui-press p-2 text-[#8a8f98] hover:text-[#d0d6e0] hover:bg-white/[0.05] rounded-md"
        >
          <HelpCircle className="w-4 h-4" />
        </button>

        <button
          onClick={onNewProject}
          className="ui-press flex items-center space-x-1.5 px-3 py-1.5 text-[13px] font-normal text-[#d0d6e0] hover:text-white hover:bg-white/[0.05] rounded-md border border-white/[0.08]"
        >
          <Plus className="w-3.5 h-3.5 text-[#8a8f98]" />
          <span>New</span>
        </button>

        <button
          onClick={onOpenProjectManager}
          className="ui-press flex items-center space-x-1.5 px-3 py-1.5 text-[13px] font-normal text-[#d0d6e0] hover:text-white hover:bg-white/[0.05] rounded-md border border-white/[0.08]"
        >
          <FolderOpen className="w-3.5 h-3.5 text-[#8a8f98]" />
          <span>Projects</span>
        </button>

        <button
          onClick={onSaveProject}
          disabled={isSaving}
          className="ui-press flex items-center space-x-1.5 px-3 py-1.5 text-[13px] font-normal text-[#d0d6e0] hover:text-white hover:bg-white/[0.05] rounded-md border border-white/[0.08] disabled:opacity-50"
        >
          <Save className="w-3.5 h-3.5 text-[#8a8f98]" />
          <span>{isSaving ? 'Saving...' : 'Save'}</span>
        </button>

        <button
          onClick={onOpenExport}
          className="ui-press flex items-center space-x-1.5 px-4 py-1.5 text-[13px] font-medium bg-[#e4f222] hover:bg-[#d7e51c] text-[#08090a] rounded-md"
        >
          <Download className="w-3.5 h-3.5" />
          <span>Export</span>
        </button>
      </div>
    </header>
  );
};
