import React, { useState, useEffect } from 'react';
import { X, FolderOpen, Trash2, Clock, Calendar, AlertCircle } from 'lucide-react';
import { ProjectRecord } from '../types';
import { api } from '../services/api';

interface ProjectManagerModalProps {
  isOpen: boolean;
  onClose: () => void;
  onLoadProject: (project: ProjectRecord) => void;
}

export const ProjectManagerModal: React.FC<ProjectManagerModalProps> = ({
  isOpen,
  onClose,
  onLoadProject
}) => {
  const [projects, setProjects] = useState<ProjectRecord[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen) {
      fetchProjects();
    }
  }, [isOpen]);

  const fetchProjects = async () => {
    setIsLoading(true);
    setError(null);
    try {
      const data = await api.getAllProjects();
      setProjects(data);
    } catch (err: any) {
      setError(err.message || 'Failed to load projects');
    } finally {
      setIsLoading(false);
    }
  };

  const handleDelete = async (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setError(null);
    try {
      await api.deleteProject(id);
      setProjects((prev) => prev.filter((p) => p.id !== id));
    } catch (err: any) {
      setError(err.message || 'Failed to delete project');
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="panel-enter bg-[#0f1011] border border-white/[0.08] w-full max-w-lg rounded-xl overflow-hidden select-none">
        <div className="px-5 py-4 border-b border-white/[0.07] bg-[#08090a] flex items-center justify-between">
          <div className="flex items-center space-x-2 text-white font-medium text-sm">
            <FolderOpen className="w-4 h-4 text-[#8a8f98]" />
            <span>Saved Video Projects</span>
          </div>
          <button
            onClick={onClose}
            className="ui-press p-1.5 rounded-md text-[#8a8f98] hover:text-white hover:bg-white/[0.05]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {error && (
          <div className="mx-4 mt-3 p-3 bg-[#eb5757]/10 border border-[#eb5757]/30 rounded-md text-xs text-[#eb5757] flex items-center space-x-2">
            <AlertCircle className="w-4 h-4 flex-shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <div className="p-4 max-h-96 overflow-y-auto space-y-2.5">
          {isLoading ? (
            <div className="py-8 text-center text-xs text-[#8a8f98]">Loading saved projects...</div>
          ) : projects.length === 0 ? (
            <div className="py-12 flex flex-col items-center text-center text-[#62666d]">
              <FolderOpen className="w-10 h-10 mb-2 text-[#383b3f] stroke-[1.5]" />
              <p className="text-xs font-medium text-[#8a8f98]">No Saved Projects Found</p>
              <p className="text-[11px] text-[#62666d] mt-1">
                Save your timeline edits to access projects here
              </p>
            </div>
          ) : (
            projects.map((proj) => (
              <div
                key={proj.id}
                onClick={() => {
                  onLoadProject(proj);
                  onClose();
                }}
                className="p-3.5 bg-[#08090a]/60 hover:bg-[#161718] border border-white/[0.07] hover:border-white/[0.15] rounded-xl flex items-center justify-between cursor-pointer transition-colors group"
              >
                <div>
                  <h3 className="text-xs font-medium text-[#d0d6e0] group-hover:text-white">
                    {proj.name}
                  </h3>
                  <div className="flex items-center space-x-3 text-[10px] font-mono text-[#62666d] mt-1">
                    <span className="flex items-center space-x-1">
                      <Calendar className="w-3 h-3 text-[#62666d]" />
                      <span>{new Date(proj.updatedAt).toLocaleDateString()}</span>
                    </span>
                    <span className="flex items-center space-x-1">
                      <Clock className="w-3 h-3 text-[#62666d]" />
                      <span>{new Date(proj.updatedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
                    </span>
                  </div>
                </div>

                <button
                  onClick={(e) => handleDelete(proj.id, e)}
                  title="Delete Project"
                  className="ui-press p-2 rounded-md text-[#62666d] hover:text-[#eb5757] hover:bg-white/[0.05]"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
};
