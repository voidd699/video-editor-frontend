import React, { useState, useEffect } from 'react';
import { X, Download, Film, CheckCircle2, AlertCircle, Loader2 } from 'lucide-react';
import { TimelineSchema, ExportStatusResponse } from '../types';
import { api } from '../services/api';

interface ExportModalProps {
  isOpen: boolean;
  onClose: () => void;
  timeline: TimelineSchema;
}

export const ExportModal: React.FC<ExportModalProps> = ({
  isOpen,
  onClose,
  timeline
}) => {
  const [resolution, setResolution] = useState<'1080p' | '720p' | '480p'>('1080p');
  const [fps, setFps] = useState<number>(30);
  const [isExporting, setIsExporting] = useState<boolean>(false);
  const [jobId, setJobId] = useState<string | null>(null);
  const [exportStatus, setExportStatus] = useState<ExportStatusResponse | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen) {
      setIsExporting(false);
      setJobId(null);
      setExportStatus(null);
      setErrorMsg(null);
    }
  }, [isOpen]);

  useEffect(() => {
    if (!jobId || !isExporting) return;

    const interval = setInterval(async () => {
      try {
        const status = await api.getExportStatus(jobId);
        setExportStatus(status);

        if (status.status === 'completed') {
          setIsExporting(false);
          clearInterval(interval);
        } else if (status.status === 'failed') {
          setIsExporting(false);
          setErrorMsg(status.error || 'FFmpeg render job failed');
          clearInterval(interval);
        }
      } catch (err: any) {
        console.error('Failed to poll status', err);
      }
    }, 1000);

    return () => clearInterval(interval);
  }, [jobId, isExporting]);

  if (!isOpen) return null;

  const handleStartExport = async () => {
    setIsExporting(true);
    setErrorMsg(null);
    setExportStatus(null);

    let width = 1920;
    let height = 1080;
    if (resolution === '720p') {
      width = 1280;
      height = 720;
    } else if (resolution === '480p') {
      width = 854;
      height = 480;
    }

    const updatedTimeline: TimelineSchema = {
      ...timeline,
      canvas: { width, height, fps }
    };

    try {
      const res = await api.exportVideo(updatedTimeline);
      setJobId(res.jobId);
    } catch (err: any) {
      setIsExporting(false);
      setErrorMsg(err.message || 'Failed to start export');
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="panel-enter bg-[#0f1011] border border-white/[0.08] w-full max-w-md rounded-xl overflow-hidden select-none">
        <div className="px-5 py-4 border-b border-white/[0.07] flex items-center justify-between bg-[#08090a]">
          <div className="flex items-center space-x-2.5 text-white font-medium text-sm">
            <Film className="w-4 h-4 text-[#8a8f98]" />
            <span>Server FFmpeg Export</span>
          </div>
          <button
            onClick={onClose}
            className="ui-press p-1.5 rounded-md text-[#8a8f98] hover:text-white hover:bg-white/[0.05]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-5">
          {!isExporting && !exportStatus?.downloadUrl ? (
            <>
              <div className="space-y-2">
                <label className="text-xs font-medium text-[#d0d6e0]">
                  Target Canvas Resolution
                </label>
                <div className="grid grid-cols-3 gap-2">
                  {[
                    { id: '1080p', label: '1080p Full HD', desc: '1920x1080' },
                    { id: '720p', label: '720p HD', desc: '1280x720' },
                    { id: '480p', label: '480p SD', desc: '854x480' }
                  ].map((res) => (
                    <button
                      key={res.id}
                      onClick={() => setResolution(res.id as any)}
                      className={`ui-press p-3 rounded-md border text-left ${
                        resolution === res.id
                          ? 'bg-[#161718] border-white/25 text-white font-medium'
                          : 'bg-[#08090a] border-white/[0.08] text-[#8a8f98] hover:text-[#d0d6e0]'
                      }`}
                    >
                      <p className="text-xs">{res.label}</p>
                      <p className="text-[10px] font-mono text-[#62666d] mt-0.5">{res.desc}</p>
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-2">
                <label className="text-xs font-medium text-[#d0d6e0]">Frame Rate (FPS)</label>
                <div className="grid grid-cols-2 gap-2">
                  {[30, 60].map((f) => (
                    <button
                      key={f}
                      onClick={() => setFps(f)}
                      className={`ui-press py-2 text-xs font-mono rounded-md border text-center ${
                        fps === f
                          ? 'bg-[#161718] border-white/25 text-white font-medium'
                          : 'bg-[#08090a] border-white/[0.08] text-[#8a8f98] hover:text-[#d0d6e0]'
                      }`}
                    >
                      {f} FPS
                    </button>
                  ))}
                </div>
              </div>

              {errorMsg && (
                <div className="p-3 bg-[#eb5757]/10 border border-[#eb5757]/30 rounded-md text-xs text-[#eb5757] flex items-center space-x-2">
                  <AlertCircle className="w-4 h-4 flex-shrink-0" />
                  <span>{errorMsg}</span>
                </div>
              )}

              <button
                onClick={handleStartExport}
                className="ui-press linear-cta w-full py-2.5 text-[13px] flex items-center justify-center space-x-2"
              >
                <Download className="w-4 h-4" />
                <span>Render Video on Server</span>
              </button>
            </>
          ) : isExporting || exportStatus?.status === 'processing' || exportStatus?.status === 'queued' ? (
            <div className="py-6 flex flex-col items-center justify-center text-center space-y-4">
              <div className="relative">
                <Loader2 className="w-12 h-12 text-[#e4f222] animate-spin stroke-[1.5]" />
                <span className="absolute inset-0 flex items-center justify-center font-mono text-xs font-medium text-white">
                  {exportStatus?.progress || 0}%
                </span>
              </div>

              <div className="space-y-1">
                <p className="text-sm font-medium text-white">
                  Server FFmpeg Render in Progress...
                </p>
                <p className="text-xs text-[#8a8f98]">
                  Applying trims, speed changes, text overlays, and filters
                </p>
              </div>

              <div className="w-full bg-[#08090a] border border-white/[0.08] h-2.5 rounded-full overflow-hidden p-0.5">
                <div
                  className="bg-[#e4f222] h-full rounded-full transition-[width] duration-300"
                  style={{ width: `${exportStatus?.progress || 0}%` }}
                />
              </div>
            </div>
          ) : exportStatus?.status === 'completed' && exportStatus.downloadUrl ? (
            <div className="py-6 flex flex-col items-center justify-center text-center space-y-4">
              <div className="w-12 h-12 bg-[#27a644]/15 border border-[#27a644]/30 rounded-full flex items-center justify-center text-[#27a644]">
                <CheckCircle2 className="w-6 h-6" />
              </div>

              <div className="space-y-1">
                <p className="text-sm font-medium text-white">Video Rendered Successfully!</p>
                <p className="text-xs text-[#8a8f98]">Your MP4 output file is ready for download.</p>
              </div>

              <a
                href={exportStatus.downloadUrl}
                download
                className="ui-press linear-cta w-full py-2.5 text-[13px] flex items-center justify-center space-x-2"
              >
                <Download className="w-4 h-4" />
                <span>Download Processed Video (MP4)</span>
              </a>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
};
