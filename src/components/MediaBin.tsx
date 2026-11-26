import React, { useState, useRef } from 'react';
import { Upload, Video, Music, Plus, Image as ImageIcon, AlertCircle } from 'lucide-react';
import { MediaFileMetadata } from '../types';
import { api } from '../services/api';

interface MediaBinProps {
  mediaFiles: MediaFileMetadata[];
  onMediaUploaded: (newFile: MediaFileMetadata) => void;
  onAddClipToTimeline: (media: MediaFileMetadata) => void;
}

export const MediaBin: React.FC<MediaBinProps> = ({
  mediaFiles,
  onMediaUploaded,
  onAddClipToTimeline
}) => {
  const [isUploading, setIsUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    const file = files[0];
    await processUpload(file);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handleDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      await processUpload(e.dataTransfer.files[0]);
    }
  };

  const processUpload = async (file: File) => {
    setIsUploading(true);
    setUploadProgress(0);
    setErrorMsg(null);

    try {
      const uploadedMedia = await api.uploadFile(file, (pct) => {
        setUploadProgress(pct);
      });
      onMediaUploaded(uploadedMedia);
    } catch (err: any) {
      setErrorMsg(err.message || 'Upload failed');
    } finally {
      setIsUploading(false);
    }
  };

  const formatDuration = (seconds: number) => {
    const mins = Math.floor(seconds / 60);
    const secs = Math.floor(seconds % 60);
    return `${mins}:${secs < 10 ? '0' : ''}${secs}`;
  };

  return (
    <div className="w-80 bg-[#0f1011] border-r border-white/[0.07] flex flex-col h-full select-none">
      <div className="px-4 py-3 border-b border-white/[0.07] flex items-center justify-between bg-[#08090a]">
        <div className="flex items-center space-x-2">
          <Video className="w-3.5 h-3.5 text-[#8a8f98]" />
          <h2 className="text-[11px] font-medium text-[#d0d6e0] uppercase tracking-wider">
            Media Library
          </h2>
        </div>
        <span className="text-[11px] font-mono bg-white/[0.05] px-2 py-0.5 rounded text-[#8a8f98]">
          {mediaFiles.length} files
        </span>
      </div>

      <div className="p-3.5 border-b border-white/[0.07]">
        <input
          ref={fileInputRef}
          type="file"
          accept="video/*,audio/*,image/*,.mp3,.wav,.aac,.m4a,.ogg"
          className="hidden"
          onChange={handleFileChange}
        />

        <div
          onDragOver={(e) => e.preventDefault()}
          onDrop={handleDrop}
          onClick={() => fileInputRef.current?.click()}
          className="border border-dashed border-white/[0.12] hover:border-white/[0.25] rounded-xl p-4 flex flex-col items-center justify-center cursor-pointer bg-[#08090a]/60 hover:bg-white/[0.03] transition-colors group"
        >
          <div className="p-2 bg-[#161718] border border-white/[0.07] rounded-full group-hover:text-white text-[#8a8f98] transition-colors mb-2">
            <Upload className="w-4 h-4" />
          </div>
          <p className="text-xs font-medium text-[#d0d6e0] group-hover:text-white">
            Click to upload media
          </p>
          <p className="text-[11px] text-[#62666d] mt-0.5">MP4, MOV, MP3, WAV, AAC, M4A, JPG, PNG</p>
        </div>

        {isUploading && (
          <div className="mt-3 p-2.5 bg-[#08090a] rounded-md border border-white/[0.08]">
            <div className="flex items-center justify-between text-xs text-[#d0d6e0] mb-1.5">
              <span>Uploading media...</span>
              <span className="font-mono">{uploadProgress}%</span>
            </div>
            <div className="w-full bg-[#161718] h-1.5 rounded-full overflow-hidden">
              <div
                className="bg-[#e4f222] h-full transition-[width] duration-200"
                style={{ width: `${uploadProgress}%` }}
              />
            </div>
          </div>
        )}

        {errorMsg && (
          <div className="mt-2.5 p-2 bg-[#eb5757]/10 border border-[#eb5757]/30 rounded-md text-xs text-[#eb5757] flex items-center space-x-1.5">
            <AlertCircle className="w-4 h-4 flex-shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}
      </div>

      <div className="flex-1 overflow-y-auto p-3.5 space-y-2.5">
        {mediaFiles.length === 0 ? (
          <div className="h-40 flex flex-col items-center justify-center text-center p-4 text-[#62666d]">
            <Video className="w-8 h-8 mb-2 stroke-[1.5] text-[#383b3f]" />
            <p className="text-xs text-[#8a8f98]">No media files in project</p>
            <p className="text-[11px] text-[#62666d] mt-1">
              Upload video, audio, or image files to begin editing
            </p>
          </div>
        ) : (
          mediaFiles.map((media) => {
            const isVideo = media.mimeType.startsWith('video/');
            const isAudio = media.mimeType.startsWith('audio/');

            return (
              <div
                key={media.id}
                draggable={true}
                onDragStart={(e) => {
                  e.dataTransfer.setData('application/json', JSON.stringify(media));
                }}
                className="group relative bg-[#161718]/70 border border-white/[0.07] hover:border-white/[0.14] rounded-xl p-2 flex items-center space-x-3 transition-colors cursor-grab active:cursor-grabbing"
              >
                <div className="relative w-20 h-14 bg-[#08090a] rounded-md overflow-hidden flex-shrink-0 border border-white/[0.07] flex items-center justify-center">
                  {isVideo && media.thumbnailUrl ? (
                    <img
                      src={media.thumbnailUrl}
                      alt={media.originalName}
                      className="w-full h-full object-cover"
                      onError={(e) => {
                        (e.target as HTMLElement).style.display = 'none';
                      }}
                    />
                  ) : isAudio ? (
                    <div className="w-full h-full bg-[#161718] flex items-center justify-center text-[#8a8f98]">
                      <Music className="w-5 h-5" />
                    </div>
                  ) : (
                    <img
                      src={media.thumbnailUrl || media.streamUrl}
                      alt={media.originalName}
                      className="w-full h-full object-cover"
                    />
                  )}

                  <span className="absolute bottom-1 right-1 bg-[#08090a]/90 text-[10px] font-mono px-1 py-0.5 rounded text-[#d0d6e0]">
                    {formatDuration(media.duration)}
                  </span>
                </div>

                <div className="flex-1 min-w-0 pr-2">
                  <p className="text-xs font-medium text-[#d0d6e0] truncate group-hover:text-white">
                    {media.originalName}
                  </p>
                  <div className="flex items-center space-x-2 mt-1">
                    <span className="text-[10px] font-mono text-[#8a8f98] uppercase bg-white/[0.05] px-1.5 py-0.5 rounded">
                      {isVideo ? 'Video' : isAudio ? 'Audio' : 'Image'}
                    </span>
                    {media.resolution && (
                      <span className="text-[10px] font-mono text-[#62666d]">
                        {media.resolution}
                      </span>
                    )}
                  </div>
                </div>

                <button
                  onClick={() => onAddClipToTimeline(media)}
                  title="Add to Timeline"
                  className="ui-press p-1.5 bg-[#08090a] hover:bg-white/[0.08] border border-white/[0.08] text-[#d0d6e0] hover:text-white rounded-md flex-shrink-0"
                >
                  <Plus className="w-3.5 h-3.5" />
                </button>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};
