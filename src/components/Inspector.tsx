import React, { useState } from 'react';
import { Sliders, Type, Volume2, VolumeX, Gauge, Palette, Clock, Move, Sparkles, Search, Wand2, Crosshair, Diamond, Trash2 } from 'lucide-react';
import {
  TimelineSchema,
  Clip,
  TextOverlay,
  MediaFileMetadata,
  Transition,
  TransitionType,
  TransitionDirection,
  AudioCrossfadeCurve,
  KeyframeProperty,
  KeyframePoint,
  KeyframeInterpolation,
  EasingSpec
} from '../types';
import { TRANSITION_PRESETS, getTransitionPreset } from '../constants/transitions';
import { getDefaultTransitionEasing, getDefaultKeyframeEasing, evaluateKeyframes } from '../utils/easing';
import { EasingPicker } from './EasingPicker';
import { GlassBoxPanel } from './GlassBoxPanel';
import { SearchToEditPanel } from './SearchToEditPanel';

interface InspectorProps {
  timeline: TimelineSchema;
  mediaFiles: MediaFileMetadata[];
  currentTime?: number;
  selectedClipId: string | null;
  selectedTextOverlayId: string | null;
  selectedTransitionSeam?: { fromClipId: string; toClipId: string } | null;
  onUpdateTimeline: (updatedTimeline: TimelineSchema) => void;
  onJumpToTime: (time: number) => void;
}

