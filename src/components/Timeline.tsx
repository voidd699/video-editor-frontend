import React, { useState, useRef, useEffect } from 'react';
import {
  Scissors,
  Trash2,
  Volume2,
  VolumeX,
  Plus,
  Type,
  ZoomIn,
  ZoomOut,
  Video,
  Music,
  GripHorizontal,
  Mic,
  Square,
  Link2
} from 'lucide-react';
import { TimelineSchema, Clip, Track, TextOverlay, MediaFileMetadata } from '../types';
import { getTransitionPreset } from '../constants/transitions';
import { api } from '../services/api';

interface TimelineProps {
  timeline: TimelineSchema;
  currentTime: number;
  onTimeUpdate: (time: number) => void;
  onUpdateTimeline: (updatedTimeline: TimelineSchema) => void;
  selectedClipId: string | null;
  onSelectClip: (clipId: string | null) => void;
  selectedTextOverlayId: string | null;
  onSelectTextOverlay: (textId: string | null) => void;
  selectedTransitionSeam?: { fromClipId: string; toClipId: string } | null;
  onSelectTransitionSeam?: (seam: { fromClipId: string; toClipId: string } | null) => void;
  mediaFiles: MediaFileMetadata[];
  totalDuration: number;
  onAddMediaToTimelineAtTime?: (media: MediaFileMetadata, targetTime: number, trackType: 'video' | 'audio') => void;
  onMediaUploaded?: (newFile: MediaFileMetadata) => void;
}

interface DragState {
  mode: 'move' | 'trim-start' | 'trim-end' | 'fade-in' | 'fade-out';
  clipId: string;
  trackId: string;
  initialMouseX: number;
  initialStart: number;
  initialDuration: number;
  initialTrimIn: number;
  initialTrimOut: number;
  sourceMaxDuration: number;
}

const compactClipsSequence = (clips: Clip[]): Clip[] => {
  let cursor = 0;
  return clips.map((clip) => {
    const updated = { ...clip, start: Math.round(cursor * 100) / 100 };
    cursor += clip.duration;
    return updated;
  });
};

