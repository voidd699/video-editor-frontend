import React, { useState, useEffect, useRef } from 'react';
import { Header } from './components/Header';
import { MediaBin } from './components/MediaBin';
import { PreviewPlayer } from './components/PreviewPlayer';
import { Timeline } from './components/Timeline';
import { Inspector } from './components/Inspector';
import { ExportModal } from './components/ExportModal';
import { ProjectManagerModal } from './components/ProjectManagerModal';
import { KeyboardShortcutsModal } from './components/KeyboardShortcutsModal';
import { NotificationModal, NotificationState } from './components/NotificationModal';
import { useUndoRedo } from './hooks/useUndoRedo';
import { TimelineSchema, MediaFileMetadata, Clip, ProjectRecord } from './types';
import { api } from './services/api';

const AUTO_SAVE_KEY = 'cinecraft_auto_save_project';

const DEFAULT_TIMELINE: TimelineSchema = {
  name: 'Untitled Video Project',
  aspectRatio: '16:9',
  canvas: { width: 1920, height: 1080, fps: 30 },
  tracks: [
    { id: 'track_v1', type: 'video', name: 'Video Track 1', muted: false, clips: [] },
    { id: 'track_a1', type: 'audio', name: 'Audio Track 1', muted: false, clips: [] }
  ],
  textOverlays: [],
  transitions: []
};

const getInitialState = (): { timeline: TimelineSchema; name: string; id?: string } => {
  try {
    const saved = localStorage.getItem(AUTO_SAVE_KEY);
    if (saved) {
      const parsed = JSON.parse(saved);
      if (parsed.timeline && parsed.timeline.tracks) {
        return {
          timeline: parsed.timeline,
          name: parsed.name || 'Untitled Video Project',
          id: parsed.id
        };
      }
    }
  } catch (err) {
    console.warn('Failed to parse auto-save cache', err);
  }
  return { timeline: DEFAULT_TIMELINE, name: 'Untitled Video Project' };
};

