import React, { useState, useEffect } from 'react';
import {
  Sparkles,
  Scissors,
  RotateCcw,
  Check,
  SlidersHorizontal,
  AlertCircle,
  Eye,
  VolumeX,
  Repeat,
  Film,
  Loader2
} from 'lucide-react';
import {
  AiEditAction,
  AiThresholds,
  AiToolCall,
  AiToolDefinition,
  Clip,
  MediaFileMetadata,
  TextOverlay,
  TimelineSchema,
  Transition,
  TransitionType
} from '../types';
import { api } from '../services/api';

interface GlassBoxPanelProps {
  timeline: TimelineSchema;
  mediaFiles: MediaFileMetadata[];
  selectedClipId: string | null;
  onUpdateTimeline: (updated: TimelineSchema) => void;
  onJumpToTime: (time: number) => void;
}

function parseTranscriptText(raw: string): Array<{ start: number; end: number; text: string }> {
  const lines = raw
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  const parsed: Array<{ start: number; end: number; text: string }> = [];

  for (let i = 0; i < lines.length; i++) {
    const match = lines[i].match(/^(\d+(?::\d+)?(?:\.\d+)?)\s*-\s*(\d+(?::\d+)?(?:\.\d+)?)\s*[|:]\s*(.+)$/);
    if (match) {
      const toSec = (val: string) => {
        if (!val.includes(':')) return parseFloat(val);
        const [m, s] = val.split(':').map(Number);
        return m * 60 + s;
      };
      parsed.push({
        start: toSec(match[1]),
        end: toSec(match[2]),
        text: match[3].trim()
      });
    } else {
      parsed.push({
        start: i * 4,
        end: (i + 1) * 4,
        text: lines[i]
      });
    }
  }
  return parsed;
}

function formatSec(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = (sec % 60).toFixed(1).padStart(4, '0');
  return `${String(m).padStart(2, '0')}:${s}`;
}