export const Timeline: React.FC<TimelineProps> = ({
  timeline,
  currentTime,
  onTimeUpdate,
  onUpdateTimeline,
  selectedClipId,
  onSelectClip,
  selectedTextOverlayId,
  onSelectTextOverlay,
  selectedTransitionSeam,
  onSelectTransitionSeam,
  mediaFiles,
  totalDuration,
  onAddMediaToTimelineAtTime,
  onMediaUploaded
}) => {
  const [zoomScale, setZoomScale] = useState<number>(30);
  const timelineRef = useRef<HTMLDivElement>(null);
  const [isScrubbing, setIsScrubbing] = useState<boolean>(false);
  const [dragState, setDragState] = useState<DragState | null>(null);
  const [waveforms, setWaveforms] = useState<Record<string, number[]>>({});
  const [isRecordingVO, setIsRecordingVO] = useState(false);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const voChunksRef = useRef<Blob[]>([]);

  useEffect(() => {
    const fileIds = new Set<string>();
    timeline.tracks.forEach((t) => {
      t.clips.forEach((c) => {
        const mf = mediaFiles.find((m) => m.id === c.fileId);
        if (mf?.hasAudio || c.type === 'audio') fileIds.add(c.fileId);
      });
    });
    fileIds.forEach((fid) => {
      if (!waveforms[fid]) {
        api.getWaveformPeaks(fid).then((peaks) => {
          setWaveforms((prev) => (prev[fid] ? prev : { ...prev, [fid]: peaks }));
        });
      }
    });
  }, [timeline.tracks, mediaFiles]);

  const secondsToPx = (sec: number) => sec * zoomScale;
  const pxToSeconds = (px: number) => Math.max(0, px / zoomScale);

  useEffect(() => {
    if (!dragState) return;

    const handleMouseMove = (e: MouseEvent) => {
      const deltaPx = e.clientX - dragState.initialMouseX;
      const deltaSec = deltaPx / zoomScale;

      const newTracks = timeline.tracks.map((track) => {
        if (track.id !== dragState.trackId) return track;

        if (dragState.mode === 'move') {
          const currentClipIndex = track.clips.findIndex((c) => c.id === dragState.clipId);
          if (currentClipIndex === -1) return track;

          const currentClip = track.clips[currentClipIndex];

          if (track.type === 'audio') {
            let proposedStart = Math.max(0, dragState.initialStart + deltaSec);

            // Soft snap (0.15s) to 0, playhead, and video clip edges for easy alignment
            const snapTargets: number[] = [0, currentTime];
            timeline.tracks.forEach((t) => {
              if (t.type === 'video') {
                t.clips.forEach((vc) => {
                  snapTargets.push(vc.start, vc.start + vc.duration);
                });
              }
            });
            for (const target of snapTargets) {
              if (Math.abs(proposedStart - target) <= 0.15) {
                proposedStart = target;
                break;
              }
            }

            const snappedStart = Math.round(proposedStart * 100) / 100;
            const updatedClips = track.clips
              .map((c) => (c.id === dragState.clipId ? { ...c, start: snappedStart } : c))
              .sort((a, b) => a.start - b.start);

            return { ...track, clips: updatedClips };
          }

          const proposedCenter = (dragState.initialStart + deltaSec) + currentClip.duration / 2;

          const remainingClips = track.clips.filter((c) => c.id !== dragState.clipId);
          let targetIndex = 0;

          while (
            targetIndex < remainingClips.length &&
            proposedCenter > remainingClips[targetIndex].start + remainingClips[targetIndex].duration / 2
          ) {
            targetIndex++;
          }

          const reordered = [...remainingClips];
          reordered.splice(targetIndex, 0, currentClip);

          const compacted = compactClipsSequence(reordered);
          return { ...track, clips: compacted };

        } else if (dragState.mode === 'trim-start') {
          return {
            ...track,
            clips: track.clips.map((clip) => {
              if (clip.id !== dragState.clipId) return clip;

              const maxTrimDeltaLeft = dragState.initialTrimIn;
              const minAllowedStart = Math.max(0, dragState.initialStart - maxTrimDeltaLeft);
              const maxAllowedStart = dragState.initialStart + dragState.initialDuration - 0.2;

              const proposedStart = dragState.initialStart + deltaSec;
              const clampedStart = Math.max(minAllowedStart, Math.min(maxAllowedStart, proposedStart));
              const trimDelta = clampedStart - dragState.initialStart;

              const newDuration = dragState.initialDuration - trimDelta;
              const newTrimIn = Math.max(0, dragState.initialTrimIn + trimDelta);

              return {
                ...clip,
                start: Math.round(clampedStart * 100) / 100,
                duration: Math.round(newDuration * 100) / 100,
                trimIn: Math.round(newTrimIn * 100) / 100
              };
            })
          };

        } else if (dragState.mode === 'trim-end') {
          return {
            ...track,
            clips: track.clips.map((clip) => {
              if (clip.id !== dragState.clipId) return clip;

              const maxPossibleDuration = Math.max(0.2, dragState.sourceMaxDuration - (clip.trimIn || 0));
              const proposedDuration = dragState.initialDuration + deltaSec;
              const clampedDuration = Math.max(0.2, Math.min(maxPossibleDuration, proposedDuration));
              const newTrimOut = (clip.trimIn || 0) + clampedDuration;

              return {
                ...clip,
                duration: Math.round(clampedDuration * 100) / 100,
                trimOut: Math.round(newTrimOut * 100) / 100
              };
            })
          };
        } else if (dragState.mode === 'fade-in') {
          return {
            ...track,
            clips: track.clips.map((clip) => {
              if (clip.id !== dragState.clipId) return clip;
              const nextFade = Math.max(0, Math.min(clip.duration / 2, deltaSec));
              return { ...clip, fadeIn: Math.round(nextFade * 100) / 100 };
            })
          };
        } else if (dragState.mode === 'fade-out') {
          return {
            ...track,
            clips: track.clips.map((clip) => {
              if (clip.id !== dragState.clipId) return clip;
              const nextFade = Math.max(0, Math.min(clip.duration / 2, -deltaSec));
              return { ...clip, fadeOut: Math.round(nextFade * 100) / 100 };
            })
          };
        }
        return track;
      });

      onUpdateTimeline({ ...timeline, tracks: newTracks });
    };

    const handleMouseUp = () => {
      if (dragState && dragState.mode === 'move') {
        const finalizedTracks = timeline.tracks.map((t) => {
          if (t.id === dragState.trackId && t.type === 'video') {
            return { ...t, clips: compactClipsSequence(t.clips) };
          }
          return t;
        });
        onUpdateTimeline({ ...timeline, tracks: finalizedTracks });
      }
      setDragState(null);
    };

    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', handleMouseUp);
    return () => {
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
    };
  }, [dragState, timeline, zoomScale, onUpdateTimeline]);

  const handleTimelineScrub = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!timelineRef.current || dragState) return;
    const rect = timelineRef.current.getBoundingClientRect();
    const clickX = e.clientX - rect.left + timelineRef.current.scrollLeft;
    const newTime = pxToSeconds(clickX);
    onTimeUpdate(Math.min(totalDuration || 30, newTime));
  };

  const handleMouseDownScrub = (e: React.MouseEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('.clip-box')) return;
    setIsScrubbing(true);
    handleTimelineScrub(e);
  };

  const handleMouseMoveScrub = (e: React.MouseEvent<HTMLDivElement>) => {
    if (isScrubbing && !dragState) handleTimelineScrub(e);
  };

  const handleMouseUpScrub = () => setIsScrubbing(false);

  const handleClipMouseDown = (
    e: React.MouseEvent,
    clip: Clip,
    trackId: string,
    mode: 'move' | 'trim-start' | 'trim-end' | 'fade-in' | 'fade-out'
  ) => {
    e.stopPropagation();
    onSelectClip(clip.id);
    onSelectTextOverlay(null);

    const sourceFile = mediaFiles.find((m) => m.id === clip.fileId);
    const sourceMaxDuration = sourceFile ? sourceFile.duration : (clip.trimOut || 300);

    setDragState({
      mode,
      clipId: clip.id,
      trackId,
      initialMouseX: e.clientX,
      initialStart: clip.start,
      initialDuration: clip.duration,
      initialTrimIn: clip.trimIn || 0,
      initialTrimOut: clip.trimOut || clip.duration,
      sourceMaxDuration
    });
  };

  const handleTrackDrop = (e: React.DragEvent, trackType: 'video' | 'audio') => {
    e.preventDefault();
    const rawData = e.dataTransfer.getData('application/json');
    if (!rawData || !timelineRef.current) return;

    try {
      const media: MediaFileMetadata = JSON.parse(rawData);
      const rect = timelineRef.current.getBoundingClientRect();
      const dropX = e.clientX - rect.left + timelineRef.current.scrollLeft;
      const dropTime = Math.round(pxToSeconds(dropX) * 10) / 10;

      if (onAddMediaToTimelineAtTime) {
        onAddMediaToTimelineAtTime(media, dropTime, trackType);
      }
    } catch (err) {
      console.warn('Invalid drop payload', err);
    }
  };

  const handleSplitClipAtPlayhead = () => {
    let targetClipId = selectedClipId;

    if (!targetClipId) {
      for (const track of timeline.tracks) {
        const clipUnderPlayhead = track.clips.find(
          (c) => currentTime >= c.start + 0.1 && currentTime <= c.start + c.duration - 0.1
        );
        if (clipUnderPlayhead) {
          targetClipId = clipUnderPlayhead.id;
          break;
        }
      }
    }

    if (!targetClipId) return;

    let splitOccurred = false;
    const newTracks = timeline.tracks.map((track) => {
      const clipIndex = track.clips.findIndex((c) => c.id === targetClipId);
      if (clipIndex === -1) return track;

      const targetClip = track.clips[clipIndex];
      const splitPoint = currentTime - targetClip.start;

      if (splitPoint <= 0.1 || splitPoint >= targetClip.duration - 0.1) return track;

      const leftDuration = Math.round(splitPoint * 100) / 100;
      const rightDuration = Math.round((targetClip.duration - leftDuration) * 100) / 100;

      const leftClip: Clip = {
        ...targetClip,
        id: `clip_${Date.now()}_1`,
        duration: leftDuration,
        trimOut: (targetClip.trimIn || 0) + leftDuration
      };

      const rightClip: Clip = {
        ...targetClip,
        id: `clip_${Date.now()}_2`,
        start: Math.round((targetClip.start + leftDuration) * 100) / 100,
        duration: rightDuration,
        trimIn: (targetClip.trimIn || 0) + leftDuration
      };

      const updatedClips = [...track.clips];
      updatedClips.splice(clipIndex, 1, leftClip, rightClip);
      splitOccurred = true;

      return {
        ...track,
        clips: track.type === 'video' ? compactClipsSequence(updatedClips) : updatedClips
      };
    });

    if (splitOccurred) {
      onUpdateTimeline({ ...timeline, tracks: newTracks });
    }
  };

  const handleDeleteSelected = () => {
    if (selectedClipId) {
      const allClips = timeline.tracks.flatMap((t) => t.clips);
      const target = allClips.find((c) => c.id === selectedClipId);
      const idsToRemove = new Set<string>([selectedClipId]);
      if (target?.linkedClipId) idsToRemove.add(target.linkedClipId);

      const newTracks = timeline.tracks.map((t) => {
        const remaining = t.clips.filter((c) => !idsToRemove.has(c.id));
        return {
          ...t,
          clips: t.type === 'video' ? compactClipsSequence(remaining) : remaining
        };
      });
      onUpdateTimeline({ ...timeline, tracks: newTracks });
      onSelectClip(null);
    } else if (selectedTextOverlayId) {
      const newOverlays = timeline.textOverlays.filter((t) => t.id !== selectedTextOverlayId);
      onUpdateTimeline({ ...timeline, textOverlays: newOverlays });
      onSelectTextOverlay(null);
    }
  };

  const handleAddAudioTrack = () => {
    const audioCount = timeline.tracks.filter((t) => t.type === 'audio').length;
    const roles: Array<{ name: string; role: 'dialogue' | 'music' | 'sfx' | 'general'; autoDuck?: boolean }> = [
      { name: 'Dialogue', role: 'dialogue' },
      { name: 'Music', role: 'music', autoDuck: true },
      { name: 'SFX', role: 'sfx' }
    ];
    const preset = roles[audioCount % roles.length];
    const newTrack: Track = {
      id: `track_a_${Date.now()}`,
      type: 'audio',
      name: `${preset.name} ${audioCount + 1}`,
      role: preset.role,
      autoDuck: preset.autoDuck,
      muted: false,
      solo: false,
      volume: 1.0,
      clips: []
    };
    onUpdateTimeline({ ...timeline, tracks: [...timeline.tracks, newTrack] });
  };

  const MIN_AUDIO_TRACKS = 1;
  const audioTrackCount = timeline.tracks.filter((t) => t.type === 'audio').length;

  const handleRemoveAudioTrack = (trackId: string) => {
    if (audioTrackCount <= MIN_AUDIO_TRACKS) return;
    const targetTrack = timeline.tracks.find((t) => t.id === trackId);
    if (!targetTrack || targetTrack.type !== 'audio') return;

    const removedClipIds = new Set(targetTrack.clips.map((c) => c.id));
    if (selectedClipId && removedClipIds.has(selectedClipId)) {
      onSelectClip(null);
    }

    onUpdateTimeline({
      ...timeline,
      tracks: timeline.tracks.filter((t) => t.id !== trackId)
    });
  };

  const handleToggleTrackSolo = (trackId: string) => {
    const newTracks = timeline.tracks.map((t) =>
      t.id === trackId ? { ...t, solo: !t.solo } : t
    );
    onUpdateTimeline({ ...timeline, tracks: newTracks });
  };

  const handleTrackVolumeChange = (trackId: string, volume: number) => {
    const newTracks = timeline.tracks.map((t) =>
      t.id === trackId ? { ...t, volume } : t
    );
    onUpdateTimeline({ ...timeline, tracks: newTracks });
  };

  const handleToggleAutoDuck = (trackId: string) => {
    const newTracks = timeline.tracks.map((t) =>
      t.id === trackId ? { ...t, autoDuck: !t.autoDuck } : t
    );
    onUpdateTimeline({ ...timeline, tracks: newTracks });
  };

  const handleToggleVoiceover = async () => {
    if (isRecordingVO && mediaRecorderRef.current) {
      mediaRecorderRef.current.stop();
      setIsRecordingVO(false);
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      voChunksRef.current = [];
      const recordStartTime = currentTime;

      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) voChunksRef.current.push(e.data);
      };
      recorder.onstop = async () => {
        stream.getTracks().forEach((tr) => tr.stop());
        const blob = new Blob(voChunksRef.current, { type: recorder.mimeType || 'audio/webm' });
        const file = new File([blob], `voiceover_${Date.now()}.webm`, { type: blob.type });
        try {
          const uploaded = await api.uploadFile(file);
          onMediaUploaded?.(uploaded);
          onAddMediaToTimelineAtTime?.(uploaded, recordStartTime, 'audio');
        } catch (err) {
          console.error('Voiceover upload failed:', err);
        }
      };

      mediaRecorderRef.current = recorder;
      recorder.start();
      setIsRecordingVO(true);
    } catch (err) {
      console.warn('Microphone access denied or unavailable:', err);
    }
  };

  const handleToggleTrackMute = (trackId: string) => {
    const newTracks = timeline.tracks.map((t) =>
      t.id === trackId ? { ...t, muted: !t.muted } : t
    );
    onUpdateTimeline({ ...timeline, tracks: newTracks });
  };

  const handleAddTextOverlay = () => {
    const newOverlay: TextOverlay = {
      id: `text_${Date.now()}`,
      text: 'Sample Title',
      start: currentTime,
      end: currentTime + 3.0,
      x: 50,
      y: 80,
      fontSize: 42,
      fontColor: '#ffffff',
      backgroundColor: '#00000080',
      fontFamily: 'sans-serif'
    };
    onUpdateTimeline({
      ...timeline,
      textOverlays: [...timeline.textOverlays, newOverlay]
    });
    onSelectTextOverlay(newOverlay.id);
    onSelectClip(null);
  };

  const rulerTicks = [];
  const displayLength = Math.max(60, Math.ceil(totalDuration + 15));
  for (let i = 0; i <= displayLength; i += 1) {
    rulerTicks.push(i);
  }

  return (
    <div className="h-72 bg-[#0f1011] border-t border-white/[0.07] flex flex-col select-none">
      <div className="h-11 bg-[#08090a] border-b border-white/[0.07] px-4 flex items-center justify-between z-10">
        <div className="flex items-center space-x-2">
          <button
            onClick={handleSplitClipAtPlayhead}
            title="Split Clip at Playhead (S)"
            className="ui-press flex items-center space-x-1.5 px-2.5 py-1.5 rounded-md bg-transparent hover:bg-white/[0.05] border border-white/[0.08] text-xs text-[#d0d6e0]"
          >
            <Scissors className="w-3.5 h-3.5 text-[#8a8f98]" />
            <span>Split (S)</span>
          </button>

          <button
            onClick={handleDeleteSelected}
            disabled={!selectedClipId && !selectedTextOverlayId}
            title="Delete Selected Item (Del)"
            className="ui-press flex items-center space-x-1.5 px-2.5 py-1.5 rounded-md bg-transparent hover:bg-[#eb5757]/15 border border-white/[0.08] text-xs text-[#d0d6e0] disabled:opacity-35"
          >
            <Trash2 className="w-3.5 h-3.5 text-[#eb5757]" />
            <span>Delete</span>
          </button>

          <div className="h-4 w-px bg-white/[0.08] mx-1" />

          <button
            onClick={handleAddTextOverlay}
            className="ui-press flex items-center space-x-1.5 px-2.5 py-1.5 rounded-md bg-white/[0.04] hover:bg-white/[0.08] text-[#d0d6e0] border border-white/[0.08] text-xs font-medium"
          >
            <Type className="w-3.5 h-3.5 text-[#8a8f98]" />
            <span>+ Text Caption</span>
          </button>

          <button
            onClick={handleAddAudioTrack}
            title="Add Audio Track (Dialogue / Music / SFX)"
            className="ui-press flex items-center space-x-1.5 px-2.5 py-1.5 rounded-md bg-white/[0.04] hover:bg-white/[0.08] text-[#d0d6e0] border border-white/[0.08] text-xs font-medium"
          >
            <Plus className="w-3.5 h-3.5 text-[#27a644]" />
            <span>Audio Track</span>
          </button>

          <button
            onClick={handleToggleVoiceover}
            title={isRecordingVO ? 'Stop Voiceover Recording' : 'Record Voiceover into Timeline'}
            className={`ui-press flex items-center space-x-1.5 px-2.5 py-1.5 rounded-md border text-xs font-medium ${
              isRecordingVO
                ? 'bg-[#eb5757]/20 border-[#eb5757] text-[#eb5757] animate-pulse'
                : 'bg-white/[0.04] hover:bg-white/[0.08] text-[#d0d6e0] border-white/[0.08]'
            }`}
          >
            {isRecordingVO ? <Square className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5 text-[#eb5757]" />}
            <span>{isRecordingVO ? 'Stop Rec' : 'Record VO'}</span>
          </button>
        </div>

        <div className="flex items-center space-x-3">
          <span className="text-[11px] text-[#8a8f98]">Zoom</span>
          <button
            onClick={() => setZoomScale((z) => Math.max(10, z - 5))}
            className="p-1 rounded text-[#8a8f98] hover:text-white hover:bg-white/[0.05]"
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </button>
          <input
            type="range"
            min="10"
            max="100"
            value={zoomScale}
            onChange={(e) => setZoomScale(parseInt(e.target.value))}
            className="w-24 h-1 bg-[#23252a] accent-[#d0d6e0] rounded cursor-pointer"
          />
          <button
            onClick={() => setZoomScale((z) => Math.min(100, z + 5))}
            className="p-1 rounded text-[#8a8f98] hover:text-white hover:bg-white/[0.05]"
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      <div className="flex-1 flex overflow-hidden">
        <div className="w-48 bg-[#0f1011] border-r border-white/[0.07] flex-shrink-0 flex flex-col pt-7 z-10">
          <div className="h-10 px-3 flex items-center justify-between border-b border-white/[0.06] bg-[#08090a]/60">
            <span className="text-xs font-medium text-[#8a8f98] flex items-center gap-1.5">
              <Type className="w-3.5 h-3.5 text-[#8a8f98]" /> Captions
            </span>
          </div>

          {timeline.tracks.map((track) => (
            <div
              key={track.id}
              className="h-14 px-2.5 flex flex-col justify-center gap-1 border-b border-white/[0.06] bg-[#08090a]/30"
            >
              <div className="flex items-center justify-between gap-1">
                <div className="flex items-center space-x-1.5 min-w-0">
                  {track.type === 'video' ? (
                    <Video className="w-3.5 h-3.5 text-[#8a8f98] flex-shrink-0" />
                  ) : (
                    <Music className="w-3.5 h-3.5 text-[#27a644] flex-shrink-0" />
                  )}
                  <span className="text-[11px] font-normal text-[#d0d6e0] truncate">
                    {track.name}
                  </span>
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  {track.type === 'audio' && (
                    <button
                      onClick={() => handleToggleAutoDuck(track.id)}
                      title="Auto-duck this track when dialogue plays"
                      className={`px-1 py-0.5 text-[9px] font-mono rounded border ${
                        track.autoDuck
                          ? 'bg-[#02b8cc]/20 border-[#02b8cc] text-[#02b8cc]'
                          : 'border-white/[0.08] text-[#62666d] hover:text-white'
                      }`}
                    >
                      D
                    </button>
                  )}
                  <button
                    onClick={() => handleToggleTrackSolo(track.id)}
                    title="Solo track"
                    className={`px-1 py-0.5 text-[9px] font-mono rounded border ${
                      track.solo
                        ? 'bg-[#e4f222] border-[#e4f222] text-[#08090a] font-bold'
                        : 'border-white/[0.08] text-[#62666d] hover:text-white'
                    }`}
                  >
                    S
                  </button>
                  <button
                    onClick={() => handleToggleTrackMute(track.id)}
                    title="Mute track"
                    className={`p-0.5 rounded ${
                      track.muted ? 'text-[#eb5757] bg-[#eb5757]/10' : 'text-[#62666d] hover:text-[#d0d6e0]'
                    }`}
                  >
                    {track.muted ? <VolumeX className="w-3 h-3" /> : <Volume2 className="w-3 h-3" />}
                  </button>
                  {track.type === 'audio' && (
                    <button
                      onClick={() => handleRemoveAudioTrack(track.id)}
                      disabled={audioTrackCount <= MIN_AUDIO_TRACKS}
                      title={
                        audioTrackCount <= MIN_AUDIO_TRACKS
                          ? 'At least 1 audio track is required'
                          : 'Remove audio track'
                      }
                      className="p-0.5 rounded text-[#62666d] hover:text-[#eb5757] hover:bg-[#eb5757]/10 disabled:opacity-25 disabled:cursor-not-allowed disabled:hover:text-[#62666d] disabled:hover:bg-transparent"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  )}
                </div>
              </div>

              <div className="flex items-center gap-1.5">
                <input
                  type="range"
                  min="0"
                  max="1.5"
                  step="0.05"
                  value={track.volume ?? 1.0}
                  onChange={(e) => handleTrackVolumeChange(track.id, parseFloat(e.target.value))}
                  title={`Track Volume: ${Math.round((track.volume ?? 1.0) * 100)}%`}
                  className="w-full h-1 bg-[#23252a] accent-[#27a644] rounded cursor-pointer"
                />
              </div>
            </div>
          ))}
        </div>

        <div
          ref={timelineRef}
          onMouseDown={handleMouseDownScrub}
          onMouseMove={handleMouseMoveScrub}
          onMouseUp={handleMouseUpScrub}
          className="flex-1 overflow-x-auto overflow-y-hidden relative timeline-grid cursor-pointer bg-[#08090a]"
        >
          <div
            className="relative min-h-full"
            style={{ width: `${secondsToPx(displayLength)}px` }}
          >
            <div className="h-7 border-b border-white/[0.07] bg-[#0f1011] flex items-end relative select-none">
              {rulerTicks.map((sec) => (
                <div
                  key={sec}
                  className="absolute top-0 flex flex-col items-center"
                  style={{ left: `${secondsToPx(sec)}px` }}
                >
                  <div className="h-2 w-px bg-white/[0.12] mt-1" />
                  {sec % 5 === 0 && (
                    <span className="text-[9px] font-mono text-[#62666d] mt-0.5">
                      {sec}s
                    </span>
                  )}
                </div>
              ))}
            </div>

            <div
              className="absolute top-0 bottom-0 w-px bg-[#e4f222] z-30 pointer-events-none"
              style={{ left: `${secondsToPx(currentTime)}px` }}
            >
              <div className="w-2.5 h-2.5 bg-[#e4f222] transform -translate-x-[4.5px] rotate-45 rounded-[2px]" />
            </div>

            <div className="h-10 border-b border-white/[0.05] relative bg-white/[0.01]">
              {timeline.textOverlays.map((overlay) => {
                const isSelected = overlay.id === selectedTextOverlayId;
                const width = secondsToPx(overlay.end - overlay.start);
                const left = secondsToPx(overlay.start);

                return (
                  <div
                    key={overlay.id}
                    onClick={(e) => {
                      e.stopPropagation();
                      onSelectTextOverlay(overlay.id);
                      onSelectClip(null);
                    }}
                    className={`absolute top-1 bottom-1 rounded-md px-2 flex items-center justify-between text-xs font-medium border cursor-pointer truncate ${
                      isSelected
                        ? 'bg-[#161718] text-white border-[#e4f222]'
                        : 'bg-[#161718]/80 text-[#d0d6e0] border-white/[0.1] hover:border-white/[0.22]'
                    }`}
                    style={{ left: `${left}px`, width: `${width}px` }}
                  >
                    <span className="truncate">{overlay.text}</span>
                  </div>
                );
              })}
            </div>

            {timeline.tracks.map((track) => (
              <div
                key={track.id}
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => handleTrackDrop(e, track.type)}
                className="h-14 border-b border-white/[0.05] relative group/track"
              >
                {track.clips.map((clip) => {
                  const isSelected = clip.id === selectedClipId;
                  const isDraggingThisClip = dragState?.clipId === clip.id;
                  const width = secondsToPx(clip.duration);
                  const left = secondsToPx(clip.start);
                  const isVideo = clip.type === 'video';

                  return (
                    <div
                      key={clip.id}
                      onMouseDown={(e) => handleClipMouseDown(e, clip, track.id, 'move')}
                      className={`clip-box absolute top-1.5 bottom-1.5 rounded-md border flex flex-col justify-between p-1.5 cursor-grab active:cursor-grabbing ${
                        isDraggingThisClip
                          ? 'scale-[0.98] border-[#e4f222] bg-[#161718] text-white z-40 opacity-90'
                          : isSelected
                          ? 'border-[#e4f222] z-20 ' +
                            (isVideo ? 'bg-[#161718] text-white' : 'bg-[#27a644]/20 text-white')
                          : isVideo
                          ? 'bg-[#161718] border-white/[0.1] text-[#d0d6e0] hover:border-white/[0.22]'
                          : 'bg-[#27a644]/10 border-[#27a644]/30 text-[#d0d6e0] hover:border-[#27a644]/60'
                      }`}
                      style={{ left: `${left}px`, width: `${width}px` }}
                    >
                      <div
                        onMouseDown={(e) => handleClipMouseDown(e, clip, track.id, 'trim-start')}
                        title="Drag to trim start"
                        className="absolute left-0 top-0 bottom-0 w-2 bg-white/10 hover:bg-white/30 cursor-ew-resize rounded-l flex items-center justify-center z-10"
                      >
                        <div className="w-0.5 h-3 bg-white/50 rounded-full" />
                      </div>

                      {(() => {
                        const peaks = waveforms[clip.fileId];
                        if (!peaks || peaks.length === 0) return null;
                        return (
                          <svg
                            viewBox={`0 0 ${peaks.length} 24`}
                            preserveAspectRatio="none"
                            className="absolute inset-x-2 bottom-1 h-5 pointer-events-none opacity-45"
                          >
                            {peaks.map((pk, pIdx) => {
                              const h = Math.max(1.5, pk * 22);
                              return (
                                <rect
                                  key={pIdx}
                                  x={pIdx}
                                  y={24 - h}
                                  width={0.75}
                                  height={h}
                                  fill={isVideo ? '#8a8f98' : '#27a644'}
                                />
                              );
                            })}
                          </svg>
                        );
                      })()}

                      {clip.keyframes?.volume && clip.keyframes.volume.length > 0 && (
                        <svg
                          viewBox={`0 0 ${Math.max(1, clip.duration)} 2`}
                          preserveAspectRatio="none"
                          className="absolute inset-0 w-full h-full pointer-events-none"
                        >
                          <polyline
                            fill="none"
                            stroke="#e4f222"
                            strokeWidth="0.06"
                            points={[...clip.keyframes.volume]
                              .sort((a, b) => a.time - b.time)
                              .map((k) => `${k.time},${Math.max(0.05, 2 - Math.min(2, k.value))}`)
                              .join(' ')}
                          />
                        </svg>
                      )}

                      <div className="relative z-10 flex items-center justify-between text-xs font-medium truncate px-1.5">
                        <span className="truncate flex items-center gap-1">
                          <GripHorizontal className="w-3 h-3 opacity-50 flex-shrink-0" />
                          {clip.linkedClipId && (
                            <Link2 className="w-3 h-3 text-[#e4f222] flex-shrink-0" aria-label="Linked A/V" />
                          )}
                          {clip.aiReason && (
                            <span
                              title={clip.aiReason}
                              className="text-[9px] font-mono font-medium px-1 rounded bg-[#6366f1]/20 text-[#d0d6e0] border border-[#6366f1]/40 flex-shrink-0"
                            >
                              AI
                            </span>
                          )}
                          <span>{clip.name}</span>
                        </span>
                        <div className="flex items-center gap-1 flex-shrink-0">
                          {clip.volume === 0 && (
                            <span
                              title="Clip audio muted"
                              className="text-[9px] font-mono px-1 rounded bg-[#eb5757]/20 text-[#eb5757] border border-[#eb5757]/40 flex items-center gap-0.5"
                            >
                              <VolumeX className="w-2.5 h-2.5" />
                            </span>
                          )}
                          {clip.speed && clip.speed !== 1.0 && (
                            <span className="text-[10px] font-mono bg-dark-900/60 px-1 rounded">
                              {clip.speed}x
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="relative z-10 flex items-center justify-between text-[10px] font-mono opacity-80 px-1.5">
                        <span>{clip.duration.toFixed(1)}s</span>
                        {clip.filter && clip.filter !== 'none' && (
                          <span className="uppercase bg-black/40 px-1 rounded">
                            {clip.filter}
                          </span>
                        )}
                      </div>

                      {(clip.fadeIn || 0) > 0 && (
                        <div
                          className="absolute left-0 top-0 bottom-0 bg-gradient-to-r from-[#e4f222]/25 to-transparent pointer-events-none rounded-l"
                          style={{ width: `${Math.min(width / 2, secondsToPx(clip.fadeIn || 0))}px` }}
                        />
                      )}
                      {(clip.fadeOut || 0) > 0 && (
                        <div
                          className="absolute right-0 top-0 bottom-0 bg-gradient-to-l from-[#e4f222]/25 to-transparent pointer-events-none rounded-r"
                          style={{ width: `${Math.min(width / 2, secondsToPx(clip.fadeOut || 0))}px` }}
                        />
                      )}
                      <div
                        onMouseDown={(e) => handleClipMouseDown(e, clip, track.id, 'fade-in')}
                        title="Drag right to adjust Fade In"
                        className="absolute top-0 w-2.5 h-2.5 rounded-br bg-[#e4f222]/70 hover:bg-[#e4f222] cursor-ew-resize z-20"
                        style={{ left: `${Math.min(width / 2 - 4, Math.max(4, secondsToPx(clip.fadeIn || 0)))}px` }}
                      />
                      <div
                        onMouseDown={(e) => handleClipMouseDown(e, clip, track.id, 'fade-out')}
                        title="Drag left to adjust Fade Out"
                        className="absolute top-0 w-2.5 h-2.5 rounded-bl bg-[#e4f222]/70 hover:bg-[#e4f222] cursor-ew-resize z-20"
                        style={{ right: `${Math.min(width / 2 - 4, Math.max(4, secondsToPx(clip.fadeOut || 0)))}px` }}
                      />

                      <div
                        onMouseDown={(e) => handleClipMouseDown(e, clip, track.id, 'trim-end')}
                        title="Drag to trim end"
                        className="absolute right-0 top-0 bottom-0 w-2.5 bg-white/20 hover:bg-white/50 cursor-ew-resize rounded-r-md transition-colors flex items-center justify-center z-10"
                      >
                        <div className="w-0.5 h-3 bg-white/60 rounded-full" />
                      </div>
                    </div>
                  );
                })}

                {track.type === 'video' &&
                  onSelectTransitionSeam &&
                  [...track.clips]
                    .sort((a, b) => a.start - b.start)
                    .map((clip, idx, arr) => {
                      const nextClip = arr[idx + 1];
                      if (!nextClip) return null;
                      const seamTime = clip.start + clip.duration;
                      const gap = nextClip.start - seamTime;
                      if (gap > 0.25) return null;

                      const existingTx = (timeline.transitions || []).find(
                        (t) => t.fromClipId === clip.id && t.toClipId === nextClip.id
                      );
                      const isTxSelected =
                        selectedTransitionSeam?.fromClipId === clip.id &&
                        selectedTransitionSeam?.toClipId === nextClip.id;
                      const preset = getTransitionPreset(existingTx?.type || 'cut');
                      const isCut = !existingTx || existingTx.type === 'cut';

                      return (
                        <button
                          key={`tx_${clip.id}_${nextClip.id}`}
                          type="button"
                          onMouseDown={(e) => e.stopPropagation()}
                          onClick={(e) => {
                            e.stopPropagation();
                            onSelectTransitionSeam({ fromClipId: clip.id, toClipId: nextClip.id });
                          }}
                          title={`Transition: ${preset.label}${!isCut && existingTx ? ` (${existingTx.duration}s)` : ''}`}
                          className={`absolute top-1/2 -translate-y-1/2 -translate-x-1/2 z-30 px-1.5 py-0.5 rounded text-[9px] font-mono border transition-colors whitespace-nowrap ${
                            isTxSelected
                              ? 'bg-[#e4f222] text-[#08090a] border-[#e4f222] font-semibold shadow-md'
                              : isCut
                              ? 'bg-[#0f1011] text-[#8a8f98] border-white/[0.18] hover:border-white/40 hover:text-white'
                              : 'bg-[#6366f1]/90 text-white border-[#8b5cf6] hover:bg-[#6366f1]'
                          }`}
                          style={{ left: `${secondsToPx((seamTime + nextClip.start) / 2)}px` }}
                        >
                          {preset.shortLabel}
                        </button>
                      );
                    })}
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};