export const App: React.FC = () => {
  const initialData = getInitialState();

  const {
    state: timeline,
    setState: setTimeline,
    resetState: resetTimeline,
    undo,
    redo,
    canUndo,
    canRedo
  } = useUndoRedo<TimelineSchema>(initialData.timeline);

  const [projectId, setProjectId] = useState<string | undefined>(initialData.id);
  const [projectName, setProjectName] = useState<string>(initialData.name);
  const [mediaFiles, setMediaFiles] = useState<MediaFileMetadata[]>([]);
  const [autoSaveTime, setAutoSaveTime] = useState<string | null>(null);

  const [currentTime, setCurrentTime] = useState<number>(0);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);

  const [selectedClipId, setSelectedClipId] = useState<string | null>(null);
  const [selectedTextOverlayId, setSelectedTextOverlayId] = useState<string | null>(null);
  const [selectedTransitionSeam, setSelectedTransitionSeam] = useState<{
    fromClipId: string;
    toClipId: string;
  } | null>(null);

  const [isExportOpen, setIsExportOpen] = useState<boolean>(false);
  const [isProjectManagerOpen, setIsProjectManagerOpen] = useState<boolean>(false);
  const [isShortcutsOpen, setIsShortcutsOpen] = useState<boolean>(false);
  const [isSaving, setIsSaving] = useState<boolean>(false);

  const [notification, setNotification] = useState<NotificationState>({
    isOpen: false,
    title: '',
    message: '',
    type: 'info'
  });

  useEffect(() => {
    api.getAllMediaFiles()
      .then((files) => setMediaFiles(files))
      .catch((err) => console.warn('Could not connect to backend upload endpoint:', err));
  }, []);

  useEffect(() => {
    try {
      const payload = {
        id: projectId,
        name: projectName,
        timeline: timeline,
        savedAt: new Date().toISOString()
      };
      localStorage.setItem(AUTO_SAVE_KEY, JSON.stringify(payload));
      setAutoSaveTime(new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }));
    } catch (err) {
      console.warn('Auto-save error', err);
    }
  }, [timeline, projectName, projectId]);

  const totalDuration = Math.max(
    5,
    ...timeline.tracks.flatMap((t) => t.clips.map((c) => c.start + c.duration)),
    ...timeline.textOverlays.map((t) => t.end)
  );

  const lastTickRef = useRef<number>(performance.now());
  useEffect(() => {
    let animFrame: number;

    const tick = () => {
      const now = performance.now();
      const deltaSec = (now - lastTickRef.current) / 1000;
      lastTickRef.current = now;

      if (isPlaying) {
        setCurrentTime((prev) => {
          const next = prev + deltaSec;
          if (next >= totalDuration) {
            setIsPlaying(false);
            return 0;
          }
          return next;
        });
      }
      animFrame = requestAnimationFrame(tick);
    };

    lastTickRef.current = performance.now();
    animFrame = requestAnimationFrame(tick);

    return () => cancelAnimationFrame(animFrame);
  }, [isPlaying, totalDuration]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return;

      if (e.code === 'Space') {
        e.preventDefault();
        setIsPlaying((p) => !p);
      } else if (e.key === 's' || e.key === 'S') {
        e.preventDefault();
      } else if (e.key === 'Delete' || e.key === 'Backspace') {
        if (selectedClipId) {
          e.preventDefault();
          setTimeline((prev) => ({
            ...prev,
            tracks: prev.tracks.map((t) => ({
              ...t,
              clips: t.clips.filter((c) => c.id !== selectedClipId)
            }))
          }));
          setSelectedClipId(null);
        } else if (selectedTextOverlayId) {
          e.preventDefault();
          setTimeline((prev) => ({
            ...prev,
            textOverlays: prev.textOverlays.filter((t) => t.id !== selectedTextOverlayId)
          }));
          setSelectedTextOverlayId(null);
        }
      } else if ((e.ctrlKey || e.metaKey) && e.key === 'z') {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
      } else if ((e.ctrlKey || e.metaKey) && e.key === 'y') {
        e.preventDefault();
        redo();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [selectedClipId, selectedTextOverlayId, undo, redo, setTimeline]);

  const handleAddMediaToTimeline = (media: MediaFileMetadata) => {
    handleAddMediaToTimelineAtTime(media, currentTime, media.mimeType.startsWith('audio/') ? 'audio' : 'video');
  };

  const handleAddMediaToTimelineAtTime = (
    media: MediaFileMetadata,
    targetTime: number,
    _trackType: 'video' | 'audio'
  ) => {
    const isAudio = media.mimeType.startsWith('audio/');
    const actualType: 'video' | 'audio' = isAudio ? 'audio' : 'video';
    const clipDuration = media.duration || 5;
    const newClipId = `clip_${Date.now()}`;

    setTimeline((prev) => {
      const existingTrackIndex = prev.tracks.findIndex((t) => t.type === actualType);
      const existingClips = existingTrackIndex >= 0 ? prev.tracks[existingTrackIndex].clips : [];

      let startTime = Math.max(0, targetTime);
      const sortedClips = [...existingClips].sort((a, b) => a.start - b.start);

      for (const existing of sortedClips) {
        if (startTime < existing.start + existing.duration && startTime + clipDuration > existing.start) {
          startTime = existing.start + existing.duration;
        }
      }

      const newClip: Clip = {
        id: newClipId,
        fileId: media.id,
        name: media.originalName,
        type: actualType,
        start: Math.round(startTime * 100) / 100,
        duration: clipDuration,
        trimIn: 0,
        trimOut: clipDuration,
        volume: 1.0,
        speed: 1.0,
        filter: 'none'
      };

      const tracks =
        existingTrackIndex >= 0
          ? prev.tracks.map((track, idx) =>
              idx === existingTrackIndex ? { ...track, clips: [...track.clips, newClip] } : track
            )
          : [
              ...prev.tracks,
              {
                id: `track_${actualType}_${Date.now()}`,
                type: actualType,
                name: `${actualType === 'video' ? 'Video' : 'Audio'} Track ${prev.tracks.length + 1}`,
                muted: false,
                clips: [newClip]
              }
            ];

      return { ...prev, tracks };
    });

    setSelectedClipId(newClipId);
  };

  const handleSaveProject = async () => {
    setIsSaving(true);
    try {
      const savedProj = await api.saveProject(projectId, projectName, timeline);
      setProjectId(savedProj.id);
      setNotification({
        isOpen: true,
        title: 'Project Saved',
        message: `Project "${projectName}" saved successfully to backend database.`,
        type: 'success'
      });
    } catch (err: any) {
      setNotification({
        isOpen: true,
        title: 'Save Failed',
        message: err.message || 'Could not save project timeline state.',
        type: 'error'
      });
    } finally {
      setIsSaving(false);
    }
  };

  const handleLoadProject = (proj: ProjectRecord) => {
    setProjectId(proj.id);
    setProjectName(proj.name);
    resetTimeline(proj.timeline);
    setSelectedClipId(null);
    setSelectedTextOverlayId(null);
    setCurrentTime(0);
  };

  const handleNewProject = () => {
    setNotification({
      isOpen: true,
      title: 'Create New Project?',
      message: 'Are you sure you want to start a new project? Current timeline state will be cleared.',
      type: 'confirm',
      confirmText: 'New Project',
      cancelText: 'Keep Editing',
      onConfirm: () => {
        setProjectId(undefined);
        setProjectName('Untitled Video Project');
        localStorage.removeItem(AUTO_SAVE_KEY);
        resetTimeline(DEFAULT_TIMELINE);
        setSelectedClipId(null);
        setSelectedTextOverlayId(null);
        setCurrentTime(0);
      }
    });
  };

  return (
    <div className="flex flex-col h-screen w-screen bg-dark-900 overflow-hidden select-none">
      <Header
        projectName={projectName}
        onProjectNameChange={setProjectName}
        onSaveProject={handleSaveProject}
        onOpenProjectManager={() => setIsProjectManagerOpen(true)}
        onNewProject={handleNewProject}
        onUndo={undo}
        onRedo={redo}
        canUndo={canUndo}
        canRedo={canRedo}
        onOpenExport={() => setIsExportOpen(true)}
        onOpenShortcuts={() => setIsShortcutsOpen(true)}
        isSaving={isSaving}
        autoSaveTime={autoSaveTime}
      />

      <div className="flex-1 flex overflow-hidden">
        <MediaBin
          mediaFiles={mediaFiles}
          onMediaUploaded={(newFile) => setMediaFiles((prev) => [newFile, ...prev])}
          onAddClipToTimeline={handleAddMediaToTimeline}
        />

        <PreviewPlayer
          timeline={timeline}
          currentTime={currentTime}
          onTimeUpdate={setCurrentTime}
          isPlaying={isPlaying}
          onPlayPauseToggle={() => setIsPlaying((p) => !p)}
          onMasterVolumeChange={(mv) =>
            setTimeline((prev) => ({ ...prev, masterVolume: mv }))
          }
          mediaFiles={mediaFiles}
          totalDuration={totalDuration}
        />

        <Inspector
          timeline={timeline}
          mediaFiles={mediaFiles}
          currentTime={currentTime}
          selectedClipId={selectedClipId}
          selectedTextOverlayId={selectedTextOverlayId}
          selectedTransitionSeam={selectedTransitionSeam}
          onUpdateTimeline={setTimeline}
          onJumpToTime={(t) => {
            setIsPlaying(false);
            setCurrentTime(t);
          }}
        />
      </div>

      <Timeline
        timeline={timeline}
        currentTime={currentTime}
        onTimeUpdate={setCurrentTime}
        onUpdateTimeline={setTimeline}
        selectedClipId={selectedClipId}
        onSelectClip={(id) => {
          setSelectedClipId(id);
          if (id) setSelectedTransitionSeam(null);
        }}
        selectedTextOverlayId={selectedTextOverlayId}
        onSelectTextOverlay={(id) => {
          setSelectedTextOverlayId(id);
          if (id) setSelectedTransitionSeam(null);
        }}
        selectedTransitionSeam={selectedTransitionSeam}
        onSelectTransitionSeam={(seam) => {
          setSelectedTransitionSeam(seam);
          if (seam) {
            setSelectedClipId(null);
            setSelectedTextOverlayId(null);
          }
        }}
        mediaFiles={mediaFiles}
        totalDuration={totalDuration}
        onAddMediaToTimelineAtTime={handleAddMediaToTimelineAtTime}
        onMediaUploaded={(newFile) => setMediaFiles((prev) => [newFile, ...prev])}
      />

      <ExportModal
        isOpen={isExportOpen}
        onClose={() => setIsExportOpen(false)}
        timeline={timeline}
      />

      <ProjectManagerModal
        isOpen={isProjectManagerOpen}
        onClose={() => setIsProjectManagerOpen(false)}
        onLoadProject={handleLoadProject}
      />

      <KeyboardShortcutsModal
        isOpen={isShortcutsOpen}
        onClose={() => setIsShortcutsOpen(false)}
      />

      <NotificationModal
        notification={notification}
        onClose={() => setNotification((prev) => ({ ...prev, isOpen: false }))}
      />
    </div>
  );
};
