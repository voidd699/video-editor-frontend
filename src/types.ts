import type {
  EasingId,
  EasingSpec,
  KeyframeProperty,
  KeyframeInterpolation,
  KeyframePoint
} from './utils/easing';

export type { EasingId, EasingSpec, KeyframeProperty, KeyframeInterpolation, KeyframePoint };

export interface MediaFileMetadata {
  id: string;
  originalName: string;
  filename: string;
  path: string;
  mimeType: string;
  size: number;
  duration: number;
  width?: number;
  height?: number;
  fps?: number;
  resolution?: string;
  hasAudio: boolean;
  thumbnailUrl: string;
  streamUrl: string;
  createdAt: string;
}

export type TrackType = 'video' | 'audio';

export type AiCutReasonCategory = 'silence' | 'retake' | 'scene_cut' | 'visual_match' | 'highlight' | 'tool';

export interface AiThresholds {
  silenceDb: number;
  minSilenceSec: number;
  sceneThreshold: number;
}

export interface AiEditAction {
  id: string;
  clipId?: string;
  fileId: string;
  category: AiCutReasonCategory;
  actionType: 'cut' | 'keep' | 'extract' | 'tool';
  title: string;
  reason: string;
  confidence: number;
  metricLabel: string;
  start: number;
  end: number;
  status: 'applied' | 'kept' | 'undone';
  thresholdsUsed?: AiThresholds;
}

export interface AiToolDefinition {
  name: string;
  description: string;
  parameters: string[];
}

export interface AiToolCall {
  tool:
    | 'cut_silence'
    | 'remove_retakes'
    | 'split_scenes'
    | 'add_transition'
    | 'add_text_overlay'
    | 'apply_filter'
    | 'set_speed'
    | 'set_volume'
    | 'set_fades'
    | 'set_auto_duck';
  args: Record<string, any>;
  reason: string;
}

export interface SemanticSegment {
  id: string;
  fileId: string;
  fileName: string;
  start: number;
  end: number;
  transcriptText: string;
  visualTags: string[];
  visualSummary: string;
  audioEnergy: 'low' | 'medium' | 'high';
  thumbnailUrl?: string;
  isRetakeCandidate?: boolean;
}

export interface SemanticSearchResult {
  segment: SemanticSegment;
  score: number;
  matchReasons: string[];
  audioMatch?: string;
  visualMatch?: string;
}

export type TransitionType =
  | 'cut'
  | 'cross_dissolve'
  | 'dip_black'
  | 'dip_white'
  | 'wipe_linear'
  | 'wipe_radial'
  | 'wipe_clock'
  | 'slide'
  | 'zoom_in'
  | 'zoom_out'
  | 'whip_pan'
  | 'spin'
  | 'glitch'
  | 'flash'
  | 'film_burn'
  | 'morph_cut'
  | 'luma_matte';

export type TransitionDirection = 'left' | 'right' | 'up' | 'down';
export type AudioCrossfadeCurve = 'constant_power' | 'constant_gain';

export interface Transition {
  id: string;
  type: TransitionType;
  fromClipId: string;
  toClipId: string;
  duration: number;
  direction?: TransitionDirection;
  audioCrossfade?: AudioCrossfadeCurve;
  matteFileId?: string;
  easing?: EasingSpec;
}

export type ClipKeyframes = Partial<Record<KeyframeProperty, KeyframePoint[]>>;

export interface ClipEq {
  highPassHz?: number;
  bassDb?: number;
  trebleDb?: number;
}

export type LoudnessNormalizeMode = 'none' | 'lufs14' | 'peak';

export interface Clip {
  id: string;
  fileId: string;
  name: string;
  type: TrackType;
  start: number;
  duration: number;
  trimIn: number;
  trimOut: number;
  volume?: number;
  pan?: number;
  speed?: number;
  filter?: 'none' | 'grayscale' | 'sepia' | 'invert' | 'bright' | 'contrast';
  fadeIn?: number;
  fadeOut?: number;
  linkedClipId?: string;
  eq?: ClipEq;
  normalize?: LoudnessNormalizeMode;
  reverse?: boolean;
  keyframes?: ClipKeyframes;
  aiReason?: string;
  aiCategory?: AiCutReasonCategory;
}

export interface Track {
  id: string;
  type: TrackType;
  name: string;
  muted: boolean;
  solo?: boolean;
  volume?: number;
  autoDuck?: boolean;
  role?: 'dialogue' | 'music' | 'sfx' | 'general';
  clips: Clip[];
}

export interface TextOverlay {
  id: string;
  text: string;
  start: number;
  end: number;
  x: number;
  y: number;
  fontSize: number;
  fontColor: string;
  backgroundColor?: string;
  fontFamily?: string;
}

export interface TimelineSchema {
  id?: string;
  name: string;
  aspectRatio?: string;
  canvas: {
    width: number;
    height: number;
    fps: number;
  };
  tracks: Track[];
  textOverlays: TextOverlay[];
  transitions: Transition[];
  masterVolume?: number;
  transcript?: any;
  aiMetadata?: any;
}

export interface ExportStatusResponse {
  jobId: string;
  status: 'queued' | 'processing' | 'completed' | 'failed';
  progress: number;
  downloadUrl?: string;
  error?: string;
  createdAt: string;
  completedAt?: string;
}

export interface ProjectRecord {
  id: string;
  name: string;
  createdAt: string;
  updatedAt: string;
  timeline: TimelineSchema;
}
