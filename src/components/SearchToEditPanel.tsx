import React, { useState, useEffect } from 'react';
import {
  Search,
  Database,
  Play,
  PlusCircle,
  CheckCircle2,
  Mic,
  Eye,
  Loader2,
  AlertCircle
} from 'lucide-react';
import {
  AiEditAction,
  Clip,
  MediaFileMetadata,
  SemanticSearchResult,
  TimelineSchema
} from '../types';
import { api } from '../services/api';

interface SearchToEditPanelProps {
  timeline: TimelineSchema;
  mediaFiles: MediaFileMetadata[];
  onUpdateTimeline: (updated: TimelineSchema) => void;
  onJumpToTime: (time: number) => void;
}

function formatSec(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = (sec % 60).toFixed(1).padStart(4, '0');
  return `${String(m).padStart(2, '0')}:${s}`;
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
      parsed.push({ start: toSec(match[1]), end: toSec(match[2]), text: match[3].trim() });
    } else {
      parsed.push({ start: i * 4, end: (i + 1) * 4, text: lines[i] });
    }
  }
  return parsed;
}

export const SearchToEditPanel: React.FC<SearchToEditPanelProps> = ({
  timeline,
  mediaFiles,
  onUpdateTimeline,
  onJumpToTime
}) => {
  const [selectedFileId, setSelectedFileId] = useState<string>('all');
  const [query, setQuery] = useState<string>('');
  const [results, setResults] = useState<SemanticSearchResult[]>([]);
  const [isIndexing, setIsIndexing] = useState<boolean>(false);
  const [isSearching, setIsSearching] = useState<boolean>(false);
  const [showTranscript, setShowTranscript] = useState<boolean>(false);
  const [transcriptRaw, setTranscriptRaw] = useState<string>('');
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    api.searchFootage('', 'all')
      .then((res) => setResults(res))
      .catch(() => {});
  }, []);

  const handleIndexMedia = async () => {
    const targetId = selectedFileId === 'all' ? mediaFiles[0]?.id : selectedFileId;
    if (!targetId) {
      setErrorMsg('Upload a media file first.');
      return;
    }

    setIsIndexing(true);
    setErrorMsg(null);
    setStatusMsg(null);

    try {
      const transcriptSegments = transcriptRaw.trim() ? parseTranscriptText(transcriptRaw) : [];
      const res = await api.indexMediaForSearch(targetId, transcriptSegments);
      setStatusMsg(`Indexed ${res.segments.length} multimodal segments.`);
      const updated = await api.searchFootage(query, selectedFileId);
      setResults(updated);
    } catch (err: any) {
      setErrorMsg(err.message || 'Indexing failed');
    } finally {
      setIsIndexing(false);
    }
  };

  const handleSearch = async (customQuery?: string) => {
    const q = customQuery !== undefined ? customQuery : query;
    if (customQuery !== undefined) setQuery(customQuery);
    setIsSearching(true);
    setErrorMsg(null);
    try {
      const res = await api.searchFootage(q, selectedFileId);
      setResults(res);
    } catch (err: any) {
      setErrorMsg(err.message || 'Search failed');
    } finally {
      setIsSearching(false);
    }
  };

  const handleExtractAndAdd = (res: SemanticSearchResult) => {
    const seg = res.segment;
    const media = mediaFiles.find((m) => m.id === seg.fileId);
    const trackType = media?.mimeType.startsWith('audio/') ? 'audio' : 'video';
    const segDuration = Math.max(0.4, Number((seg.end - seg.start).toFixed(2)));

    const updatedTracks = timeline.tracks.map((track) => {
      if (track.type !== trackType) return track;
      const maxEnd = track.clips.reduce((max, c) => Math.max(max, c.start + c.duration), 0);
      const newClip: Clip = {
        id: `clip_search_${Date.now()}`,
        fileId: seg.fileId,
        name: `${seg.fileName} [${formatSec(seg.start)}]`,
        type: trackType,
        start: Number(maxEnd.toFixed(2)),
        duration: segDuration,
        trimIn: seg.start,
        trimOut: seg.end,
        volume: 1.0,
        speed: 1.0,
        filter: 'none',
        aiCategory: 'visual_match',
        aiReason: `Search-to-Edit match for "${query || 'indexed segment'}": ${res.matchReasons.join(' | ')}`
      };
      return { ...track, clips: [...track.clips, newClip] };
    });

    const newAction: AiEditAction = {
      id: `ai_search_${Date.now()}`,
      fileId: seg.fileId,
      category: 'visual_match',
      actionType: 'extract',
      title: `Extracted clip (${formatSec(seg.start)}–${formatSec(seg.end)})`,
      reason: res.matchReasons.join(' • ') || seg.visualSummary,
      confidence: Math.min(0.98, Math.max(0.6, res.score)),
      metricLabel: `Score ${res.score}`,
      start: seg.start,
      end: seg.end,
      status: 'applied'
    };

    const existingActions: AiEditAction[] = timeline.aiMetadata?.actions || [];
    onUpdateTimeline({
      ...timeline,
      tracks: updatedTracks,
      aiMetadata: {
        ...(timeline.aiMetadata || {}),
        actions: [newAction, ...existingActions]
      }
    });

    setStatusMsg(`Added ${formatSec(seg.start)}–${formatSec(seg.end)} to timeline!`);
  };

  const handleKeepOnlyThisTake = (res: SemanticSearchResult) => {
    const seg = res.segment;
    const media = mediaFiles.find((m) => m.id === seg.fileId);
    const trackType = media?.mimeType.startsWith('audio/') ? 'audio' : 'video';
    const segDuration = Math.max(0.4, Number((seg.end - seg.start).toFixed(2)));

    const updatedTracks = timeline.tracks.map((track) => {
      if (track.type !== trackType) return track;
      const otherClips = track.clips.filter((c) => c.fileId !== seg.fileId);
      const maxEnd = otherClips.reduce((max, c) => Math.max(max, c.start + c.duration), 0);
      const cleanClip: Clip = {
        id: `clip_take_${Date.now()}`,
        fileId: seg.fileId,
        name: `${seg.fileName} (Best Take)`,
        type: trackType,
        start: Number(maxEnd.toFixed(2)),
        duration: segDuration,
        trimIn: seg.start,
        trimOut: seg.end,
        volume: 1.0,
        speed: 1.0,
        filter: 'none',
        aiCategory: 'retake',
        aiReason: `Kept only this take (${formatSec(seg.start)}–${formatSec(seg.end)}) via Search-to-Edit.`
      };
      return { ...track, clips: [...otherClips, cleanClip] };
    });

    const newAction: AiEditAction = {
      id: `ai_take_${Date.now()}`,
      fileId: seg.fileId,
      category: 'retake',
      actionType: 'keep',
      title: `Kept only take (${formatSec(seg.start)}–${formatSec(seg.end)})`,
      reason: `Replaced other takes of ${seg.fileName} with selected Search-to-Edit match.`,
      confidence: 0.92,
      metricLabel: 'Best Take',
      start: seg.start,
      end: seg.end,
      status: 'kept'
    };

    const existingActions: AiEditAction[] = timeline.aiMetadata?.actions || [];
    onUpdateTimeline({
      ...timeline,
      tracks: updatedTracks,
      aiMetadata: {
        ...(timeline.aiMetadata || {}),
        actions: [newAction, ...existingActions]
      }
    });

    setStatusMsg(`Kept only take ${formatSec(seg.start)}–${formatSec(seg.end)} on timeline!`);
  };

  return (
    <div className="space-y-4">
      <div className="linear-card p-3.5 space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center space-x-2">
            <Search className="w-3.5 h-3.5 text-[#e4f222]" />
            <span className="text-[13px] font-medium text-white tracking-[-0.01em]">Search-to-Edit</span>
          </div>
          <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-white/[0.05] text-[#8a8f98]">
            AUDIO + VISUAL
          </span>
        </div>
        <p className="text-xs text-[#8a8f98] leading-relaxed">
          Search raw footage by meaning, see <span className="text-[#d0d6e0] font-medium">why</span> it matched, and extract straight to your timeline.
        </p>

        <div className="flex items-center gap-2">
          <select
            value={selectedFileId}
            onChange={(e) => setSelectedFileId(e.target.value)}
            className="flex-1 bg-[#08090a] border border-white/[0.08] rounded-md px-2.5 py-1.5 text-xs text-[#d0d6e0] focus:outline-none focus:border-white/25"
          >
            <option value="all">All Media ({mediaFiles.length})</option>
            {mediaFiles.map((m) => (
              <option key={m.id} value={m.id}>
                {m.originalName}
              </option>
            ))}
          </select>

          <button
            onClick={handleIndexMedia}
            disabled={isIndexing || mediaFiles.length === 0}
            className="ui-press linear-cta inline-flex items-center gap-1.5 px-3 py-1.5 disabled:opacity-40 text-xs"
          >
            {isIndexing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Database className="w-3.5 h-3.5" />}
            <span>{isIndexing ? 'Indexing' : 'Index'}</span>
          </button>
        </div>

        <button
          onClick={() => setShowTranscript((s) => !s)}
          className="text-[11px] text-[#8a8f98] hover:text-[#d0d6e0] underline underline-offset-2"
        >
          {showTranscript ? 'Hide transcript lines' : '+ Attach spoken transcript before indexing'}
        </button>
      </div>

      {showTranscript && (
        <div className="bg-dark-900/80 p-3 rounded-xl border border-dark-700 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-medium text-slate-300">Transcript (start-end | text)</span>
            <button
              onClick={() =>
                setTranscriptRaw(
                  '00:00 - 00:05 | Welcome to CineCraft Pro introduction\n00:06 - 00:12 | Here is where I showed the demo of our app\n00:13 - 00:18 | Notice the error screen warning and how we fixed it'
                )
              }
              className="text-[10px] text-cyan-400 hover:text-cyan-300"
            >
              Load sample
            </button>
          </div>
          <textarea
            rows={3}
            value={transcriptRaw}
            onChange={(e) => setTranscriptRaw(e.target.value)}
            placeholder="00:06 - 00:12 | Here is where I showed the demo..."
            className="w-full bg-dark-800 border border-dark-700 rounded-lg p-2 text-[11px] text-slate-200 focus:outline-none focus:border-cyan-500"
          />
        </div>
      )}

      <div className="space-y-2">
        <div className="flex items-center gap-1.5">
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && handleSearch()}
            placeholder='e.g. "where I showed the demo"'
            className="flex-1 bg-dark-900 border border-dark-700 rounded-lg px-2.5 py-1.5 text-xs text-slate-100 focus:outline-none focus:border-cyan-500"
          />
          <button
            onClick={() => handleSearch()}
            disabled={isSearching}
            className="px-3 py-1.5 rounded-lg bg-dark-700 hover:bg-dark-600 text-slate-100 text-xs font-medium border border-dark-600"
          >
            {isSearching ? '...' : 'Find'}
          </button>
        </div>

        <div className="flex flex-wrap gap-1">
          {['demo', 'error screen', 'scene', 'silence'].map((chip) => (
            <button
              key={chip}
              onClick={() => handleSearch(chip)}
              className="text-[10px] px-2 py-0.5 rounded-full bg-dark-900 hover:bg-dark-700 text-slate-300 border border-dark-700"
            >
              {chip}
            </button>
          ))}
        </div>
      </div>

      {statusMsg && (
        <div className="p-2 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 text-[11px]">
          {statusMsg}
        </div>
      )}

      {errorMsg && (
        <div className="flex items-center space-x-2 p-2 rounded-lg bg-rose-500/10 border border-rose-500/30 text-rose-300 text-[11px]">
          <AlertCircle className="w-3.5 h-3.5 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      <div className="space-y-2.5">
        {results.length === 0 ? (
          <div className="text-center py-6 px-3 bg-dark-900/40 rounded-xl border border-dashed border-dark-700 text-xs text-slate-500">
            Click <span className="text-cyan-300">Index</span> on a media file, then search moments to extract straight to your timeline.
          </div>
        ) : (
          results.map((res) => (
            <div
              key={res.segment.id}
              className="bg-dark-900/80 border border-dark-700 hover:border-cyan-500/40 rounded-xl p-2.5 space-y-2 transition-colors"
            >
              <div className="flex items-start gap-2.5">
                {res.segment.thumbnailUrl && (
                  <img
                    src={res.segment.thumbnailUrl}
                    alt="Segment frame"
                    className="w-16 h-10 object-cover rounded border border-dark-700 shrink-0 bg-black"
                  />
                )}
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-[11px] font-mono text-cyan-300 font-semibold">
                      {formatSec(res.segment.start)} – {formatSec(res.segment.end)}
                    </span>
                    <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-dark-800 text-slate-400">
                      {(res.score * 100).toFixed(0)}% match
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-200 truncate">{res.segment.fileName}</div>
                </div>
              </div>

              <div className="bg-dark-800/70 rounded-lg p-2 space-y-1 border border-dark-700/70">
                {res.audioMatch && (
                  <div className="flex items-start gap-1.5 text-[10px] text-slate-300">
                    <Mic className="w-3 h-3 text-amber-400 shrink-0 mt-0.5" />
                    <span className="leading-snug">{res.audioMatch}</span>
                  </div>
                )}
                {res.visualMatch && (
                  <div className="flex items-start gap-1.5 text-[10px] text-slate-300">
                    <Eye className="w-3 h-3 text-cyan-400 shrink-0 mt-0.5" />
                    <span className="leading-snug">{res.visualMatch}</span>
                  </div>
                )}
              </div>

              <div className="flex items-center gap-1.5 pt-1">
                <button
                  onClick={() => onJumpToTime(res.segment.start)}
                  className="ui-press inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-dark-800 hover:bg-dark-700 text-slate-200 text-[10px] font-medium border border-dark-700"
                >
                  <Play className="w-2.5 h-2.5" />
                  Jump
                </button>
                <button
                  onClick={() => handleExtractAndAdd(res)}
                  className="ui-press flex-1 inline-flex items-center justify-center gap-1 px-2 py-1 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white text-[10px] font-semibold"
                >
                  <PlusCircle className="w-3 h-3" />
                  Extract &amp; Add
                </button>
                <button
                  onClick={() => handleKeepOnlyThisTake(res)}
                  title="Replace other takes of this file on the timeline with this clip"
                  className="ui-press inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-emerald-600/20 hover:bg-emerald-600/30 text-emerald-300 text-[10px] font-medium border border-emerald-500/30"
                >
                  <CheckCircle2 className="w-3 h-3" />
                  Keep Take
                </button>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
};