export const GlassBoxPanel: React.FC<GlassBoxPanelProps> = ({
  timeline,
  mediaFiles,
  selectedClipId,
  onUpdateTimeline,
  onJumpToTime
}) => {
  const selectedClip = timeline.tracks.flatMap((t) => t.clips).find((c) => c.id === selectedClipId);
  const [targetFileId, setTargetFileId] = useState<string>('');
  const [prompt, setPrompt] = useState<string>('Cut silent pauses longer than 0.8s and remove retakes');
  const [interpretedPlan, setInterpretedPlan] = useState<string | null>(null);
  const [thresholds, setThresholds] = useState<AiThresholds>({
    silenceDb: -35,
    minSilenceSec: 0.8,
    sceneThreshold: 0.35
  });
  const [showThresholds, setShowThresholds] = useState<boolean>(false);
  const [showTranscriptBox, setShowTranscriptBox] = useState<boolean>(false);
  const [transcriptRaw, setTranscriptRaw] = useState<string>('');
  const [isAnalyzing, setIsAnalyzing] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [lastToolCalls, setLastToolCalls] = useState<AiToolCall[]>([]);
  const [aiEngine, setAiEngine] = useState<'gemini' | 'local' | null>(null);
  const [availableTools, setAvailableTools] = useState<AiToolDefinition[]>([]);
  const [showToolsList, setShowToolsList] = useState<boolean>(false);
  const [lastSummary, setLastSummary] = useState<{
    totalRemovedSec: number;
    silenceCuts: number;
    retakeCuts: number;
    sceneMarkers: number;
  } | null>(null);

  useEffect(() => {
    if (selectedClip?.fileId) {
      setTargetFileId(selectedClip.fileId);
    } else if (!targetFileId && mediaFiles.length > 0) {
      setTargetFileId(mediaFiles[0].id);
    }
  }, [selectedClip, mediaFiles, targetFileId]);

  const actions: AiEditAction[] = timeline.aiMetadata?.actions || [];

  const handleRunGlassBox = async (overrideThresholds?: AiThresholds, customPrompt?: string) => {
    const fileId = targetFileId || mediaFiles[0]?.id;
    if (!fileId) {
      setErrorMsg('Upload a video or audio file first.');
      return;
    }

    const activePrompt = customPrompt !== undefined ? customPrompt : prompt;
    if (customPrompt !== undefined) setPrompt(customPrompt);

    setIsAnalyzing(true);
    setErrorMsg(null);

    try {
      const transcriptSegments = transcriptRaw.trim() ? parseTranscriptText(transcriptRaw) : [];
      const res = await api.runGlassBoxAutoCut({
        fileId,
        prompt: activePrompt,
        silenceDb: overrideThresholds?.silenceDb,
        minSilenceSec: overrideThresholds?.minSilenceSec,
        sceneThreshold: overrideThresholds?.sceneThreshold,
        transcriptSegments
      });

      setThresholds(res.thresholds);
      setInterpretedPlan(res.interpretedPlan || null);
      setLastSummary(res.summary);
      setLastToolCalls(res.toolCalls || []);
      setAiEngine(res.aiEngine || 'local');
      if (res.availableTools) setAvailableTools(res.availableTools);

      let nextTracks = timeline.tracks;
      let nextTransitions = [...(timeline.transitions || [])];
      let nextTextOverlays = [...(timeline.textOverlays || [])];

      if (res.didCutOrSplit && res.proposedClips.length > 0) {
        const sampleClip = res.proposedClips[0];
        const trackType = sampleClip?.type || 'video';
        nextTracks = nextTracks.map((track) => {
          if (track.type !== trackType) return track;
          const otherClips = track.clips.filter((c) => c.fileId !== fileId);
          const offset = otherClips.reduce((max, c) => Math.max(max, c.start + c.duration), 0);
          const shiftedNewClips: Clip[] = res.proposedClips.map((c) => ({
            ...c,
            start: Number((c.start + offset).toFixed(2))
          }));
          return {
            ...track,
            clips: [...otherClips, ...shiftedNewClips]
          };
        });
      }

      for (const tc of res.toolCalls || []) {
        const matchesTargetClip = (c: Clip) =>
          selectedClipId ? c.id === selectedClipId : c.fileId === fileId || c.type === 'video';

        if (tc.tool === 'add_transition') {
          const txType = (tc.args.type || 'cross_dissolve') as TransitionType;
          const rawDur = Number(tc.args.duration || 0.6);
          for (const track of nextTracks) {
            if (track.type !== 'video') continue;
            const sorted = [...track.clips].sort((a, b) => a.start - b.start);
            for (let i = 0; i < sorted.length - 1; i++) {
              const fromClip = sorted[i];
              const toClip = sorted[i + 1];
              const maxDur = Math.max(0.1, Math.min(2.5, fromClip.duration * 0.9, toClip.duration * 0.9));
              const dur = Math.round(Math.min(maxDur, Math.max(0.1, rawDur)) * 100) / 100;
              const existingIdx = nextTransitions.findIndex(
                (t) => t.fromClipId === fromClip.id && t.toClipId === toClip.id
              );
              const txObj: Transition = {
                id: existingIdx >= 0 ? nextTransitions[existingIdx].id : `tx_${Date.now()}_${i}`,
                type: txType,
                fromClipId: fromClip.id,
                toClipId: toClip.id,
                duration: dur,
                direction: 'left',
                audioCrossfade: 'constant_power'
              };
              if (existingIdx >= 0) nextTransitions[existingIdx] = txObj;
              else nextTransitions.push(txObj);
            }
          }
        } else if (tc.tool === 'add_text_overlay') {
          const newOverlay: TextOverlay = {
            id: `text_${Date.now()}`,
            text: String(tc.args.text || 'Sample Title'),
            start: Number(tc.args.start ?? 0),
            end: Number(tc.args.end ?? 3),
            x: Number(tc.args.x ?? 50),
            y: Number(tc.args.y ?? 80),
            fontSize: Number(tc.args.fontSize ?? 42),
            fontColor: String(tc.args.fontColor || '#ffffff'),
            backgroundColor: '#00000080',
            fontFamily: 'sans-serif'
          };
          nextTextOverlays.push(newOverlay);
        } else if (tc.tool === 'apply_filter') {
          nextTracks = nextTracks.map((t) => ({
            ...t,
            clips: t.clips.map((c) => (matchesTargetClip(c) && c.type === 'video' ? { ...c, filter: tc.args.filter } : c))
          }));
        } else if (tc.tool === 'set_speed') {
          const spd = Number(tc.args.speed || 1);
          nextTracks = nextTracks.map((t) => ({
            ...t,
            clips: t.clips.map((c) => (matchesTargetClip(c) ? { ...c, speed: spd } : c))
          }));
        } else if (tc.tool === 'set_volume') {
          const vol = Number(tc.args.volume ?? 1);
          nextTracks = nextTracks.map((t) => ({
            ...t,
            clips: t.clips.map((c) => (matchesTargetClip(c) ? { ...c, volume: vol } : c))
          }));
        } else if (tc.tool === 'set_fades') {
          nextTracks = nextTracks.map((t) => ({
            ...t,
            clips: t.clips.map((c) => {
              if (!matchesTargetClip(c)) return c;
              const maxFade = c.duration / 2;
              return {
                ...c,
                fadeIn: tc.args.fadeIn !== undefined ? Math.min(maxFade, Number(tc.args.fadeIn)) : c.fadeIn,
                fadeOut: tc.args.fadeOut !== undefined ? Math.min(maxFade, Number(tc.args.fadeOut)) : c.fadeOut
              };
            })
          }));
        } else if (tc.tool === 'set_auto_duck') {
          nextTracks = nextTracks.map((t) =>
            t.type === 'audio' ? { ...t, autoDuck: Boolean(tc.args.enabled) } : t
          );
        }
      }

      const previousOtherActions = actions.filter((a) => a.fileId !== fileId);

      onUpdateTimeline({
        ...timeline,
        tracks: nextTracks,
        transitions: nextTransitions,
        textOverlays: nextTextOverlays,
        aiMetadata: {
          ...(timeline.aiMetadata || {}),
          thresholds: res.thresholds,
          actions: [...res.actions, ...previousOtherActions]
        }
      });
    } catch (err: any) {
      setErrorMsg(err.message || 'Glass-Box analysis failed');
    } finally {
      setIsAnalyzing(false);
    }
  };

  const handleUndoAction = (action: AiEditAction) => {
    const remainingActions = actions.filter((a) => a.id !== action.id);

    if (action.category === 'tool') {
      let nextTracks = timeline.tracks;
      let nextTransitions = timeline.transitions || [];
      let nextTextOverlays = timeline.textOverlays || [];

      if (action.title === 'Tool: add_transition') {
        nextTransitions = [];
      } else if (action.title === 'Tool: add_text_overlay' && nextTextOverlays.length > 0) {
        nextTextOverlays = nextTextOverlays.slice(0, -1);
      } else if (action.title === 'Tool: apply_filter') {
        nextTracks = nextTracks.map((t) => ({
          ...t,
          clips: t.clips.map((c) => (c.type === 'video' ? { ...c, filter: 'none' } : c))
        }));
      } else if (action.title === 'Tool: set_speed') {
        nextTracks = nextTracks.map((t) => ({
          ...t,
          clips: t.clips.map((c) => ({ ...c, speed: 1.0 }))
        }));
      } else if (action.title === 'Tool: set_volume') {
        nextTracks = nextTracks.map((t) => ({
          ...t,
          clips: t.clips.map((c) => ({ ...c, volume: 1.0 }))
        }));
      } else if (action.title === 'Tool: set_fades') {
        nextTracks = nextTracks.map((t) => ({
          ...t,
          clips: t.clips.map((c) => ({ ...c, fadeIn: 0, fadeOut: 0 }))
        }));
      } else if (action.title === 'Tool: set_auto_duck') {
        nextTracks = nextTracks.map((t) =>
          t.type === 'audio' ? { ...t, autoDuck: false } : t
        );
      }

      onUpdateTimeline({
        ...timeline,
        tracks: nextTracks,
        transitions: nextTransitions,
        textOverlays: nextTextOverlays,
        aiMetadata: { ...(timeline.aiMetadata || {}), actions: remainingActions }
      });
      return;
    }

    const media = mediaFiles.find((m) => m.id === action.fileId);
    if (!media || action.actionType !== 'cut') {
      onUpdateTimeline({
        ...timeline,
        aiMetadata: { ...(timeline.aiMetadata || {}), actions: remainingActions }
      });
      return;
    }

    const isAudio = media.mimeType.startsWith('audio/');
    const trackType = isAudio ? 'audio' : 'video';
    const restoredDuration = Number((action.end - action.start).toFixed(2));

    const updatedTracks = timeline.tracks.map((track) => {
      if (track.type !== trackType) return track;
      const maxEnd = track.clips.reduce((max, c) => Math.max(max, c.start + c.duration), 0);
      const restoredClip: Clip = {
        id: `clip_restored_${Date.now()}`,
        fileId: media.id,
        name: `${media.originalName} (Restored)`,
        type: trackType,
        start: Number(maxEnd.toFixed(2)),
        duration: restoredDuration,
        trimIn: action.start,
        trimOut: action.end,
        volume: 1.0,
        speed: 1.0,
        filter: 'none',
        aiCategory: action.category,
        aiReason: `User undid AI cut: "${action.title}"`
      };
      return { ...track, clips: [...track.clips, restoredClip] };
    });

    onUpdateTimeline({
      ...timeline,
      tracks: updatedTracks,
      aiMetadata: { ...(timeline.aiMetadata || {}), actions: remainingActions }
    });
  };

  const handleClearLedger = () => {
    onUpdateTimeline({
      ...timeline,
      aiMetadata: { ...(timeline.aiMetadata || {}), actions: [] }
    });
  };

  const handleKeepAction = (action: AiEditAction) => {
    const updatedActions = actions.map((a) =>
      a.id === action.id ? { ...a, status: 'kept' as const } : a
    );
    onUpdateTimeline({
      ...timeline,
      aiMetadata: { ...(timeline.aiMetadata || {}), actions: updatedActions }
    });
  };

  const getCategoryStyle = (category: AiEditAction['category']) => {
    switch (category) {
      case 'silence':
        return { icon: <VolumeX className="w-3.5 h-3.5" />, badge: 'bg-amber-500/15 text-amber-300 border-amber-500/30', label: 'SILENCE' };
      case 'retake':
        return { icon: <Repeat className="w-3.5 h-3.5" />, badge: 'bg-rose-500/15 text-rose-300 border-rose-500/30', label: 'RETAKE' };
      case 'scene_cut':
        return { icon: <Film className="w-3.5 h-3.5" />, badge: 'bg-cyan-500/15 text-cyan-300 border-cyan-500/30', label: 'SCENE' };
      case 'tool':
        return { icon: <Sparkles className="w-3.5 h-3.5" />, badge: 'bg-[#e4f222]/15 text-[#e4f222] border-[#e4f222]/30', label: 'TOOL' };
      default:
        return { icon: <Eye className="w-3.5 h-3.5" />, badge: 'bg-indigo-500/15 text-indigo-300 border-indigo-500/30', label: 'VISUAL' };
    }
  };

  return (
    <div className="space-y-4">
      <div className="linear-card p-3.5 space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center space-x-2">
            <Sparkles className="w-3.5 h-3.5 text-[#e4f222]" />
            <span className="text-[13px] font-medium text-white tracking-[-0.01em]">Prompt-Based AI Cut</span>
          </div>
          <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-white/[0.05] text-[#8a8f98]">
            GLASS-BOX
          </span>
        </div>
        <p className="text-xs text-[#8a8f98] leading-relaxed">
          Tell AI how to edit, inspect <span className="text-[#d0d6e0] font-medium">why</span> each cut was made, and Undo, Keep, or Tune thresholds.
        </p>

        <select
          value={targetFileId}
          onChange={(e) => setTargetFileId(e.target.value)}
          className="w-full bg-[#08090a] border border-white/[0.08] rounded-md px-2.5 py-1.5 text-xs text-[#d0d6e0] focus:outline-none focus:border-white/25"
        >
          {mediaFiles.length === 0 ? (
            <option value="">No media uploaded yet</option>
          ) : (
            mediaFiles.map((m) => (
              <option key={m.id} value={m.id}>
                {m.originalName} ({m.duration.toFixed(1)}s)
              </option>
            ))
          )}
        </select>

        <div className="space-y-1.5">
          <textarea
            rows={2}
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            placeholder='e.g. "Tight aggressive cut at -30 dB, split on scenes"'
            className="w-full bg-[#08090a] border border-white/[0.08] rounded-md px-2.5 py-2 text-xs text-[#d0d6e0] placeholder:text-[#62666d] focus:outline-none focus:border-white/25 resize-none"
          />
          <div className="flex flex-wrap gap-1">
            {[
              { label: 'Add transitions', val: 'Add smooth cross dissolve transition 0.6s between video clips' },
              { label: 'Add title', val: 'Add text "Welcome" at top from 0s to 3s' },
              { label: 'Fade in & out', val: 'Add fade in and out 0.5s' },
              { label: 'Tight -30 dB', val: 'Tight aggressive cut at -30 dB for pauses > 0.5s' },
              { label: 'Split scenes', val: 'Cut pauses > 1.0s and split on scene changes' }
            ].map((chip) => (
              <button
                key={chip.label}
                type="button"
                onClick={() => handleRunGlassBox(undefined, chip.val)}
                className="ui-press text-[10px] px-2 py-0.5 rounded-full bg-white/[0.05] hover:bg-white/[0.09] text-[#d0d6e0]"
              >
                {chip.label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={() => handleRunGlassBox()}
            disabled={isAnalyzing || mediaFiles.length === 0}
            className="ui-press linear-cta flex-1 flex items-center justify-center space-x-1.5 py-1.5 px-3 disabled:opacity-40 text-[13px]"
          >
            {isAnalyzing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Scissors className="w-3.5 h-3.5" />}
            <span>{isAnalyzing ? 'Analyzing...' : 'Run Prompt Cut'}</span>
          </button>

          <button
            onClick={() => setShowThresholds((s) => !s)}
            title="Adjust AI Thresholds"
            className={`ui-press p-2 rounded-md border text-xs ${
              showThresholds
                ? 'bg-[#161718] border-white/20 text-white'
                : 'bg-[#08090a] border-white/[0.08] text-[#8a8f98] hover:text-[#d0d6e0]'
            }`}
          >
            <SlidersHorizontal className="w-4 h-4" />
          </button>
        </div>

        {interpretedPlan && (
          <div className="px-2.5 py-1.5 rounded-md bg-white/[0.03] border border-white/[0.07] text-[11px] text-[#8a8f98] flex items-start justify-between gap-2">
            <div>
              <span className="text-[#d0d6e0] font-medium">Plan: </span>
              {interpretedPlan}
            </div>
            {aiEngine && (
              <span
                className={`shrink-0 text-[9px] font-mono px-1.5 py-0.5 rounded border ${
                  aiEngine === 'gemini'
                    ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                    : 'bg-amber-500/15 border-amber-500/40 text-amber-300'
                }`}
              >
                {aiEngine === 'gemini' ? 'GEMINI' : 'LOCAL'}
              </span>
            )}
          </div>
        )}

        {aiEngine === 'local' && (
          <div className="flex items-start space-x-2 p-2 rounded-md bg-amber-500/10 border border-amber-500/30 text-amber-200 text-[11px] leading-snug">
            <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-amber-400" />
            <span>
              Gemini API key not configured in <code className="font-mono text-amber-100">backend/.env</code>. Using local rule engine instead.
            </span>
          </div>
        )}

        <div className="flex items-center justify-between gap-2">
          <button
            onClick={() => setShowTranscriptBox((s) => !s)}
            className="text-[11px] text-[#8a8f98] hover:text-[#d0d6e0] underline underline-offset-2"
          >
            {showTranscriptBox ? 'Hide transcript' : '+ Transcript (retakes)'}
          </button>
          <button
            onClick={() => setShowToolsList((s) => !s)}
            className="text-[11px] text-[#e4f222]/80 hover:text-[#e4f222] font-mono"
          >
            {showToolsList ? 'Hide AI Tools' : `AI Tools (${availableTools.length || 10})`}
          </button>
        </div>

        {showToolsList && (
          <div className="p-2 rounded-md bg-[#08090a] border border-white/[0.08] space-y-1 max-h-40 overflow-y-auto">
            {(availableTools.length > 0
              ? availableTools
              : [
                  { name: 'cut_silence', description: 'Cut silent pauses', parameters: [] },
                  { name: 'remove_retakes', description: 'Remove repeated takes', parameters: [] },
                  { name: 'split_scenes', description: 'Split on scene changes', parameters: [] },
                  { name: 'add_transition', description: 'Add transitions between video clips', parameters: [] },
                  { name: 'add_text_overlay', description: 'Add text captions', parameters: [] },
                  { name: 'apply_filter', description: 'Apply grayscale, sepia, bright, contrast', parameters: [] },
                  { name: 'set_speed', description: 'Change playback speed (e.g. 1.5x, 0.5x)', parameters: [] },
                  { name: 'set_volume', description: 'Adjust volume or mute', parameters: [] },
                  { name: 'set_fades', description: 'Add fade in/out', parameters: [] },
                  { name: 'set_auto_duck', description: 'Toggle audio auto-ducking', parameters: [] }
                ]
            ).map((tool) => (
              <div key={tool.name} className="text-[10px] leading-tight py-0.5 border-b border-white/[0.04] last:border-0">
                <span className="font-mono text-[#e4f222]">{tool.name}</span>
                <span className="text-[#8a8f98]"> — {tool.description}</span>
              </div>
            ))}
          </div>
        )}
      </div>

      {showThresholds && (
        <div className="panel-enter bg-dark-900/80 p-3 rounded-xl border border-dark-700 space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold text-slate-200 uppercase tracking-wider">
              Adjust Thresholds
            </span>
            <button
              onClick={() => handleRunGlassBox(thresholds)}
              disabled={isAnalyzing || mediaFiles.length === 0}
              className="text-[11px] font-medium px-2 py-0.5 rounded bg-indigo-600 hover:bg-indigo-500 text-white"
            >
              Re-run
            </button>
          </div>

          <div className="space-y-1">
            <div className="flex justify-between text-[11px] text-slate-400">
              <span>Silence Noise Floor</span>
              <span className="font-mono text-indigo-400">{thresholds.silenceDb} dB</span>
            </div>
            <input
              type="range"
              min={-55}
              max={-20}
              step={1}
              value={thresholds.silenceDb}
              onChange={(e) => setThresholds({ ...thresholds, silenceDb: Number(e.target.value) })}
              className="w-full accent-indigo-500"
            />
          </div>

          <div className="space-y-1">
            <div className="flex justify-between text-[11px] text-slate-400">
              <span>Min Silence Duration</span>
              <span className="font-mono text-indigo-400">{thresholds.minSilenceSec.toFixed(1)}s</span>
            </div>
            <input
              type="range"
              min={0.3}
              max={3.0}
              step={0.1}
              value={thresholds.minSilenceSec}
              onChange={(e) => setThresholds({ ...thresholds, minSilenceSec: Number(e.target.value) })}
              className="w-full accent-indigo-500"
            />
          </div>

          <div className="space-y-1">
            <div className="flex justify-between text-[11px] text-slate-400">
              <span>Scene Change Sensitivity</span>
              <span className="font-mono text-indigo-400">{thresholds.sceneThreshold.toFixed(2)}</span>
            </div>
            <input
              type="range"
              min={0.15}
              max={0.7}
              step={0.05}
              value={thresholds.sceneThreshold}
              onChange={(e) => setThresholds({ ...thresholds, sceneThreshold: Number(e.target.value) })}
              className="w-full accent-indigo-500"
            />
          </div>
        </div>
      )}

      {showTranscriptBox && (
        <div className="bg-dark-900/80 p-3 rounded-xl border border-dark-700 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-medium text-slate-300">Transcript Lines (start-end | text)</span>
            <button
              onClick={() =>
                setTranscriptRaw(
                  '00:00 - 00:04 | Today we are building a web video editor\n00:05 - 00:09 | Today we are building a web video editor with AI\n00:10 - 00:16 | Now let me show you the live demo of the error screen'
                )
              }
              className="text-[10px] text-indigo-400 hover:text-indigo-300"
            >
              Load sample
            </button>
          </div>
          <textarea
            rows={3}
            value={transcriptRaw}
            onChange={(e) => setTranscriptRaw(e.target.value)}
            placeholder="00:00 - 00:04 | Today we are building..."
            className="w-full bg-dark-800 border border-dark-700 rounded-lg p-2 text-[11px] text-slate-200 focus:outline-none focus:border-indigo-500"
          />
        </div>
      )}

      {errorMsg && (
        <div className="flex items-center space-x-2 p-2.5 rounded-lg bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {lastSummary &&
        lastToolCalls.length === 0 &&
        lastSummary.silenceCuts === 0 &&
        lastSummary.retakeCuts === 0 &&
        lastSummary.sceneMarkers === 0 && (
          <div className="flex items-start space-x-2 p-2.5 rounded-lg bg-amber-500/10 border border-amber-500/30 text-amber-200 text-xs leading-relaxed">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-amber-400" />
            <span>
              No matching silence pauses, retakes, scene changes, or tool commands were detected. Try clicking a preset chip or opening AI Tools to see supported commands.
            </span>
          </div>
        )}

      {lastSummary && (
        <div className="grid grid-cols-3 gap-1.5 text-center">
          <div className="bg-dark-900/70 border border-dark-700 rounded-lg p-1.5">
            <div className="text-xs font-mono font-bold text-amber-300">{lastSummary.silenceCuts}</div>
            <div className="text-[10px] text-slate-400">Silence Cuts</div>
          </div>
          <div className="bg-dark-900/70 border border-dark-700 rounded-lg p-1.5">
            <div className="text-xs font-mono font-bold text-rose-300">{lastSummary.retakeCuts}</div>
            <div className="text-[10px] text-slate-400">Retakes</div>
          </div>
          <div className="bg-dark-900/70 border border-dark-700 rounded-lg p-1.5">
            <div className="text-xs font-mono font-bold text-emerald-300">-{lastSummary.totalRemovedSec}s</div>
            <div className="text-[10px] text-slate-400">Time Saved</div>
          </div>
        </div>
      )}

      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <span className="text-[11px] font-semibold text-slate-300 uppercase tracking-wider">
            AI Decision Ledger ({actions.length})
          </span>
          {actions.length > 0 && (
            <button
              type="button"
              onClick={handleClearLedger}
              className="text-[10px] font-mono text-slate-400 hover:text-white underline underline-offset-2"
            >
              Clear
            </button>
          )}
        </div>

        {actions.length === 0 ? (
          <div className="text-center py-6 px-3 bg-dark-900/40 rounded-xl border border-dashed border-dark-700 text-xs text-slate-500">
            Run <span className="text-slate-300">Auto-Cut &amp; Explain</span> to inspect every AI edit decision here.
          </div>
        ) : (
          <div className="space-y-2">
            {actions.map((action) => {
              const style = getCategoryStyle(action.category);
              const isUndone = action.status === 'undone';
              const isKept = action.status === 'kept';

              return (
                <div
                  key={action.id}
                  className={`p-2.5 rounded-xl border transition-all space-y-2 ${
                    isUndone
                      ? 'bg-dark-900/30 border-dark-800 opacity-60'
                      : 'bg-dark-900/80 border-dark-700 hover:border-dark-600'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <span className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-semibold border ${style.badge}`}>
                      {style.icon}
                      {style.label}
                    </span>
                    <button
                      onClick={() => onJumpToTime(action.start)}
                      className="text-[10px] font-mono text-slate-400 hover:text-indigo-300"
                    >
                      {formatSec(action.start)}–{formatSec(action.end)}
                    </button>
                  </div>

                  <div>
                    <div className="text-xs font-semibold text-slate-100">{action.title}</div>
                    <p className="text-[11px] text-slate-400 mt-0.5 leading-snug">{action.reason}</p>
                  </div>

                  <div className="flex items-center justify-between pt-1 border-t border-dark-800">
                    <span className="text-[10px] font-mono text-slate-500">{action.metricLabel}</span>

                    <div className="flex items-center gap-1">
                      <button
                        onClick={() => handleUndoAction(action)}
                        disabled={isUndone}
                        title="Restore this cut segment"
                        className="ui-press inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-medium bg-dark-800 hover:bg-dark-700 text-slate-300 disabled:opacity-40 border border-dark-700"
                      >
                        <RotateCcw className="w-2.5 h-2.5" />
                        {isUndone ? 'Undone' : 'Undo'}
                      </button>

                      <button
                        onClick={() => handleKeepAction(action)}
                        title="Confirm & keep this AI decision"
                        className={`ui-press inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-medium border ${
                          isKept
                            ? 'bg-emerald-500/20 border-emerald-500/40 text-emerald-300'
                            : 'bg-dark-800 hover:bg-dark-700 border-dark-700 text-slate-300'
                        }`}
                      >
                        <Check className="w-2.5 h-2.5" />
                        {isKept ? 'Kept' : 'Keep'}
                      </button>

                      <button
                        onClick={() => setShowThresholds(true)}
                        title="Adjust detection threshold"
                        className="ui-press px-1.5 py-0.5 rounded text-[10px] font-medium bg-dark-800 hover:bg-dark-700 text-indigo-300 border border-dark-700"
                      >
                        Adjust
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
