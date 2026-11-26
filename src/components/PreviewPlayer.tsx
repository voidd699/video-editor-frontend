import React, { useRef, useEffect, useState } from 'react';
import { Play, Pause, SkipBack, SkipForward, Volume2, VolumeX, Maximize, Repeat, AlertTriangle } from 'lucide-react';
import { TimelineSchema, Clip, MediaFileMetadata, TextOverlay } from '../types';
import { getEasingFn, getDefaultTransitionEasing, evaluateKeyframes, clamp01 } from '../utils/easing';

interface PreviewPlayerProps {
  timeline: TimelineSchema;
  currentTime: number;
  onTimeUpdate: (time: number) => void;
  isPlaying: boolean;
  onPlayPauseToggle: () => void;
  onMasterVolumeChange?: (volume: number) => void;
  mediaFiles: MediaFileMetadata[];
  totalDuration: number;
}

interface WebAudioChain {
  source: MediaElementAudioSourceNode;
  clipGain: GainNode;
  highPass: BiquadFilterNode;
  bass: BiquadFilterNode;
  treble: BiquadFilterNode;
  panner: StereoPannerNode;
}

export const PreviewPlayer: React.FC<PreviewPlayerProps> = ({
  timeline,
  currentTime,
  onTimeUpdate,
  isPlaying,
  onPlayPauseToggle,
  onMasterVolumeChange,
  mediaFiles,
  totalDuration
}) => {
  const videoRef = useRef<HTMLVideoElement>(null);
  const audioRef = useRef<HTMLAudioElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  const audioCtxRef = useRef<AudioContext | null>(null);
  const masterGainRef = useRef<GainNode | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const elementChainsRef = useRef<WeakMap<HTMLMediaElement, WebAudioChain>>(new WeakMap());

  const [localMasterVol, setLocalMasterVol] = useState(timeline.masterVolume ?? 1.0);
  const volume = timeline.masterVolume ?? localMasterVol;
  const [isMuted, setIsMuted] = useState(false);
  const [isLooping, setIsLooping] = useState(false);
  const [videoError, setVideoError] = useState<string | null>(null);
  const [stageSize, setStageSize] = useState<{ width: number; height: number }>({ width: 0, height: 0 });
  const [peakLevel, setPeakLevel] = useState(0);
  const [isClipping, setIsClipping] = useState(false);

  const canvasWidth = timeline.canvas?.width || 1920;
  const canvasHeight = timeline.canvas?.height || 1080;

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const updateStageSize = () => {
      const style = window.getComputedStyle(el);
      const padX = parseFloat(style.paddingLeft) + parseFloat(style.paddingRight);
      const padY = parseFloat(style.paddingTop) + parseFloat(style.paddingBottom);
      const availW = Math.max(1, el.clientWidth - padX);
      const availH = Math.max(1, el.clientHeight - padY);
      const targetRatio = canvasWidth / canvasHeight;

      let w = availW;
      let h = w / targetRatio;
      if (h > availH) {
        h = availH;
        w = h * targetRatio;
      }
      setStageSize({ width: Math.floor(w), height: Math.floor(h) });
    };

    updateStageSize();
    const observer = new ResizeObserver(updateStageSize);
    observer.observe(el);
    return () => observer.disconnect();
  }, [canvasWidth, canvasHeight]);

  const previewScale = stageSize.width > 0 ? stageSize.width / canvasWidth : 0.4;

  const videoTracks = timeline.tracks.filter((t) => t.type === 'video' && !t.muted);
  let activeVideoClip: Clip | null = null;
  for (const track of videoTracks) {
    const clip = track.clips.find(
      (c) => currentTime >= c.start && currentTime < c.start + c.duration
    );
    if (clip) {
      activeVideoClip = clip;
      break;
    }
  }

  const hasAnySoloTrack = timeline.tracks.some((t) => Boolean(t.solo));
  const audioTracks = timeline.tracks.filter((t) =>
    t.type === 'audio' && (hasAnySoloTrack ? Boolean(t.solo) : !t.muted)
  );
  let activeAudioClip: Clip | null = null;
  for (const track of audioTracks) {
    const clip = track.clips.find(
      (c) => currentTime >= c.start && currentTime < c.start + c.duration
    );
    if (clip) {
      activeAudioClip = clip;
      break;
    }
  }

  const activeTextOverlays = timeline.textOverlays.filter(
    (overlay) => currentTime >= overlay.start && currentTime <= overlay.end
  );

  const activeVideoFile = activeVideoClip
    ? mediaFiles.find((m) => m.id === activeVideoClip?.fileId)
    : null;

  const activeAudioFile = activeAudioClip
    ? mediaFiles.find((m) => m.id === activeAudioClip?.fileId)
    : null;

  const lastVideoClipIdRef = useRef<string | null>(null);
  const lastAudioClipIdRef = useRef<string | null>(null);

  const isActiveVideoImage = Boolean(
    activeVideoFile?.mimeType.startsWith('image/') ||
    activeVideoFile?.originalName.match(/\.(avif|webp|png|jpg|jpeg|gif)$/i)
  );

  const syncMediaElement = (
    el: HTMLMediaElement | null,
    clip: Clip | null,
    lastClipIdRef: React.MutableRefObject<string | null>
  ) => {
    if (!el || !clip) return;

    const speed = clip.speed || 1.0;
    if (Math.abs(el.playbackRate - speed) > 0.01) {
      el.playbackRate = speed;
    }

    const sourceOffset = Math.max(0, currentTime - clip.start);
    const targetMediaTime = Math.max(0, (clip.trimIn || 0) + sourceOffset * speed);
    const clipChanged = lastClipIdRef.current !== clip.id;
    lastClipIdRef.current = clip.id;

    const driftThreshold = isPlaying && !clipChanged ? 0.5 : 0.03;
    if (el.readyState >= 1 && !el.seeking && Math.abs(el.currentTime - targetMediaTime) > driftThreshold) {
      el.currentTime = targetMediaTime;
    }

    if (isPlaying) {
      if (el.paused && el.readyState >= 2) {
        el.play().catch(() => {});
      }
    } else if (!el.paused) {
      el.pause();
    }
  };

  useEffect(() => {
    setVideoError(null);
  }, [activeVideoFile?.id]);

  useEffect(() => {
    if (!activeVideoClip || !activeVideoFile || isActiveVideoImage) {
      lastVideoClipIdRef.current = null;
      if (videoRef.current && !videoRef.current.paused) videoRef.current.pause();
      return;
    }
    syncMediaElement(videoRef.current, activeVideoClip, lastVideoClipIdRef);
  }, [currentTime, activeVideoClip, isPlaying, activeVideoFile, isActiveVideoImage]);

  useEffect(() => {
    if (!activeAudioClip || !activeAudioFile) {
      lastAudioClipIdRef.current = null;
      if (audioRef.current && !audioRef.current.paused) audioRef.current.pause();
      return;
    }
    syncMediaElement(audioRef.current, activeAudioClip, lastAudioClipIdRef);
  }, [currentTime, activeAudioClip, isPlaying, activeAudioFile]);

  const getEdgeFadeMultiplier = (clip: Clip | null) => {
    if (!clip) return 1;
    const elapsed = currentTime - clip.start;
    const remaining = clip.start + clip.duration - currentTime;
    let mult = 1;
    if (clip.fadeIn && clip.fadeIn > 0 && elapsed < clip.fadeIn) {
      mult = Math.min(mult, Math.max(0, elapsed / clip.fadeIn));
    }
    if (clip.fadeOut && clip.fadeOut > 0 && remaining < clip.fadeOut) {
      mult = Math.min(mult, Math.max(0, remaining / clip.fadeOut));
    }
    return mult;
  };

  const activeTransitionInfo = (() => {
    if (!activeVideoClip || !timeline.transitions || timeline.transitions.length === 0) return null;
    const incoming = timeline.transitions.find(
      (t) => t.toClipId === activeVideoClip.id && t.type !== 'cut'
    );
    if (incoming) {
      const dur = Math.max(0.1, incoming.duration || 0.5);
      const half = dur / 2;
      const elapsedInClip = currentTime - activeVideoClip.start;
      if (elapsedInClip >= 0 && elapsedInClip <= half) {
        const rawProgress = 0.5 + (elapsedInClip / half) * 0.5;
        const ease = getEasingFn(incoming.easing ?? getDefaultTransitionEasing(incoming.type));
        return {
          transition: incoming,
          phase: 'in' as const,
          rawProgress,
          progress: ease(rawProgress)
        };
      }
    }
    const outgoing = timeline.transitions.find(
      (t) => t.fromClipId === activeVideoClip.id && t.type !== 'cut'
    );
    if (outgoing) {
      const dur = Math.max(0.1, outgoing.duration || 0.5);
      const half = dur / 2;
      const remaining = activeVideoClip.start + activeVideoClip.duration - currentTime;
      if (remaining >= 0 && remaining <= half) {
        const rawProgress = ((half - remaining) / half) * 0.5;
        const ease = getEasingFn(outgoing.easing ?? getDefaultTransitionEasing(outgoing.type));
        return {
          transition: outgoing,
          phase: 'out' as const,
          rawProgress,
          progress: ease(rawProgress)
        };
      }
    }
    return null;
  })();

  const edgeFade = getEdgeFadeMultiplier(activeVideoClip);
  const audioEdgeFade = getEdgeFadeMultiplier(activeAudioClip);

  const getTransitionAudioGain = () => {
    if (!activeTransitionInfo) return 1;
    const { transition, phase, rawProgress } = activeTransitionInfo;
    const isConstGain = transition.audioCrossfade === 'constant_gain';
    const u = phase === 'out' ? 1 - rawProgress * 2 : (rawProgress - 0.5) * 2;
    const clamped = clamp01(u);
    return isConstGain ? clamped : Math.sin(clamped * (Math.PI / 2));
  };

  const ensureWebAudioChain = (el: HTMLMediaElement | null): WebAudioChain | null => {
    if (!el) return null;
    const existing = elementChainsRef.current.get(el);
    if (existing) return existing;

    try {
      if (!audioCtxRef.current) {
        const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        if (!AudioCtx) return null;
        const ctx = new AudioCtx();
        const masterGain = ctx.createGain();
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 256;
        masterGain.connect(analyser);
        analyser.connect(ctx.destination);
        audioCtxRef.current = ctx;
        masterGainRef.current = masterGain;
        analyserRef.current = analyser;
      }

      const ctx = audioCtxRef.current;
      const masterGain = masterGainRef.current;
      if (!ctx || !masterGain) return null;

      const source = ctx.createMediaElementSource(el);
      const clipGain = ctx.createGain();
      const highPass = ctx.createBiquadFilter();
      highPass.type = 'highpass';
      highPass.frequency.value = 10;

      const bass = ctx.createBiquadFilter();
      bass.type = 'lowshelf';
      bass.frequency.value = 120;
      bass.gain.value = 0;

      const treble = ctx.createBiquadFilter();
      treble.type = 'highshelf';
      treble.frequency.value = 4000;
      treble.gain.value = 0;

      const panner = ctx.createStereoPanner();
      panner.pan.value = 0;

      source.connect(clipGain);
      clipGain.connect(highPass);
      highPass.connect(bass);
      bass.connect(treble);
      treble.connect(panner);
      panner.connect(masterGain);

      const chain: WebAudioChain = { source, clipGain, highPass, bass, treble, panner };
      elementChainsRef.current.set(el, chain);
      return chain;
    } catch {
      return null;
    }
  };

  useEffect(() => {
    if (!isPlaying) {
      setPeakLevel(0);
      return;
    }
    if (audioCtxRef.current && audioCtxRef.current.state === 'suspended') {
      audioCtxRef.current.resume().catch(() => {});
    }
    let raf = 0;
    const buf = new Float32Array(256);
    const updateMeter = () => {
      const analyser = analyserRef.current;
      if (analyser) {
        analyser.getFloatTimeDomainData(buf);
        let peak = 0;
        for (let i = 0; i < buf.length; i++) {
          const abs = Math.abs(buf[i]);
          if (abs > peak) peak = abs;
        }
        setPeakLevel(Math.min(1, peak));
        if (peak >= 0.98) setIsClipping(true);
      }
      raf = requestAnimationFrame(updateMeter);
    };
    raf = requestAnimationFrame(updateMeter);
    return () => cancelAnimationFrame(raf);
  }, [isPlaying]);

  useEffect(() => {
    const hasAnySolo = timeline.tracks.some((t) => Boolean(t.solo));
    const isTrackAudioEnabled = (trackId?: string) => {
      const tr = timeline.tracks.find((t) => t.id === trackId);
      if (!tr) return true;
      return hasAnySolo ? Boolean(tr.solo) : !tr.muted;
    };
    const getTrackByClipId = (clipId?: string) =>
      timeline.tracks.find((t) => t.clips.some((c) => c.id === clipId));

    const txGain = getTransitionAudioGain();
    const masterGainVal = isMuted ? 0 : Math.max(0, Math.min(2, volume));
    if (masterGainRef.current) {
      masterGainRef.current.gain.value = masterGainVal;
    }

    const applyChainForClip = (el: HTMLMediaElement | null, clip: Clip | null, extraMult: number) => {
      if (!el) return;
      (el as HTMLMediaElement & { preservesPitch?: boolean }).preservesPitch = true;
      const chain = ensureWebAudioChain(el);
      const track = getTrackByClipId(clip?.id);
      const trackEnabled = track ? isTrackAudioEnabled(track.id) : true;
      const trackVol = track?.volume ?? 1.0;

      const speechActive = Boolean(activeVideoClip && activeVideoFile?.hasAudio);
      const duckMult = track?.autoDuck && speechActive ? 0.25 : 1.0;

      const elapsed = clip ? Math.max(0, currentTime - clip.start) : 0;
      const kfVol = clip
        ? evaluateKeyframes(clip.keyframes?.volume, elapsed, 'volume', clip.volume ?? 1.0)
        : 1.0;

      const targetClipGain = trackEnabled ? Math.max(0, kfVol * trackVol * extraMult * duckMult) : 0;

      if (chain) {
        el.volume = 1;
        el.muted = isMuted;
        chain.clipGain.gain.value = targetClipGain;
        chain.highPass.frequency.value = clip?.eq?.highPassHz && clip.eq.highPassHz > 20 ? clip.eq.highPassHz : 10;
        chain.bass.gain.value = clip?.eq?.bassDb ?? 0;
        chain.treble.gain.value = clip?.eq?.trebleDb ?? 0;
        chain.panner.pan.value = Math.max(-1, Math.min(1, clip?.pan ?? 0));
      } else {
        el.volume = isMuted ? 0 : Math.min(1, Math.max(0, masterGainVal * targetClipGain));
        el.muted = isMuted;
      }
    };

    applyChainForClip(videoRef.current, activeVideoClip, edgeFade * txGain);
    applyChainForClip(audioRef.current, activeAudioClip, audioEdgeFade);
  }, [volume, isMuted, activeVideoClip, activeAudioClip, currentTime, timeline.tracks, activeVideoFile]);

  const formatTimecode = (timeSec: number) => {
    const hours = Math.floor(timeSec / 3600);
    const mins = Math.floor((timeSec % 3600) / 60);
    const secs = Math.floor(timeSec % 60);
    const frames = Math.floor((timeSec % 1) * (timeline.canvas.fps || 30));

    const pad = (n: number) => (n < 10 ? `0${n}` : `${n}`);
    return `${pad(hours)}:${pad(mins)}:${pad(secs)}:${pad(frames)}`;
  };

  const getCssFilter = (filterName?: string) => {
    switch (filterName) {
      case 'grayscale':
        return 'grayscale(100%)';
      case 'sepia':
        return 'sepia(100%)';
      case 'invert':
        return 'invert(100%)';
      case 'bright':
        return 'brightness(130%) contrast(110%)';
      case 'contrast':
        return 'contrast(150%)';
      default:
        return 'none';
    }
  };

  const getPreviewMediaStyle = (): React.CSSProperties => {
    const baseFilter = getCssFilter(activeVideoClip?.filter);
    const clipElapsed = activeVideoClip ? Math.max(0, currentTime - activeVideoClip.start) : 0;
    const kfs = activeVideoClip?.keyframes;

    const kfOpacity = clamp01(evaluateKeyframes(kfs?.opacity, clipElapsed, 'opacity', 1));
    const kfX = evaluateKeyframes(kfs?.x, clipElapsed, 'x', 0);
    const kfY = evaluateKeyframes(kfs?.y, clipElapsed, 'y', 0);
    const kfScale = evaluateKeyframes(kfs?.scale, clipElapsed, 'scale', 1);
    const kfRot = evaluateKeyframes(kfs?.rotation, clipElapsed, 'rotation', 0);

    const kfTransforms: string[] = [];
    if (kfX !== 0 || kfY !== 0) kfTransforms.push(`translate(${kfX}%, ${kfY}%)`);
    if (kfScale !== 1) kfTransforms.push(`scale(${kfScale})`);
    if (kfRot !== 0) kfTransforms.push(`rotate(${kfRot}deg)`);

    const style: React.CSSProperties = {
      filter: baseFilter === 'none' ? undefined : baseFilter,
      opacity: clamp01(edgeFade * kfOpacity),
      transform: kfTransforms.length > 0 ? kfTransforms.join(' ') : undefined
    };

    if (!activeTransitionInfo) return style;
    const { transition, phase, progress } = activeTransitionInfo;
    const dir = transition.direction || 'left';
    const t = phase === 'in' ? (progress - 0.5) * 2 : progress * 2;

    switch (transition.type) {
      case 'cross_dissolve':
      case 'morph_cut':
      case 'luma_matte':
        style.opacity = clamp01(edgeFade * kfOpacity * (phase === 'out' ? 1 - t * 0.5 : 0.5 + t * 0.5));
        break;
      case 'dip_black':
      case 'dip_white':
        style.opacity = clamp01(edgeFade * kfOpacity * (phase === 'out' ? 1 - t : t));
        break;
      case 'wipe_linear': {
        if (phase === 'in') {
          const pct = Math.round(clamp01(1 - t) * 100);
          if (dir === 'left') style.clipPath = `inset(0 ${pct}% 0 0)`;
          else if (dir === 'right') style.clipPath = `inset(0 0 0 ${pct}%)`;
          else if (dir === 'up') style.clipPath = `inset(0 0 ${pct}% 0)`;
          else style.clipPath = `inset(${pct}% 0 0 0)`;
        }
        break;
      }
      case 'wipe_radial':
      case 'wipe_clock':
        if (phase === 'in') {
          style.clipPath = `circle(${Math.round(Math.max(0, t) * 75)}% at 50% 50%)`;
        }
        break;
      case 'slide': {
        const shift = phase === 'out' ? -t * 100 : (1 - t) * 100;
        const sign = dir === 'right' || dir === 'down' ? -1 : 1;
        const txTransform =
          dir === 'up' || dir === 'down'
            ? `translateY(${shift * sign}%)`
            : `translateX(${shift * sign}%)`;
        style.transform = [txTransform, ...kfTransforms].join(' ');
        break;
      }
      case 'zoom_in': {
        const s = phase === 'out' ? 1 + t * 0.35 : 0.75 + t * 0.25;
        style.transform = [`scale(${Math.max(0.05, s)})`, ...kfTransforms].join(' ');
        style.opacity = clamp01(edgeFade * kfOpacity * (phase === 'out' ? 1 - t * 0.4 : 0.6 + t * 0.4));
        break;
      }
      case 'zoom_out': {
        const s = phase === 'out' ? 1 - t * 0.25 : 1.35 - t * 0.35;
        style.transform = [`scale(${Math.max(0.05, s)})`, ...kfTransforms].join(' ');
        style.opacity = clamp01(edgeFade * kfOpacity * (phase === 'out' ? 1 - t * 0.4 : 0.6 + t * 0.4));
        break;
      }
      case 'whip_pan': {
        const blurPx = Math.max(0, Math.round((phase === 'out' ? t : 1 - t) * 14));
        const shift = phase === 'out' ? -t * 35 : (1 - t) * 35;
        const txTransform =
          dir === 'up' || dir === 'down' ? `translateY(${shift}%)` : `translateX(${shift}%)`;
        style.transform = [txTransform, ...kfTransforms].join(' ');
        style.filter = `${baseFilter === 'none' ? '' : baseFilter + ' '}blur(${blurPx}px)`.trim();
        break;
      }
      case 'spin': {
        const deg = phase === 'out' ? t * 90 : (t - 1) * 90;
        const s = phase === 'out' ? 1 - t * 0.15 : 0.85 + t * 0.15;
        style.transform = [`rotate(${deg}deg) scale(${Math.max(0.05, s)})`, ...kfTransforms].join(' ');
        break;
      }
      case 'glitch': {
        const jitter = Math.sin(progress * 60) * 6;
        style.transform = [`translateX(${jitter}px)`, ...kfTransforms].join(' ');
        style.filter = `${baseFilter === 'none' ? '' : baseFilter + ' '}hue-rotate(${Math.round(progress * 180)}deg) contrast(130%)`.trim();
        break;
      }
      case 'flash':
      case 'film_burn': {
        const boost = Math.max(0.5, 1 + (phase === 'out' ? t : 1 - t) * 0.9);
        style.filter = `${baseFilter === 'none' ? '' : baseFilter + ' '}brightness(${boost}) saturate(${transition.type === 'film_burn' ? 1.6 : 1.1})`.trim();
        break;
      }
      default:
        break;
    }
    return style;
  };

  const handleFullscreen = () => {
    if (containerRef.current) {
      if (document.fullscreenElement) {
        document.exitFullscreen();
      } else {
        containerRef.current.requestFullscreen();
      }
    }
  };

  return (
    <div className="flex-1 min-h-0 min-w-0 bg-dark-900 flex flex-col h-full select-none overflow-hidden">
      <div
        ref={containerRef}
        className="flex-1 min-h-0 relative bg-black flex items-center justify-center overflow-hidden p-4 group"
      >
        <div
          className="relative flex items-center justify-center overflow-hidden bg-black"
          style={{
            width: stageSize.width > 0 ? `${stageSize.width}px` : '100%',
            height: stageSize.height > 0 ? `${stageSize.height}px` : '100%'
          }}
        >
        {activeVideoFile ? (
          videoError ? (
            <div className="w-full h-full flex flex-col items-center justify-center text-slate-500 bg-dark-900/60 rounded-xl border border-dark-800 p-6 text-center">
              <div className="w-12 h-12 rounded-full bg-[#eb5757]/10 border border-[#eb5757]/30 flex items-center justify-center mb-3 text-[#eb5757]">
                <AlertTriangle className="w-6 h-6" />
              </div>
              <p className="text-sm font-medium text-slate-300">Video preview unavailable</p>
              <p className="text-xs text-slate-500 mt-1 max-w-md">{videoError}</p>
            </div>
          ) : isActiveVideoImage ? (
            <img
              key={activeVideoFile.id}
              src={activeVideoFile.streamUrl}
              alt={activeVideoFile.originalName}
              onError={() => setVideoError(`Could not load image "${activeVideoFile.originalName}". The file may have expired on the server.`)}
              className="w-full h-full object-contain shadow-2xl transition-transform duration-75"
              style={getPreviewMediaStyle()}
            />
          ) : (
            <video
              key={activeVideoFile.id}
              ref={videoRef}
              src={activeVideoFile.streamUrl}
              preload="auto"
              onLoadedMetadata={() => {
                if (videoRef.current && activeVideoClip) {
                  const speed = activeVideoClip.speed || 1.0;
                  const sourceOffset = Math.max(0, currentTime - activeVideoClip.start);
                  videoRef.current.currentTime = Math.max(0, (activeVideoClip.trimIn || 0) + sourceOffset * speed);
                  videoRef.current.playbackRate = speed;
                  if (isPlaying) videoRef.current.play().catch(() => {});
                }
              }}
              onCanPlay={() => {
                if (videoRef.current && isPlaying && videoRef.current.paused) {
                  videoRef.current.play().catch(() => {});
                }
              }}
              onError={() => setVideoError(`Could not load "${activeVideoFile.originalName}". The media file may be missing on the server or in an unsupported format.`)}
              className="w-full h-full object-contain shadow-2xl transition-transform duration-75"
              style={getPreviewMediaStyle()}
              playsInline
              muted={isMuted}
            />
          )
        ) : activeVideoClip ? (
          <div className="w-full h-full flex flex-col items-center justify-center text-slate-500 bg-dark-900/60 rounded-xl border border-dark-800 p-6 text-center">
            <div className="w-12 h-12 rounded-full bg-[#eb5757]/10 border border-[#eb5757]/30 flex items-center justify-center mb-3 text-[#eb5757]">
              <AlertTriangle className="w-6 h-6" />
            </div>
            <p className="text-sm font-medium text-slate-300">Media file unavailable</p>
            <p className="text-xs text-slate-500 mt-1 max-w-md">
              "{activeVideoClip.name}" is no longer available on the server. Re-upload it in the Media Library to preview.
            </p>
          </div>
        ) : (
          <div className="w-full h-full flex flex-col items-center justify-center text-slate-600 bg-dark-900/60 rounded-xl border border-dark-800">
            <div className="w-16 h-16 rounded-full bg-dark-800 flex items-center justify-center mb-3 text-slate-500">
              <Play className="w-8 h-8 ml-1 stroke-[1.5]" />
            </div>
            <p className="text-sm font-medium text-slate-400">Preview Viewport</p>
            <p className="text-xs text-slate-600 mt-1">
              Add video clips to the timeline to play preview
            </p>
          </div>
        )}

        {activeAudioFile && (
          <audio
            key={activeAudioFile.id}
            ref={audioRef}
            src={activeAudioFile.streamUrl}
            preload="auto"
            onLoadedMetadata={() => {
              if (audioRef.current && activeAudioClip) {
                const speed = activeAudioClip.speed || 1.0;
                const sourceOffset = Math.max(0, currentTime - activeAudioClip.start);
                audioRef.current.currentTime = Math.max(0, (activeAudioClip.trimIn || 0) + sourceOffset * speed);
                audioRef.current.playbackRate = speed;
                if (isPlaying) audioRef.current.play().catch(() => {});
              }
            }}
            onCanPlay={() => {
              if (audioRef.current && isPlaying && audioRef.current.paused) {
                audioRef.current.play().catch(() => {});
              }
            }}
            muted={isMuted}
          />
        )}

        {activeTransitionInfo &&
          (activeTransitionInfo.transition.type === 'dip_white' ||
            activeTransitionInfo.transition.type === 'flash' ||
            activeTransitionInfo.transition.type === 'film_burn') && (
            <div
              className="absolute inset-0 pointer-events-none"
              style={{
                backgroundColor:
                  activeTransitionInfo.transition.type === 'film_burn' ? '#ff7a18' : '#ffffff',
                opacity:
                  (activeTransitionInfo.phase === 'out'
                    ? activeTransitionInfo.progress * 2
                    : (1 - activeTransitionInfo.progress) * 2) *
                  (activeTransitionInfo.transition.type === 'film_burn' ? 0.55 : 0.85)
              }}
            />
          )}

        {activeTextOverlays.map((overlay) => {
          const baseSize = overlay.fontSize || 36;
          const scaledFontSize = Math.max(6, baseSize * previewScale);
          const scaledPad = Math.max(2, baseSize * 0.22 * previewScale);
          return (
            <div
              key={overlay.id}
              className="absolute pointer-events-none transition-all duration-75 text-center leading-tight whitespace-pre-wrap"
              style={{
                left: `${overlay.x}%`,
                top: `${overlay.y}%`,
                transform: 'translate(-50%, -50%)',
                fontSize: `${scaledFontSize}px`,
                padding: `${scaledPad}px`,
                color: overlay.fontColor || '#ffffff',
                backgroundColor: overlay.backgroundColor || 'transparent',
                fontFamily: overlay.fontFamily || 'sans-serif',
                textShadow: '1px 1px 2px rgba(0, 0, 0, 0.45)'
              }}
            >
              {overlay.text}
            </div>
          );
        })}
        </div>
      </div>

      <div className="h-14 bg-[#0f1011] border-t border-white/[0.07] px-5 flex items-center justify-between z-10">
        <div className="flex items-center space-x-2.5">
          <div className="font-mono text-xs text-white bg-white/[0.05] px-3 py-1.5 rounded-md tracking-wider">
            {formatTimecode(currentTime)}
          </div>
          <span className="text-[#62666d] text-xs font-mono">/</span>
          <div className="font-mono text-xs text-[#8a8f98]">
            {formatTimecode(totalDuration)}
          </div>
        </div>

        <div className="flex items-center space-x-3">
          <button
            onClick={() => onTimeUpdate(0)}
            title="Jump to Start"
            className="ui-press p-2 rounded-md text-[#8a8f98] hover:text-white hover:bg-white/[0.05]"
          >
            <SkipBack className="w-4 h-4" />
          </button>

          <button
            onClick={onPlayPauseToggle}
            className="ui-press w-9 h-9 rounded-full bg-white hover:bg-[#e5e5e6] text-[#08090a] flex items-center justify-center shadow-sm"
          >
            {isPlaying ? (
              <Pause className="w-4 h-4 fill-[#08090a]" />
            ) : (
              <Play className="w-4 h-4 ml-0.5 fill-[#08090a]" />
            )}
          </button>

          <button
            onClick={() => onTimeUpdate(Math.min(totalDuration, currentTime + 5))}
            title="Skip 5s Forward"
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-dark-700 transition-colors"
          >
            <SkipForward className="w-4 h-4" />
          </button>

          <button
            onClick={() => setIsLooping(!isLooping)}
            title="Toggle Loop"
            className={`ui-press p-1.5 rounded-md ${
              isLooping ? 'text-[#e4f222] bg-white/[0.06]' : 'text-[#8a8f98] hover:text-white hover:bg-white/[0.05]'
            }`}
          >
            <Repeat className="w-4 h-4" />
          </button>
        </div>

        <div className="flex items-center space-x-3">
          <div
            className="flex items-center space-x-1.5"
            title={`Master Peak: ${Math.round(peakLevel * 100)}%${isClipping ? ' (CLIPPING — click to reset)' : ''}`}
            onClick={() => setIsClipping(false)}
          >
            <div className="w-20 h-2 bg-[#161718] border border-white/[0.08] rounded-full overflow-hidden flex items-center">
              <div
                className="h-full transition-[width] duration-75"
                style={{
                  width: `${Math.round(peakLevel * 100)}%`,
                  backgroundColor:
                    peakLevel > 0.9 ? '#eb5757' : peakLevel > 0.7 ? '#e4f222' : '#27a644'
                }}
              />
            </div>
            <span
              className={`text-[9px] font-mono px-1 rounded cursor-pointer ${
                isClipping
                  ? 'bg-[#eb5757] text-white font-semibold'
                  : 'bg-white/[0.05] text-[#62666d]'
              }`}
            >
              CLIP
            </span>
          </div>

          <div className="flex items-center space-x-2">
            <button
              onClick={() => setIsMuted(!isMuted)}
              className="text-[#8a8f98] hover:text-white transition-colors"
            >
              {isMuted || volume === 0 ? (
                <VolumeX className="w-4 h-4 text-[#eb5757]" />
              ) : (
                <Volume2 className="w-4 h-4" />
              )}
            </button>
            <input
              type="range"
              min="0"
              max="1.5"
              step="0.05"
              value={isMuted ? 0 : volume}
              onChange={(e) => {
                const next = parseFloat(e.target.value);
                setLocalMasterVol(next);
                onMasterVolumeChange?.(next);
                if (isMuted) setIsMuted(false);
              }}
              className="w-16 h-1 bg-[#23252a] accent-[#d0d6e0] rounded cursor-pointer"
            />
          </div>

          <div className="h-4 w-px bg-white/[0.08]" />

          <button
            onClick={handleFullscreen}
            title="Fullscreen"
            className="ui-press p-1.5 rounded-md text-[#8a8f98] hover:text-white hover:bg-white/[0.05]"
          >
            <Maximize className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  );
};