export const Inspector: React.FC<InspectorProps> = ({
  timeline,
  mediaFiles,
  currentTime = 0,
  selectedClipId,
  selectedTextOverlayId,
  selectedTransitionSeam,
  onUpdateTimeline,
  onJumpToTime
}) => {
  const [activeTab, setActiveTab] = useState<'props' | 'glassbox' | 'search'>('props');
  const [activeKfProp, setActiveKfProp] = useState<KeyframeProperty>('opacity');
  let selectedClip: Clip | null = null;
  let selectedTrackId: string | null = null;

  for (const track of timeline.tracks) {
    const clip = track.clips.find((c) => c.id === selectedClipId);
    if (clip) {
      selectedClip = clip;
      selectedTrackId = track.id;
      break;
    }
  }

  const selectedTextOverlay = timeline.textOverlays.find(
    (t) => t.id === selectedTextOverlayId
  );

  const handleClipSpeedChange = (speed: number) => {
    if (!selectedClip || !selectedTrackId) return;
    const newTracks = timeline.tracks.map((t) => {
      if (t.id !== selectedTrackId) return t;
      return {
        ...t,
        clips: t.clips.map((c) => (c.id === selectedClipId ? { ...c, speed } : c))
      };
    });
    onUpdateTimeline({ ...timeline, tracks: newTracks });
  };

  const handleClipVolumeChange = (volume: number) => {
    if (!selectedClip || !selectedTrackId) return;
    const newTracks = timeline.tracks.map((t) => {
      if (t.id !== selectedTrackId) return t;
      return {
        ...t,
        clips: t.clips.map((c) => (c.id === selectedClipId ? { ...c, volume } : c))
      };
    });
    onUpdateTimeline({ ...timeline, tracks: newTracks });
  };

  const handleClipFilterChange = (filter: any) => {
    if (!selectedClip || !selectedTrackId) return;
    const newTracks = timeline.tracks.map((t) => {
      if (t.id !== selectedTrackId) return t;
      return {
        ...t,
        clips: t.clips.map((c) => (c.id === selectedClipId ? { ...c, filter } : c))
      };
    });
    onUpdateTimeline({ ...timeline, tracks: newTracks });
  };

  const handleClipFadeChange = (field: 'fadeIn' | 'fadeOut', value: number) => {
    if (!selectedClip || !selectedTrackId) return;
    const clamped = Math.max(0, Math.min(selectedClip.duration / 2, value));
    const newTracks = timeline.tracks.map((t) => {
      if (t.id !== selectedTrackId) return t;
      return {
        ...t,
        clips: t.clips.map((c) => (c.id === selectedClipId ? { ...c, [field]: clamped } : c))
      };
    });
    onUpdateTimeline({ ...timeline, tracks: newTracks });
  };

  const handleNudgeTrimIn = (deltaSec: number) => {
    if (!selectedClip || !selectedTrackId) return;
    const media = mediaFiles.find((m) => m.id === selectedClip.fileId);
    const maxSource = media?.duration || selectedClip.duration + 10;
    const nextTrimIn = Math.max(0, Math.min(maxSource - 0.2, (selectedClip.trimIn || 0) + deltaSec));
    const newTracks = timeline.tracks.map((t) => {
      if (t.id !== selectedTrackId) return t;
      return {
        ...t,
        clips: t.clips.map((c) =>
          c.id === selectedClipId
            ? {
                ...c,
                trimIn: Math.round(nextTrimIn * 100) / 100,
                trimOut: Math.round((nextTrimIn + c.duration * (c.speed || 1)) * 100) / 100
              }
            : c
        )
      };
    });
    onUpdateTimeline({ ...timeline, tracks: newTracks });
    onJumpToTime(selectedClip.start);
  };

  const allClips = timeline.tracks.flatMap((t) => t.clips);
  const seamFromClip = selectedTransitionSeam
    ? allClips.find((c) => c.id === selectedTransitionSeam.fromClipId)
    : undefined;
  const seamToClip = selectedTransitionSeam
    ? allClips.find((c) => c.id === selectedTransitionSeam.toClipId)
    : undefined;
  const activeTransition: Transition | undefined = selectedTransitionSeam
    ? (timeline.transitions || []).find(
        (t) =>
          t.fromClipId === selectedTransitionSeam.fromClipId &&
          t.toClipId === selectedTransitionSeam.toClipId
      )
    : undefined;

  const upsertTransition = (patch: Partial<Transition>) => {
    if (!selectedTransitionSeam) return;
    const { fromClipId, toClipId } = selectedTransitionSeam;
    const existingList = timeline.transitions || [];
    const existingIdx = existingList.findIndex(
      (t) => t.fromClipId === fromClipId && t.toClipId === toClipId
    );

    const nextType: TransitionType = patch.type ?? activeTransition?.type ?? 'cut';
    if (nextType === 'cut') {
      const filtered = existingList.filter(
        (t) => !(t.fromClipId === fromClipId && t.toClipId === toClipId)
      );
      onUpdateTimeline({ ...timeline, transitions: filtered });
      return;
    }

    const preset = getTransitionPreset(nextType);
    const maxAllowedDur = Math.max(
      0.1,
      Math.min(
        2.5,
        ((seamFromClip?.duration || 2) * 0.9),
        ((seamToClip?.duration || 2) * 0.9)
      )
    );
    const rawDuration = patch.duration ?? activeTransition?.duration ?? preset.defaultDuration;
    const safeDuration = Math.round(Math.min(maxAllowedDur, Math.max(0.1, rawDuration)) * 100) / 100;

    const updated: Transition = {
      id: activeTransition?.id || `tx_${Date.now()}`,
      type: nextType,
      fromClipId,
      toClipId,
      duration: safeDuration,
      direction: patch.direction ?? activeTransition?.direction ?? 'left',
      audioCrossfade: patch.audioCrossfade ?? activeTransition?.audioCrossfade ?? 'constant_power',
      matteFileId: patch.matteFileId ?? activeTransition?.matteFileId,
      easing:
        patch.easing ??
        (patch.type && patch.type !== activeTransition?.type
          ? getDefaultTransitionEasing(nextType)
          : activeTransition?.easing ?? getDefaultTransitionEasing(nextType))
    };

    const nextTransitions =
      existingIdx >= 0
        ? existingList.map((t, i) => (i === existingIdx ? updated : t))
        : [...existingList, updated];

    onUpdateTimeline({ ...timeline, transitions: nextTransitions });
  };

  const KEYFRAME_DEFAULTS: Record<KeyframeProperty, { label: string; defaultVal: number; min: number; max: number; step: number }> = {
    volume: { label: 'Volume', defaultVal: 1, min: 0, max: 2, step: 0.05 },
    opacity: { label: 'Opacity', defaultVal: 1, min: 0, max: 1, step: 0.05 },
    x: { label: 'Pos X %', defaultVal: 0, min: -100, max: 100, step: 1 },
    y: { label: 'Pos Y %', defaultVal: 0, min: -100, max: 100, step: 1 },
    scale: { label: 'Scale', defaultVal: 1, min: 0.1, max: 3, step: 0.05 },
    rotation: { label: 'Rotate °', defaultVal: 0, min: -360, max: 360, step: 5 }
  };

  const updateSelectedClipField = (patch: Partial<Clip>) => {
    if (!selectedClip || !selectedTrackId) return;
    const newTracks = timeline.tracks.map((t) => {
      if (t.id !== selectedTrackId) return t;
      return {
        ...t,
        clips: t.clips.map((c) => (c.id === selectedClipId ? { ...c, ...patch } : c))
      };
    });
    onUpdateTimeline({ ...timeline, tracks: newTracks });
  };

  const handleExtractAudio = () => {
    if (!selectedClip || selectedClip.type !== 'video') return;
    const audioClipId = `clip_audio_${Date.now()}`;
    const extractedClip: Clip = {
      id: audioClipId,
      fileId: selectedClip.fileId,
      name: `${selectedClip.name} (Audio)`,
      type: 'audio',
      start: selectedClip.start,
      duration: selectedClip.duration,
      trimIn: selectedClip.trimIn,
      trimOut: selectedClip.trimOut,
      volume: selectedClip.volume ?? 1.0,
      pan: selectedClip.pan ?? 0,
      speed: selectedClip.speed ?? 1.0,
      fadeIn: selectedClip.fadeIn,
      fadeOut: selectedClip.fadeOut,
      linkedClipId: selectedClip.id
    };

    const existingAudioTrackIdx = timeline.tracks.findIndex((t) => t.type === 'audio');
    const nextTracks = timeline.tracks.map((t, idx) => {
      if (t.id === selectedTrackId) {
        return {
          ...t,
          clips: t.clips.map((c) =>
            c.id === selectedClip.id ? { ...c, linkedClipId: audioClipId, volume: 0 } : c
          )
        };
      }
      if (idx === existingAudioTrackIdx) {
        return { ...t, clips: [...t.clips, extractedClip] };
      }
      return t;
    });
    if (existingAudioTrackIdx === -1) {
      nextTracks.push({
        id: `track_audio_${Date.now()}`,
        type: 'audio',
        name: 'Dialogue',
        role: 'dialogue',
        muted: false,
        volume: 1.0,
        clips: [extractedClip]
      });
    }
    onUpdateTimeline({ ...timeline, tracks: nextTracks });
  };

  const handleToggleUnlink = () => {
    if (!selectedClip?.linkedClipId) return;
    const partnerId = selectedClip.linkedClipId;
    const nextTracks = timeline.tracks.map((t) => ({
      ...t,
      clips: t.clips.map((c) =>
        c.id === selectedClip.id || c.id === partnerId ? { ...c, linkedClipId: undefined } : c
      )
    }));
    onUpdateTimeline({ ...timeline, tracks: nextTracks });
  };

  const updateClipKeyframes = (prop: KeyframeProperty, nextList: KeyframePoint[]) => {
    if (!selectedClip || !selectedTrackId) return;
    const sorted = [...nextList].sort((a, b) => a.time - b.time);
    const newTracks = timeline.tracks.map((t) => {
      if (t.id !== selectedTrackId) return t;
      return {
        ...t,
        clips: t.clips.map((c) =>
          c.id === selectedClipId
            ? { ...c, keyframes: { ...(c.keyframes || {}), [prop]: sorted } }
            : c
        )
      };
    });
    onUpdateTimeline({ ...timeline, tracks: newTracks });
  };

  const handleAddKeyframeAtPlayhead = (prop: KeyframeProperty) => {
    if (!selectedClip) return;
    const relTime = Math.round(
      Math.max(0, Math.min(selectedClip.duration, currentTime - selectedClip.start)) * 100
    ) / 100;
    const existing = selectedClip.keyframes?.[prop] ?? [];
    const currentVal =
      Math.round(
        evaluateKeyframes(existing, relTime, prop, KEYFRAME_DEFAULTS[prop].defaultVal) * 100
      ) / 100;
    const existingIdx = existing.findIndex((k) => Math.abs(k.time - relTime) < 0.04);
    if (existingIdx >= 0) {
      updateClipKeyframes(
        prop,
        existing.map((k, idx) => (idx === existingIdx ? { ...k, value: currentVal } : k))
      );
      return;
    }
    const newKf: KeyframePoint = {
      id: `kf_${Date.now()}`,
      time: relTime,
      value: currentVal,
      interpolation: 'ease',
      easing: getDefaultKeyframeEasing(prop)
    };
    updateClipKeyframes(prop, [...existing, newKf]);
  };

  const handleTextChange = (field: keyof TextOverlay, value: any) => {
    if (!selectedTextOverlayId) return;
    const newOverlays = timeline.textOverlays.map((t) =>
      t.id === selectedTextOverlayId ? { ...t, [field]: value } : t
    );
    onUpdateTimeline({ ...timeline, textOverlays: newOverlays });
  };

  return (
    <div className="w-80 bg-[#0f1011] border-l border-white/[0.07] flex flex-col h-full select-none">
      <div className="p-2.5 border-b border-white/[0.07] grid grid-cols-3 gap-1.5 bg-[#08090a]">
        <button
          onClick={() => setActiveTab('props')}
          className={`ui-press flex items-center justify-center gap-1.5 py-1.5 px-2.5 rounded-md text-xs font-medium ${
            activeTab === 'props'
              ? 'bg-[#161718] text-white border border-white/[0.08]'
              : 'text-[#8a8f98] hover:text-[#d0d6e0] border border-transparent'
          }`}
        >
          <Sliders className="w-3.5 h-3.5" />
          <span>Props</span>
        </button>

        <button
          onClick={() => setActiveTab('glassbox')}
          className={`ui-press flex items-center justify-center gap-1.5 py-1.5 px-2.5 rounded-md text-xs font-medium ${
            activeTab === 'glassbox'
              ? 'bg-[#161718] text-white border border-white/[0.08]'
              : 'text-[#8a8f98] hover:text-[#d0d6e0] border border-transparent'
          }`}
        >
          <Sparkles className={`w-3.5 h-3.5 ${activeTab === 'glassbox' ? 'text-[#e4f222]' : ''}`} />
          <span>Glass-Box</span>
        </button>

        <button
          onClick={() => setActiveTab('search')}
          className={`ui-press flex items-center justify-center gap-1.5 py-1.5 px-2.5 rounded-md text-xs font-medium ${
            activeTab === 'search'
              ? 'bg-[#161718] text-white border border-white/[0.08]'
              : 'text-[#8a8f98] hover:text-[#d0d6e0] border border-transparent'
          }`}
        >
          <Search className={`w-3.5 h-3.5 ${activeTab === 'search' ? 'text-[#e4f222]' : ''}`} />
          <span>Search</span>
        </button>
      </div>

      <div className="flex-1 overflow-y-auto p-4 space-y-5">
        {activeTab === 'glassbox' ? (
          <GlassBoxPanel
            timeline={timeline}
            mediaFiles={mediaFiles}
            selectedClipId={selectedClipId}
            onUpdateTimeline={onUpdateTimeline}
            onJumpToTime={onJumpToTime}
          />
        ) : activeTab === 'search' ? (
          <SearchToEditPanel
            timeline={timeline}
            mediaFiles={mediaFiles}
            onUpdateTimeline={onUpdateTimeline}
            onJumpToTime={onJumpToTime}
          />
        ) : selectedClip ? (
          <>
            <div className="linear-card p-3">
              <span className="text-[10px] font-mono text-[#8a8f98] uppercase tracking-wider">
                Selected Clip
              </span>
              <p className="text-sm font-medium text-white truncate mt-0.5">
                {selectedClip.name}
              </p>
              {selectedClip.aiReason && (
                <div className="mt-2 p-2 rounded-md bg-white/[0.04] border border-white/[0.08] text-[11px] text-[#d0d6e0] flex items-start gap-1.5">
                  <Sparkles className="w-3.5 h-3.5 text-[#e4f222] shrink-0 mt-0.5" />
                  <span>{selectedClip.aiReason}</span>
                </div>
              )}
            </div>

            <div className="space-y-2">
              <label className="text-xs font-medium text-[#d0d6e0] flex items-center justify-between">
                <span className="flex items-center space-x-1.5">
                  <Gauge className="w-3.5 h-3.5 text-[#8a8f98]" />
                  <span>Playback Speed</span>
                </span>
                <span className="font-mono text-white">{selectedClip.speed || 1.0}x</span>
              </label>

              <div className="grid grid-cols-4 gap-1.5">
                {[0.5, 1.0, 1.5, 2.0].map((s) => (
                  <button
                    key={s}
                    onClick={() => handleClipSpeedChange(s)}
                    className={`ui-press py-1.5 text-xs font-mono rounded-md border ${
                      (selectedClip?.speed || 1.0) === s
                        ? 'bg-[#161718] border-white/25 text-white font-medium'
                        : 'bg-[#08090a] border-white/[0.08] text-[#8a8f98] hover:text-[#d0d6e0]'
                    }`}
                  >
                    {s}x
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-2">
              <div className="text-xs font-medium text-[#d0d6e0] flex items-center justify-between">
                <span className="flex items-center space-x-1.5">
                  {(selectedClip.volume ?? 1.0) === 0 ? (
                    <VolumeX className="w-3.5 h-3.5 text-[#eb5757]" />
                  ) : (
                    <Volume2 className="w-3.5 h-3.5 text-[#8a8f98]" />
                  )}
                  <span>Volume Level</span>
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      handleClipVolumeChange((selectedClip.volume ?? 1.0) === 0 ? 1.0 : 0)
                    }
                    title={(selectedClip.volume ?? 1.0) === 0 ? 'Unmute clip audio' : 'Turn off clip audio'}
                    className={`ui-press px-1.5 py-0.5 text-[10px] font-mono rounded border flex items-center gap-1 ${
                      (selectedClip.volume ?? 1.0) === 0
                        ? 'bg-[#eb5757]/15 border-[#eb5757]/50 text-[#eb5757]'
                        : 'bg-[#08090a] border-white/[0.08] text-[#8a8f98] hover:text-white'
                    }`}
                  >
                    {(selectedClip.volume ?? 1.0) === 0 ? (
                      <>
                        <VolumeX className="w-3 h-3" />
                        <span>Muted</span>
                      </>
                    ) : (
                      <>
                        <Volume2 className="w-3 h-3" />
                        <span>Mute</span>
                      </>
                    )}
                  </button>
                  <span className="font-mono text-[#8a8f98]">
                    {Math.round((selectedClip.volume ?? 1.0) * 100)}%
                  </span>
                </div>
              </div>
              <input
                type="range"
                min="0"
                max="2.0"
                step="0.05"
                value={selectedClip.volume ?? 1.0}
                onChange={(e) => handleClipVolumeChange(parseFloat(e.target.value))}
                className="w-full h-1.5 bg-[#23252a] accent-[#d0d6e0] rounded cursor-pointer"
              />
            </div>

            <div className="space-y-2">
              <label className="text-xs font-medium text-[#d0d6e0] flex items-center justify-between">
                <span>Pan (L / R)</span>
                <button
                  type="button"
                  onClick={() => updateSelectedClipField({ pan: 0 })}
                  className="font-mono text-[11px] text-[#8a8f98] hover:text-white"
                  title="Reset pan to center"
                >
                  {(selectedClip.pan ?? 0) === 0
                    ? 'Center'
                    : (selectedClip.pan ?? 0) < 0
                    ? `L ${Math.round(Math.abs(selectedClip.pan ?? 0) * 100)}%`
                    : `R ${Math.round((selectedClip.pan ?? 0) * 100)}%`}
                </button>
              </label>
              <input
                type="range"
                min="-1"
                max="1"
                step="0.05"
                value={selectedClip.pan ?? 0}
                onChange={(e) => updateSelectedClipField({ pan: parseFloat(e.target.value) })}
                className="w-full h-1.5 bg-[#23252a] accent-[#02b8cc] rounded cursor-pointer"
              />
            </div>

            <div className="space-y-3 pt-2 border-t border-white/[0.07]">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-[#d0d6e0]">Audio Processing</span>
                <span className="text-[10px] font-mono text-[#62666d]">Pitch-Preserved</span>
              </div>

              <div className="space-y-1">
                <div className="flex justify-between text-[11px] text-[#8a8f98]">
                  <span>High-Pass Filter</span>
                  <span className="font-mono text-white">
                    {selectedClip.eq?.highPassHz ? `${selectedClip.eq.highPassHz}Hz` : 'Off'}
                  </span>
                </div>
                <div className="grid grid-cols-4 gap-1">
                  {[0, 80, 120, 200].map((hz) => (
                    <button
                      key={hz}
                      type="button"
                      onClick={() =>
                        updateSelectedClipField({
                          eq: { ...(selectedClip.eq || {}), highPassHz: hz }
                        })
                      }
                      className={`py-1 text-[10px] font-mono rounded border ${
                        (selectedClip.eq?.highPassHz || 0) === hz
                          ? 'bg-[#161718] border-white/30 text-white'
                          : 'bg-[#08090a] border-white/[0.08] text-[#8a8f98]'
                      }`}
                    >
                      {hz === 0 ? 'Off' : `${hz}Hz`}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div className="space-y-1">
                  <div className="flex justify-between text-[10px] text-[#8a8f98]">
                    <span>Bass</span>
                    <span className="font-mono text-white">{selectedClip.eq?.bassDb ?? 0}dB</span>
                  </div>
                  <input
                    type="range"
                    min="-12"
                    max="12"
                    step="1"
                    value={selectedClip.eq?.bassDb ?? 0}
                    onChange={(e) =>
                      updateSelectedClipField({
                        eq: { ...(selectedClip.eq || {}), bassDb: parseFloat(e.target.value) }
                      })
                    }
                    className="w-full h-1 bg-[#23252a] accent-[#d0d6e0] rounded cursor-pointer"
                  />
                </div>
                <div className="space-y-1">
                  <div className="flex justify-between text-[10px] text-[#8a8f98]">
                    <span>Treble</span>
                    <span className="font-mono text-white">{selectedClip.eq?.trebleDb ?? 0}dB</span>
                  </div>
                  <input
                    type="range"
                    min="-12"
                    max="12"
                    step="1"
                    value={selectedClip.eq?.trebleDb ?? 0}
                    onChange={(e) =>
                      updateSelectedClipField({
                        eq: { ...(selectedClip.eq || {}), trebleDb: parseFloat(e.target.value) }
                      })
                    }
                    className="w-full h-1 bg-[#23252a] accent-[#d0d6e0] rounded cursor-pointer"
                  />
                </div>
              </div>

              <div className="space-y-1">
                <span className="text-[11px] text-[#8a8f98]">Loudness Normalize (Export)</span>
                <div className="grid grid-cols-3 gap-1">
                  {(
                    [
                      { id: 'none', label: 'Off' },
                      { id: 'lufs14', label: '-14 LUFS' },
                      { id: 'peak', label: 'Peak' }
                    ] as const
                  ).map((mode) => (
                    <button
                      key={mode.id}
                      type="button"
                      onClick={() => updateSelectedClipField({ normalize: mode.id })}
                      className={`py-1 text-[10px] font-mono rounded border ${
                        (selectedClip.normalize || 'none') === mode.id
                          ? 'bg-[#161718] border-[#e4f222] text-white'
                          : 'bg-[#08090a] border-white/[0.08] text-[#8a8f98]'
                      }`}
                    >
                      {mode.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => updateSelectedClipField({ reverse: !selectedClip.reverse })}
                  className={`flex-1 py-1.5 text-[11px] rounded border ${
                    selectedClip.reverse
                      ? 'bg-[#6366f1]/20 border-[#6366f1] text-white'
                      : 'bg-[#08090a] border-white/[0.08] text-[#8a8f98] hover:text-white'
                  }`}
                >
                  {selectedClip.reverse ? 'Reverse Audio: ON' : 'Reverse Audio'}
                </button>

                {selectedClip.type === 'video' && !selectedClip.linkedClipId && (
                  <button
                    type="button"
                    onClick={handleExtractAudio}
                    className="flex-1 py-1.5 text-[11px] rounded border bg-[#08090a] border-white/[0.08] text-[#d0d6e0] hover:border-white/25"
                  >
                    Extract Audio
                  </button>
                )}

                {selectedClip.linkedClipId && (
                  <button
                    type="button"
                    onClick={handleToggleUnlink}
                    className="flex-1 py-1.5 text-[11px] rounded border bg-[#e4f222]/15 border-[#e4f222]/40 text-[#e4f222]"
                  >
                    Unlink A/V
                  </button>
                )}
              </div>
            </div>

            {selectedClip.type === 'video' && (
              <div className="space-y-2">
                <label className="text-xs font-medium text-[#d0d6e0] flex items-center space-x-1.5">
                  <Palette className="w-3.5 h-3.5 text-[#8a8f98]" />
                  <span>Color Filter (FFmpeg Filter)</span>
                </label>

                <div className="grid grid-cols-2 gap-1.5">
                  {[
                    { id: 'none', label: 'Normal' },
                    { id: 'grayscale', label: 'Grayscale' },
                    { id: 'sepia', label: 'Sepia Vintage' },
                    { id: 'invert', label: 'Negative' },
                    { id: 'bright', label: 'Vibrant' },
                    { id: 'contrast', label: 'High Contrast' }
                  ].map((f) => (
                    <button
                      key={f.id}
                      onClick={() => handleClipFilterChange(f.id)}
                      className={`ui-press p-2 text-xs text-left rounded-md border ${
                        (selectedClip?.filter || 'none') === f.id
                          ? 'bg-[#161718] border-white/25 text-white font-medium'
                          : 'bg-[#08090a] border-white/[0.08] text-[#8a8f98] hover:text-[#d0d6e0]'
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="space-y-3 pt-2 border-t border-white/[0.07]">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-[#d0d6e0]">Edge Fades (Video & Audio)</span>
                <span className="text-[10px] font-mono text-[#8a8f98]">Clip Edges</span>
              </div>

              <div className="space-y-1.5">
                <div className="flex justify-between text-[11px] text-[#8a8f98]">
                  <span>Fade In</span>
                  <span className="font-mono text-white">{(selectedClip.fadeIn || 0).toFixed(2)}s</span>
                </div>
                <input
                  type="range"
                  min="0"
                  max={Math.min(3, selectedClip.duration / 2).toFixed(2)}
                  step="0.05"
                  value={selectedClip.fadeIn || 0}
                  onChange={(e) => handleClipFadeChange('fadeIn', parseFloat(e.target.value))}
                  className="w-full h-1.5 bg-[#23252a] accent-[#e4f222] rounded cursor-pointer"
                />
              </div>

              <div className="space-y-1.5">
                <div className="flex justify-between text-[11px] text-[#8a8f98]">
                  <span>Fade Out</span>
                  <span className="font-mono text-white">{(selectedClip.fadeOut || 0).toFixed(2)}s</span>
                </div>
                <input
                  type="range"
                  min="0"
                  max={Math.min(3, selectedClip.duration / 2).toFixed(2)}
                  step="0.05"
                  value={selectedClip.fadeOut || 0}
                  onChange={(e) => handleClipFadeChange('fadeOut', parseFloat(e.target.value))}
                  className="w-full h-1.5 bg-[#23252a] accent-[#e4f222] rounded cursor-pointer"
                />
              </div>
            </div>

            <div className="hidden space-y-2.5 pt-2 border-t border-white/[0.07]">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-[#d0d6e0] flex items-center gap-1.5">
                    <Diamond className="w-3.5 h-3.5 text-[#e4f222]" />
                    <span>Keyframes</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => handleAddKeyframeAtPlayhead(activeKfProp)}
                    className="ui-press px-2 py-0.5 text-[10px] font-mono rounded bg-[#e4f222]/15 border border-[#e4f222]/40 text-[#e4f222] hover:bg-[#e4f222]/25"
                  >
                    + Keyframe
                  </button>
                </div>

                <div className="grid grid-cols-3 gap-1">
                  {(
                    (selectedClip.type === 'audio'
                      ? ['volume']
                      : ['volume', 'opacity', 'x', 'y', 'scale', 'rotation']) as KeyframeProperty[]
                  ).map((prop) => {
                    const count = selectedClip.keyframes?.[prop]?.length || 0;
                    return (
                      <button
                        key={prop}
                        type="button"
                        onClick={() => setActiveKfProp(prop)}
                        className={`ui-press py-1 px-1 text-[10px] rounded border truncate ${
                          activeKfProp === prop
                            ? 'bg-[#161718] border-white/30 text-white font-medium'
                            : 'bg-[#08090a] border-white/[0.08] text-[#8a8f98]'
                        }`}
                      >
                        {prop === 'rotation' ? 'ROT' : prop === 'volume' ? 'VOL' : prop.toUpperCase()}
                        {count > 0 ? ` (${count})` : ''}
                      </button>
                    );
                  })}
                </div>

                {(() => {
                  const list = selectedClip.keyframes?.[activeKfProp] ?? [];
                  const meta = KEYFRAME_DEFAULTS[activeKfProp];
                  if (list.length === 0) {
                    return (
                      <p className="text-[11px] text-[#62666d]">
                        No {meta.label.toLowerCase()} keyframes. Move playhead and click + Keyframe.
                      </p>
                    );
                  }
                  return (
                    <div className="space-y-2">
                      {list.map((kf, idx) => (
                        <div
                          key={kf.id}
                          className="p-2 rounded-md bg-[#08090a] border border-white/[0.08] space-y-2"
                        >
                          <div className="flex items-center justify-between gap-1.5">
                            <button
                              type="button"
                              onClick={() => onJumpToTime(selectedClip.start + kf.time)}
                              className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-white/[0.06] text-[#e4f222] hover:bg-white/[0.12]"
                              title="Jump playhead to keyframe"
                            >
                              {kf.time.toFixed(2)}s
                            </button>
                            <input
                              type="number"
                              min={meta.min}
                              max={meta.max}
                              step={meta.step}
                              value={kf.value}
                              onChange={(e) => {
                                const val = parseFloat(e.target.value);
                                if (Number.isNaN(val)) return;
                                updateClipKeyframes(
                                  activeKfProp,
                                  list.map((item) =>
                                    item.id === kf.id ? { ...item, value: val } : item
                                  )
                                );
                              }}
                              className="w-16 bg-[#161718] border border-white/[0.1] rounded px-1.5 py-0.5 text-[11px] font-mono text-white"
                            />
                            <div className="flex items-center gap-1">
                              {(['ease', 'hold'] as KeyframeInterpolation[]).map((mode) => (
                                <button
                                  key={mode}
                                  type="button"
                                  onClick={() =>
                                    updateClipKeyframes(
                                      activeKfProp,
                                      list.map((item) =>
                                        item.id === kf.id ? { ...item, interpolation: mode } : item
                                      )
                                    )
                                  }
                                  className={`px-1.5 py-0.5 text-[10px] rounded border capitalize ${
                                    (kf.interpolation ?? 'ease') === mode
                                      ? 'bg-[#161718] border-white/30 text-white'
                                      : 'bg-transparent border-white/[0.08] text-[#8a8f98]'
                                  }`}
                                >
                                  {mode}
                                </button>
                              ))}
                              <button
                                type="button"
                                onClick={() =>
                                  updateClipKeyframes(
                                    activeKfProp,
                                    list.filter((item) => item.id !== kf.id)
                                  )
                                }
                                className="p-0.5 text-[#8a8f98] hover:text-[#eb5757]"
                                title="Delete keyframe"
                              >
                                <Trash2 className="w-3 h-3" />
                              </button>
                            </div>
                          </div>

                          {idx < list.length - 1 && (kf.interpolation ?? 'ease') !== 'hold' && (
                            <EasingPicker
                              label="Segment Easing"
                              value={kf.easing ?? getDefaultKeyframeEasing(activeKfProp)}
                              onChange={(easing: EasingSpec) =>
                                updateClipKeyframes(
                                  activeKfProp,
                                  list.map((item) =>
                                    item.id === kf.id ? { ...item, easing } : item
                                  )
                                )
                              }
                            />
                          )}
                        </div>
                      ))}
                    </div>
                  );
                })()}
              </div>

            {selectedClip.type === 'video' && (
              <div className="space-y-2 pt-2 border-t border-white/[0.07]">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-[#d0d6e0] flex items-center gap-1.5">
                    <Crosshair className="w-3.5 h-3.5 text-[#e4f222]" />
                    <span>Match Cut Helper</span>
                  </span>
                  <span className="text-[10px] font-mono text-[#8a8f98]">
                    In: {(selectedClip.trimIn || 0).toFixed(2)}s
                  </span>
                </div>
                <p className="text-[11px] text-[#62666d]">
                  Align this clip&apos;s entry frame with the outgoing cut seam.
                </p>
                <div className="grid grid-cols-5 gap-1">
                  <button
                    onClick={() => handleNudgeTrimIn(-0.2)}
                    className="ui-press py-1 text-[10px] font-mono rounded bg-[#08090a] border border-white/[0.08] text-[#d0d6e0] hover:border-white/25"
                  >
                    -0.2s
                  </button>
                  <button
                    onClick={() => handleNudgeTrimIn(-0.03)}
                    className="ui-press py-1 text-[10px] font-mono rounded bg-[#08090a] border border-white/[0.08] text-[#d0d6e0] hover:border-white/25"
                  >
                    -1f
                  </button>
                  <button
                    onClick={() => onJumpToTime(selectedClip.start)}
                    title="Jump playhead to cut seam"
                    className="ui-press py-1 text-[10px] font-mono rounded bg-[#161718] border border-[#e4f222]/40 text-[#e4f222]"
                  >
                    Seam
                  </button>
                  <button
                    onClick={() => handleNudgeTrimIn(0.03)}
                    className="ui-press py-1 text-[10px] font-mono rounded bg-[#08090a] border border-white/[0.08] text-[#d0d6e0] hover:border-white/25"
                  >
                    +1f
                  </button>
                  <button
                    onClick={() => handleNudgeTrimIn(0.2)}
                    className="ui-press py-1 text-[10px] font-mono rounded bg-[#08090a] border border-white/[0.08] text-[#d0d6e0] hover:border-white/25"
                  >
                    +0.2s
                  </button>
                </div>
              </div>
            )}
          </>
        ) : selectedTransitionSeam && seamFromClip && seamToClip ? (
          <div className="space-y-4">
            <div className="linear-card p-3">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-mono text-[#e4f222] uppercase tracking-wider flex items-center gap-1">
                  <Wand2 className="w-3 h-3" />
                  <span>Clip Transition</span>
                </span>
                <button
                  onClick={() => onJumpToTime(seamToClip.start)}
                  className="text-[10px] font-mono text-[#8a8f98] hover:text-white underline"
                >
                  Jump to Cut
                </button>
              </div>
              <p className="text-xs font-medium text-white truncate mt-1">
                {seamFromClip.name} → {seamToClip.name}
              </p>
            </div>

            {(() => {
              const currentType: TransitionType = activeTransition?.type || 'cut';
              const currentPreset = getTransitionPreset(currentType);
              const imageFiles = mediaFiles.filter(
                (m) =>
                  m.mimeType.startsWith('image/') ||
                  /\.(png|jpg|jpeg|webp|avif)$/i.test(m.originalName)
              );

              return (
                <>
                  {(['core', 'common', 'stylized'] as const).map((cat) => (
                    <div key={cat} className="space-y-1.5">
                      <span className="text-[10px] font-mono uppercase tracking-wider text-[#8a8f98]">
                        {cat === 'core'
                          ? 'Core (90% of edits)'
                          : cat === 'common'
                          ? 'Common'
                          : 'Stylized / Advanced'}
                      </span>
                      <div className="grid grid-cols-2 gap-1.5">
                        {TRANSITION_PRESETS.filter((p) => p.category === cat).map((preset) => (
                          <button
                            key={preset.type}
                            onClick={() => upsertTransition({ type: preset.type })}
                            title={preset.description}
                            className={`ui-press p-2 text-xs text-left rounded-md border truncate ${
                              currentType === preset.type
                                ? 'bg-[#161718] border-[#e4f222] text-white font-medium'
                                : 'bg-[#08090a] border-white/[0.08] text-[#8a8f98] hover:text-[#d0d6e0]'
                            }`}
                          >
                            {preset.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  ))}

                  {currentType !== 'cut' && (
                    <div className="space-y-3 pt-2 border-t border-white/[0.07]">
                      <div className="space-y-1.5">
                        <div className="flex justify-between text-xs text-[#d0d6e0]">
                          <span>Transition Duration</span>
                          <span className="font-mono text-white">
                            {(activeTransition?.duration ?? currentPreset.defaultDuration).toFixed(2)}s
                          </span>
                        </div>
                        <input
                          type="range"
                          min="0.1"
                          max="2.5"
                          step="0.05"
                          value={activeTransition?.duration ?? currentPreset.defaultDuration}
                          onChange={(e) => upsertTransition({ duration: parseFloat(e.target.value) })}
                          className="w-full h-1.5 bg-[#23252a] accent-[#e4f222] rounded cursor-pointer"
                        />
                      </div>

                      <EasingPicker
                        label="Transition Easing"
                        value={activeTransition?.easing ?? getDefaultTransitionEasing(currentType)}
                        onChange={(easing: EasingSpec) => upsertTransition({ easing })}
                      />

                      {currentPreset.supportsDirection && (
                        <div className="space-y-1.5">
                          <span className="text-xs text-[#d0d6e0]">Direction</span>
                          <div className="grid grid-cols-4 gap-1.5">
                            {(['left', 'right', 'up', 'down'] as TransitionDirection[]).map((dir) => (
                              <button
                                key={dir}
                                onClick={() => upsertTransition({ direction: dir })}
                                className={`ui-press py-1 text-[11px] capitalize rounded border ${
                                  (activeTransition?.direction || 'left') === dir
                                    ? 'bg-[#161718] border-white/30 text-white'
                                    : 'bg-[#08090a] border-white/[0.08] text-[#8a8f98]'
                                }`}
                              >
                                {dir}
                              </button>
                            ))}
                          </div>
                        </div>
                      )}

                      <div className="space-y-1.5">
                        <span className="text-xs text-[#d0d6e0]">Audio Crossfade</span>
                        <div className="grid grid-cols-2 gap-1.5">
                          {(
                            [
                              { id: 'constant_power', label: 'Constant Power' },
                              { id: 'constant_gain', label: 'Constant Gain' }
                            ] as Array<{ id: AudioCrossfadeCurve; label: string }>
                          ).map((curve) => (
                            <button
                              key={curve.id}
                              onClick={() => upsertTransition({ audioCrossfade: curve.id })}
                              className={`ui-press py-1.5 px-2 text-[11px] rounded border ${
                                (activeTransition?.audioCrossfade || 'constant_power') === curve.id
                                  ? 'bg-[#161718] border-white/30 text-white font-medium'
                                  : 'bg-[#08090a] border-white/[0.08] text-[#8a8f98]'
                              }`}
                            >
                              {curve.label}
                            </button>
                          ))}
                        </div>
                      </div>

                      {currentPreset.supportsMatte && (
                        <div className="space-y-1.5">
                          <span className="text-xs text-[#d0d6e0]">Grayscale Matte Image</span>
                          {imageFiles.length === 0 ? (
                            <p className="text-[11px] text-[#62666d]">
                              Upload a grayscale PNG/JPG in the Media Library to drive the luma reveal.
                            </p>
                          ) : (
                            <select
                              value={activeTransition?.matteFileId || ''}
                              onChange={(e) => upsertTransition({ matteFileId: e.target.value || undefined })}
                              className="w-full bg-[#08090a] border border-white/[0.1] rounded-md px-2.5 py-1.5 text-xs text-white focus:outline-none"
                            >
                              <option value="">Default Luma Gradient</option>
                              {imageFiles.map((img) => (
                                <option key={img.id} value={img.id}>
                                  {img.originalName}
                                </option>
                              ))}
                            </select>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </>
              );
            })()}
          </div>
        ) : selectedTextOverlay ? (
          <>
            <div className="linear-card p-3">
              <span className="text-[10px] font-mono text-[#8a8f98] uppercase tracking-wider">
                Text Caption Overlay
              </span>
              <p className="text-sm font-medium text-white truncate mt-0.5">
                "{selectedTextOverlay.text}"
              </p>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-slate-300">Caption Text</label>
              <textarea
                value={selectedTextOverlay.text}
                onChange={(e) => handleTextChange('text', e.target.value)}
                rows={2}
                className="w-full bg-dark-900 text-xs text-slate-200 p-2.5 rounded-lg border border-dark-700 focus:border-purple-500 focus:outline-none resize-none"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-[11px] font-medium text-slate-400 block mb-1">
                  Font Size (px)
                </label>
                <input
                  type="number"
                  min="16"
                  max="120"
                  value={selectedTextOverlay.fontSize}
                  onChange={(e) => handleTextChange('fontSize', parseInt(e.target.value) || 32)}
                  className="w-full bg-dark-900 text-xs font-mono text-slate-200 p-2 rounded-lg border border-dark-700 focus:border-purple-500 focus:outline-none"
                />
              </div>

              <div>
                <label className="text-[11px] font-medium text-slate-400 block mb-1">
                  Text Color
                </label>
                <input
                  type="color"
                  value={selectedTextOverlay.fontColor}
                  onChange={(e) => handleTextChange('fontColor', e.target.value)}
                  className="w-full h-8 bg-dark-900 border border-dark-700 rounded cursor-pointer p-0.5"
                />
              </div>
            </div>

            <div className="space-y-2">
              <label className="text-xs font-medium text-slate-300 flex items-center space-x-1.5">
                <Clock className="w-3.5 h-3.5 text-purple-400" />
                <span>Display Duration (Seconds)</span>
              </label>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <span className="text-[10px] text-slate-500">Start (s)</span>
                  <input
                    type="number"
                    step="0.1"
                    value={selectedTextOverlay.start}
                    onChange={(e) => handleTextChange('start', parseFloat(e.target.value) || 0)}
                    className="w-full bg-dark-900 text-xs font-mono text-slate-200 p-2 rounded border border-dark-700"
                  />
                </div>
                <div>
                  <span className="text-[10px] text-slate-500">End (s)</span>
                  <input
                    type="number"
                    step="0.1"
                    value={selectedTextOverlay.end}
                    onChange={(e) => handleTextChange('end', parseFloat(e.target.value) || 1)}
                    className="w-full bg-dark-900 text-xs font-mono text-slate-200 p-2 rounded border border-dark-700"
                  />
                </div>
              </div>
            </div>

            <div className="space-y-2">
              <label className="text-xs font-medium text-slate-300 flex items-center space-x-1.5">
                <Move className="w-3.5 h-3.5 text-purple-400" />
                <span>Screen Position (X / Y %)</span>
              </label>
              <div className="space-y-2">
                <div>
                  <span className="text-[10px] text-slate-400">Horizontal X: {selectedTextOverlay.x}%</span>
                  <input
                    type="range"
                    min="5"
                    max="95"
                    value={selectedTextOverlay.x}
                    onChange={(e) => handleTextChange('x', parseInt(e.target.value))}
                    className="w-full h-1 bg-dark-700 accent-purple-500 rounded cursor-pointer"
                  />
                </div>
                <div>
                  <span className="text-[10px] text-slate-400">Vertical Y: {selectedTextOverlay.y}%</span>
                  <input
                    type="range"
                    min="5"
                    max="95"
                    value={selectedTextOverlay.y}
                    onChange={(e) => handleTextChange('y', parseInt(e.target.value))}
                    className="w-full h-1 bg-dark-700 accent-purple-500 rounded cursor-pointer"
                  />
                </div>
              </div>
            </div>
          </>
        ) : (
          <div className="h-64 flex flex-col items-center justify-center text-center p-4 text-slate-500">
            <Sliders className="w-8 h-8 mb-2 stroke-[1.5] text-slate-600" />
            <p className="text-xs font-medium text-slate-400">No Item Selected</p>
            <p className="text-[11px] text-slate-600 mt-1">
              Click any clip or text caption on the timeline to edit properties
            </p>
          </div>
        )}
      </div>
    </div>
  );
};
