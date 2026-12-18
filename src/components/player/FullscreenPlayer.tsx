import { useEffect, useRef, useState, useMemo } from "react";
import { createPortal } from "react-dom";
import { usePlayer } from "@/contexts/PlayerContext";
import { SeekBar } from "./SeekBar";
import { VolumeBar } from "./VolumeBar";
import { YouTubeVideoModal } from "./YouTubeVideoModal";
import { useMongoFavorites } from "@/hooks/useMongoFavorites";
import { useAuth } from "@/contexts/AuthContext";
import { jiosaavnApi } from "@/lib/jiosaavn";
import {
  Play, Pause, SkipBack, SkipForward,
  Volume2, VolumeX, Shuffle, Repeat, Repeat1,
  Heart, Music2, Youtube, ChevronDown,
  ListMusic, Disc3, AlignLeft, Sparkles, ChevronUp,
  Maximize2, Minimize2, GripVertical,
} from "lucide-react";
import { cn } from "@/lib/utils";

interface FullscreenPlayerProps {
  isOpen: boolean;
  onClose: () => void;
}

const MOOD_VIDEOS: Record<string, string> = {
  romantic: "/videos/romantic.mp4",
  sad: "/videos/chill.mp4",
  party: "/videos/party.mp4",
  chill: "/videos/chill.mp4",
  devotional: "/videos/devotional.mp4",
  workout: "/videos/workout.mp4",
};

type VisualMode = "lyrics" | "focus" | "mood";

function formatTime(s: number): string {
  const m = Math.floor(s / 60);
  return `${m}:${Math.floor(s % 60).toString().padStart(2, "0")}`;
}

interface ParsedLyric {
  time: number;
  text: string;
}

function decodeHtmlEntities(str: string): string {
  return str
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#0?39;|&apos;/gi, "'")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">");
}

function parseLrc(lrc: string): ParsedLyric[] {
  const re = /\[(\d{2}):(\d{2})[.:](\d{2,3})\]/;
  return lrc.split("\n").reduce<ParsedLyric[]>((acc, line) => {
    const m = re.exec(line);
    if (m) {
      const time = +m[1] * 60 + +m[2] + +m[3] / (m[3].length === 3 ? 1000 : 100);
      const text = decodeHtmlEntities(line.replace(re, "").trim());
      acc.push({ time, text });
    } else {
      const text = decodeHtmlEntities(line.replace(/\[\w+:.*?\]/g, "").trim());
      if (text) acc.push({ time: -1, text });
    }
    return acc;
  }, []);
}

// ─── Floating Motes (pure CSS ambient particles) ───────────────────────────
function FloatingMotes() {
  const motes = useMemo(() =>
    Array.from({ length: 14 }, (_, i) => ({
      left: `${6 + (i * 7.1) % 88}%`,
      size: 2 + (i % 3),
      dur: `${8 + (i * 1.4) % 8}s`,
      delay: `${-((i * 1.9) % 10)}s`,
      opacity: 0.12 + (i % 4) * 0.06,
    })), []);

  return (
    <div className="absolute inset-0 pointer-events-none overflow-hidden z-[2]">
      {motes.map((m, i) => (
        <div
          key={i}
          style={{
            position: "absolute",
            bottom: "-10px",
            left: m.left,
            width: m.size,
            height: m.size,
            borderRadius: "50%",
            background: "white",
            boxShadow: `0 0 ${m.size * 3}px ${m.size}px rgba(255,255,255,0.45)`,
            animation: `fs-mote ${m.dur} ease-in-out infinite`,
            animationDelay: m.delay,
            willChange: "transform, opacity",
          }}
        />
      ))}
    </div>
  );
}

// ─── Apple Siri / Spatial Audio Layered Silk Wave ──────────────────────────
function SiriSpatialWave({
  analyser,
  isPlaying,
  progress,
}: {
  analyser: AnalyserNode | null;
  isPlaying: boolean;
  progress: number;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const rafRef = useRef<number>();
  const progressRef = useRef(progress);
  const isPlayingRef = useRef(isPlaying);
  const analyserRef = useRef(analyser);
  progressRef.current = progress;
  isPlayingRef.current = isPlaying;
  analyserRef.current = analyser;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const width = 280;
    const height = 56;
    canvas.width = width * dpr;
    canvas.height = height * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    let buf = analyserRef.current
      ? new Uint8Array(analyserRef.current.frequencyBinCount)
      : new Uint8Array(128);
    let smoothBass = 0.08;
    let smoothMid = 0.06;
    let smoothHigh = 0.05;
    let phaseSpeed = isPlayingRef.current ? 0.05 : 0.012;
    let phase = 0;

    const drawRibbon = (
      freq: number,
      phaseShift: number,
      amp: number,
      fillAlpha: number,
      strokeAlpha: number,
      lineWidth: number,
      invert = false
    ) => {
      const midY = height / 2;
      const steps = 72;
      const pts: { x: number; y: number }[] = [];

      for (let i = 0; i <= steps; i++) {
        const t = i / steps;
        const x = t * width;
        // Smooth bell envelope so both ends taper cleanly to zero
        const envelope = Math.pow(Math.sin(Math.PI * t), 2.35);
        const carrier = Math.sin(t * Math.PI * 2 * freq + phaseShift);
        const harmonic = Math.sin(t * Math.PI * 2 * (freq * 1.5) - phaseShift * 0.6) * 0.32;
        const rawY = (carrier + harmonic) * envelope * amp * (invert ? -1 : 1);
        pts.push({ x, y: midY - rawY });
      }

      // Soft translucent silk lobe fill between curve and centerline
      ctx.beginPath();
      ctx.moveTo(0, midY);
      for (let i = 0; i < pts.length; i++) {
        ctx.lineTo(pts[i].x, pts[i].y);
      }
      ctx.lineTo(width, midY);
      ctx.closePath();

      const grad = ctx.createLinearGradient(0, midY - amp - 4, 0, midY + amp + 4);
      grad.addColorStop(0, `rgba(255, 255, 255, ${fillAlpha})`);
      grad.addColorStop(0.5, `rgba(255, 255, 255, ${(fillAlpha * 0.35).toFixed(3)})`);
      grad.addColorStop(1, `rgba(255, 255, 255, ${fillAlpha})`);
      ctx.fillStyle = grad;
      ctx.fill();

      // Crisp luminous silk edge stroke
      ctx.beginPath();
      for (let i = 0; i < pts.length; i++) {
        if (i === 0) ctx.moveTo(pts[i].x, pts[i].y);
        else ctx.lineTo(pts[i].x, pts[i].y);
      }
      ctx.strokeStyle = `rgba(255, 255, 255, ${strokeAlpha})`;
      ctx.lineWidth = lineWidth;
      ctx.stroke();
    };

    const draw = () => {
      rafRef.current = requestAnimationFrame(draw);
      ctx.clearRect(0, 0, width, height);

      const now = performance.now();
      const playing = isPlayingRef.current;
      const activeAnalyser = analyserRef.current;

      let targetBass = 0.06;
      let targetMid = 0.04;
      let targetHigh = 0.03;

      if (playing) {
        let hasRealAudio = false;
        if (activeAnalyser) {
          if (buf.length !== activeAnalyser.frequencyBinCount) {
            buf = new Uint8Array(activeAnalyser.frequencyBinCount);
          }
          activeAnalyser.getByteFrequencyData(buf);
          let energySum = 0;
          for (let j = 0; j < Math.min(48, buf.length); j++) energySum += buf[j];
          if (energySum > 35) {
            hasRealAudio = true;
            let b = 0, m = 0, h = 0;
            for (let j = 1; j <= 10; j++) b += buf[j] || 0;
            for (let j = 11; j <= 28; j++) m += buf[j] || 0;
            for (let j = 29; j <= 52; j++) h += buf[j] || 0;
            targetBass = Math.min(1, Math.max(0.2, (b / 10 / 255) * 1.45));
            targetMid = Math.min(1, Math.max(0.16, (m / 18 / 255) * 1.65));
            targetHigh = Math.min(1, Math.max(0.12, (h / 24 / 255) * 2.0));
          }
        }

        if (!hasRealAudio) {
          const p = progressRef.current;
          const bpm = 122;
          const beatSec = 60 / bpm;
          const songBeat = (p > 0 ? p : now / 1000) / beatSec;
          const beatPhase = songBeat % 1;

          const kick = Math.pow(Math.max(0, 1 - beatPhase * 1.9), 2.4) * 0.65;
          const snare = (Math.floor(songBeat) % 2 === 1)
            ? Math.pow(Math.max(0, 1 - ((beatPhase + 0.5) % 1) * 2.1), 2) * 0.45
            : 0;
          const swell = (Math.sin(now * 0.0036) * 0.5 + 0.5) * 0.25;

          targetBass = Math.min(0.95, 0.25 + kick + swell * 0.5);
          targetMid = Math.min(0.92, 0.22 + snare + swell);
          targetHigh = Math.min(0.88, 0.18 + (Math.cos(now * 0.0055) * 0.5 + 0.5) * 0.35 + kick * 0.25);
        }
      }

      // Smooth spring interpolation while playing, gentle coast-down on pause
      const rateBass = playing ? (targetBass > smoothBass ? 0.3 : 0.12) : 0.025;
      const rateMid = playing ? (targetMid > smoothMid ? 0.28 : 0.12) : 0.025;
      const rateHigh = playing ? (targetHigh > smoothHigh ? 0.28 : 0.12) : 0.025;

      smoothBass += (targetBass - smoothBass) * rateBass;
      smoothMid += (targetMid - smoothMid) * rateMid;
      smoothHigh += (targetHigh - smoothHigh) * rateHigh;

      // Advance wave phase faster when playing & louder; smooth deceleration on pause
      const targetSpeed = playing ? 0.042 + smoothBass * 0.035 : 0.012;
      phaseSpeed += (targetSpeed - phaseSpeed) * 0.035;
      phase += phaseSpeed;

      const midY = height / 2;

      // Subtle resting center hairline
      const lineGrad = ctx.createLinearGradient(0, 0, width, 0);
      lineGrad.addColorStop(0, "rgba(255,255,255,0)");
      lineGrad.addColorStop(0.5, "rgba(255,255,255,0.22)");
      lineGrad.addColorStop(1, "rgba(255,255,255,0)");
      ctx.beginPath();
      ctx.moveTo(0, midY);
      ctx.lineTo(width, midY);
      ctx.strokeStyle = lineGrad;
      ctx.lineWidth = 1;
      ctx.stroke();

      // Additive light blending for overlapping Apple Siri glow
      ctx.save();
      ctx.globalCompositeOperation = "lighter";

      // 1. Primary Bass Silk Ribbon
      drawRibbon(2.1, phase, 22 * smoothBass, 0.18, 0.85, 1.6, false);

      // 2. Counter-Gliding Vocal / Mid Silk Ribbon
      drawRibbon(3.1, -phase * 1.25 + 1.2, 17 * smoothMid, 0.13, 0.55, 1.2, false);

      // 3. Delicate High-Frequency Shimmer Ribbon
      drawRibbon(4.2, phase * 1.6 + 2.5, 12 * smoothHigh, 0.09, 0.38, 1.0, false);

      // 4. Mirrored Spatial Reflection Lobe
      drawRibbon(2.1, phase + 0.4, 15 * smoothBass, 0.10, 0.34, 1.0, true);

      ctx.restore();
    };

    rafRef.current = requestAnimationFrame(draw);
    return () => { if (rafRef.current) cancelAnimationFrame(rafRef.current); };
  }, []);

  return (
    <div className="flex items-center justify-center w-full max-w-[290px] select-none pointer-events-none">
      <canvas
        ref={canvasRef}
        style={{ width: 280, height: 56, display: "block" }}
      />
    </div>
  );
}

// ─── Main Fullscreen Player Component ───────────────────────────────────────
export function FullscreenPlayer({ isOpen, onClose }: FullscreenPlayerProps) {
  const {
    currentTrack, queue, setQueue, isPlaying, progress, duration, volume,
    isShuffled, repeatMode, playTrack, togglePlay, nextTrack, previousTrack,
    seekTo, setVolume, toggleShuffle, toggleRepeat, analyser, isCrossfading,
  } = usePlayer();

  const { user } = useAuth();
  const { isFavorite, toggleFavorite } = useMongoFavorites();

  const [mounted, setMounted] = useState(false);
  const [rendered, setRendered] = useState(false);
  const [visible, setVisible] = useState(false);
  const [showContent, setShowContent] = useState(false);
  const [showYouTube, setShowYouTube] = useState(false);
  const [visualMode, setVisualMode] = useState<VisualMode>("lyrics");
  const [showQueue, setShowQueue] = useState(false);
  const [dragQueueIdx, setDragQueueIdx] = useState<number | null>(null);
  const [dragOverQueueIdx, setDragOverQueueIdx] = useState<number | null>(null);
  const [isBrowserFullscreen, setIsBrowserFullscreen] = useState(false);
  const [trackFlipKey, setTrackFlipKey] = useState(0);
  const prevTrackIdRef = useRef<string | null>(null);
  const [prevCoverUrl, setPrevCoverUrl] = useState<string | null>(null);
  const prevCoverRef = useRef<string | null>(null);
  const [lyrics, setLyrics] = useState<string | null>(null);
  const [activeLyricLine, setActiveLyricLine] = useState(0);
  const lyricsRef = useRef<HTMLDivElement>(null);
  const focusLyricRef = useRef<HTMLDivElement>(null);

  const parsedLyrics = useMemo(() => (lyrics ? parseLrc(lyrics) : []), [lyrics]);
  const isSyncedLyrics = useMemo(() => parsedLyrics.some((p) => p.time !== -1), [parsedLyrics]);

  // Track browser OS-level fullscreen state (hides tabs & taskbar)
  useEffect(() => {
    const syncFullscreen = () => {
      setIsBrowserFullscreen(!!document.fullscreenElement);
    };
    syncFullscreen();
    document.addEventListener("fullscreenchange", syncFullscreen);
    return () => document.removeEventListener("fullscreenchange", syncFullscreen);
  }, []);

  const toggleBrowserFullscreen = async () => {
    try {
      if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen();
      } else {
        await document.exitFullscreen();
      }
    } catch {
      // Ignore if browser blocks fullscreen request
    }
  };

  const handleClose = () => {
    if (document.fullscreenElement) {
      document.exitFullscreen().catch(() => {});
    }
    onClose();
  };

  // Trigger 3D cover flip only on track switches (not initial mount)
  useEffect(() => {
    if (!currentTrack?.id) return;
    if (prevTrackIdRef.current && prevTrackIdRef.current !== currentTrack.id) {
      setTrackFlipKey((k) => k + 1);
    }
    prevTrackIdRef.current = currentTrack.id;
  }, [currentTrack?.id]);

  // Smooth crossfade for mesh background when track changes
  useEffect(() => {
    if (!currentTrack?.coverUrl) return;
    if (prevCoverRef.current && prevCoverRef.current !== currentTrack.coverUrl) {
      setPrevCoverUrl(prevCoverRef.current);
      const t = setTimeout(() => setPrevCoverUrl(null), 800);
      prevCoverRef.current = currentTrack.coverUrl;
      return () => clearTimeout(t);
    }
    prevCoverRef.current = currentTrack.coverUrl;
  }, [currentTrack?.coverUrl]);

  // Compute upcoming tracks in queue
  const upcomingTracks = useMemo(() => {
    if (!currentTrack || queue.length <= 1) return [];
    const idx = queue.findIndex((t) => t.id === currentTrack.id);
    if (idx === -1) return queue.slice(0, 6);
    const after = queue.slice(idx + 1);
    const before = queue.slice(0, idx);
    return [...after, ...before].slice(0, 6);
  }, [queue, currentTrack]);

  const reorderUpcomingTracks = (fromIndex: number, toIndex: number) => {
    if (fromIndex === toIndex || !currentTrack) return;
    const idx = queue.findIndex((t) => t.id === currentTrack.id);
    if (idx === -1) {
      const nextQueue = [...queue];
      if (fromIndex >= nextQueue.length || toIndex >= nextQueue.length) return;
      const [moved] = nextQueue.splice(fromIndex, 1);
      nextQueue.splice(toIndex, 0, moved);
      setQueue(nextQueue);
      return;
    }

    const afterCount = queue.length - (idx + 1);
    if (fromIndex < afterCount && toIndex < afterCount) {
      const nextQueue = [...queue];
      const [moved] = nextQueue.splice(idx + 1 + fromIndex, 1);
      nextQueue.splice(idx + 1 + toIndex, 0, moved);
      setQueue(nextQueue);
      return;
    }

    const rotated = [queue[idx], ...queue.slice(idx + 1), ...queue.slice(0, idx)];
    if (fromIndex + 1 >= rotated.length || toIndex + 1 >= rotated.length) return;
    const [moved] = rotated.splice(fromIndex + 1, 1);
    rotated.splice(toIndex + 1, 0, moved);
    setQueue(rotated);
  };

  const moodVideoSrc = useMemo(() => {
    const m = currentTrack?.mood?.toLowerCase();
    return m && MOOD_VIDEOS[m] ? MOOD_VIDEOS[m] : MOOD_VIDEOS.chill;
  }, [currentTrack?.mood]);

  // Fetch lyrics
  useEffect(() => {
    if (!currentTrack?.id) return;
    setLyrics(null);
    lastLineRef.current = -1;
    setActiveLyricLine(0);
    jiosaavnApi.getLyrics(currentTrack.id, currentTrack.title, currentTrack.artist)
      .then((r) => setLyrics(r?.lyrics ?? null))
      .catch(() => setLyrics(null));
  }, [currentTrack?.id]);

  // ── Unified 60fps High-Performance Lyrics Engine (Exact Fluid Single Loop) ──
  const lastProgressRef = useRef(progress);
  const lastUpdateRef = useRef(performance.now());
  const lastLineRef = useRef(-1);
  const smoothedNowRef = useRef(progress);

  // Sync our interpolation baseline when React state updates
  useEffect(() => {
    lastProgressRef.current = progress;
    lastUpdateRef.current = performance.now();
    smoothedNowRef.current = progress;
  }, [progress]);

  useEffect(() => {
    const paintLineWords = (lineEl: Element | null | undefined, idx: number, now: number, withGlow: boolean) => {
      if (!lineEl || idx < 0 || !parsedLyrics[idx]) return;
      const wordEls = lineEl.querySelectorAll<HTMLElement>(".lyric-word");
      if (wordEls.length === 0) return;

      const lineStart = parsedLyrics[idx].time;
      if (lineStart === -1) return;
      const nextLine = parsedLyrics[idx + 1];
      const rawGap = nextLine ? nextLine.time - lineStart : 8;

      const words = Array.from(wordEls).map(el => el.textContent || "");
      const totalChars = words.reduce((sum, w) => sum + w.length, 0);
      const lineDur = Math.min(rawGap * 0.92, words.length * 1.0);

      let currentStartTime = lineStart;
      wordEls.forEach((el, wi) => {
        const word = words[wi];
        const weight = word.length + 1;
        const wDur = (weight / (totalChars + words.length)) * lineDur;

        const wStart = currentStartTime;
        const wEnd = wStart + wDur;
        currentStartTime = wEnd;

        if (now >= wEnd) {
          el.style.backgroundImage = "none";
          el.style.backgroundColor = "rgba(255, 255, 255, 0.98)";
          el.style.filter = "none";
        } else if (now < wStart) {
          el.style.backgroundImage = "none";
          el.style.backgroundColor = "rgba(255, 255, 255, 0.28)";
          el.style.filter = "none";
        } else {
          const fillPct = Math.max(0, Math.min(100, ((now - wStart) / wDur) * 100));
          const feather = 80;
          const gradientStart = (fillPct / 100) * (100 + feather) - feather;

          el.style.backgroundImage = `linear-gradient(to right, rgba(255,255,255,0.98) ${gradientStart}%, rgba(255,255,255,0.28) ${gradientStart + feather}%)`;
          el.style.backgroundColor = "transparent";
          el.style.filter = withGlow ? "drop-shadow(0 0 14px rgba(255,255,255,0.35))" : "none";
        }
      });
    };

    if (!isPlaying || !isSyncedLyrics || parsedLyrics.length === 0) {
      // When paused: keep current words painted cleanly, no jumps or resets
      const curTime = lastProgressRef.current;
      paintLineWords(lyricsRef.current?.querySelector(`[data-lyric="${activeLyricLine}"]`), activeLyricLine, curTime, false);
      paintLineWords(focusLyricRef.current, activeLyricLine, curTime, false);
      return;
    }

    let rafId: number;
    const loop = () => {
      rafId = requestAnimationFrame(loop);

      // Interpolate time smoothly between audio ticks
      const elapsed = (performance.now() - lastUpdateRef.current) / 1000;
      let now = lastProgressRef.current + elapsed;

      // Prevent micro-backward jumps due to audio timeupdate sync jitter
      if (Math.abs(now - smoothedNowRef.current) < 1.5) {
        now = Math.max(now, smoothedNowRef.current);
      }
      smoothedNowRef.current = now;

      // Find active line
      let activeIdx = 0;
      for (let i = 0; i < parsedLyrics.length; i++) {
        if (now >= parsedLyrics[i].time) activeIdx = i;
        else break;
      }

      // Update React state ONLY when active line changes (for smooth scroll)
      if (activeIdx !== lastLineRef.current) {
        lastLineRef.current = activeIdx;
        setActiveLyricLine(activeIdx);
      }

      // Direct DOM manipulation for words in both Lyrics view and Focus view (60fps, zero React overhead)
      paintLineWords(lyricsRef.current?.querySelector(`[data-lyric="${activeIdx}"]`), activeIdx, now, true);
      paintLineWords(focusLyricRef.current, activeIdx, now, true);
    };

    rafId = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(rafId);
  }, [isPlaying, isSyncedLyrics, parsedLyrics, activeLyricLine, visualMode]);

  // Smooth Apple-style 60fps interpolated scroll (layout-stable via offsetTop)
  const scrollRafRef = useRef<number>();
  const userScrollingRef = useRef(false);
  const userScrollTimerRef = useRef<number>();

  useEffect(() => {
    const container = lyricsRef.current;
    if (!container || visualMode === "focus" || activeLyricLine === -1 || parsedLyrics.length === 0) return;

    const activeEl = container.querySelector(`[data-lyric="${activeLyricLine}"]`) as HTMLElement | null;
    if (!activeEl) return;

    // Cancel any previous scroll glide
    if (scrollRafRef.current) cancelAnimationFrame(scrollRafRef.current);

    // Compute exact layout target (unaffected by CSS transform: scale)
    const targetTop = Math.max(
      0,
      activeEl.offsetTop + activeEl.offsetHeight / 2 - container.clientHeight * 0.42
    );

    // If user just manually scrolled, don't fight them for this line unless line changes
    userScrollingRef.current = false;

    const glide = () => {
      if (userScrollingRef.current || !lyricsRef.current) return;
      const cur = lyricsRef.current.scrollTop;
      const diff = targetTop - cur;
      if (Math.abs(diff) < 0.6) {
        lyricsRef.current.scrollTop = targetTop;
        return;
      }
      lyricsRef.current.scrollTop = cur + diff * 0.11;
      scrollRafRef.current = requestAnimationFrame(glide);
    };

    scrollRafRef.current = requestAnimationFrame(glide);
    return () => {
      if (scrollRafRef.current) cancelAnimationFrame(scrollRafRef.current);
    };
  }, [activeLyricLine, parsedLyrics.length, visualMode]);

  // Fallback for unsynced lyrics
  useEffect(() => {
    if (parsedLyrics.length === 0 || !duration || isSyncedLyrics) return;
    const pct = progress / duration;
    const idx = Math.min(Math.floor(pct * parsedLyrics.length), parsedLyrics.length - 1);
    if (idx !== lastLineRef.current) {
      lastLineRef.current = idx;
      setActiveLyricLine(idx);
    }
  }, [progress, duration, parsedLyrics, isSyncedLyrics]);

  // Open/close animation
  useEffect(() => {
    if (isOpen) {
      setRendered(true);
      requestAnimationFrame(() => setVisible(true));
      const t = setTimeout(() => setShowContent(true), 120);
      return () => clearTimeout(t);
    }
    setShowContent(false);
    setVisible(false);
    const t = setTimeout(() => setRendered(false), 500);
    return () => clearTimeout(t);
  }, [isOpen]);

  useEffect(() => { setMounted(true); return () => setMounted(false); }, []);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") handleClose(); };
    window.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    return () => { window.removeEventListener("keydown", onKey); document.body.style.overflow = ""; };
  }, [isOpen, onClose]);

  if (!mounted || !rendered || !currentTrack) return null;

  const fav = isFavorite(currentTrack.id);
  const pct = duration ? (progress / duration) * 100 : 0;

  const content = (
    <div
      className={cn(
        "fixed inset-0 z-[9999] overflow-hidden select-none bg-[#07070b]",
        "transition-opacity duration-500 ease-out",
        visible ? "opacity-100 pointer-events-auto" : "opacity-0 pointer-events-none"
      )}
    >
      {/* ════ ALL KEYFRAMES + STYLES ════════════════════════════════════════ */}
      <style>{`
        @property --fs-angle { syntax: '<angle>'; initial-value: 0deg; inherits: false; }

        /* Fullscreen border white comet */
        @keyframes fs-border-spin { from{--fs-angle:0deg} to{--fs-angle:360deg} }

        /* Album art border white comet */
        @keyframes fs-art-border-spin { from{--fs-angle:0deg} to{--fs-angle:360deg} }

        /* Realistic vinyl disc slow spin */
        @keyframes vinylSpin { from{transform:rotate(0deg)} to{transform:rotate(360deg)} }

        /* 3D Apple cover-flow lift & flip on track change */
        @keyframes fs-jacket-flip {
          0%   { transform:perspective(900px) rotateY(-14deg) scale(0.93) translateY(6px); opacity:0.85; }
          55%  { transform:perspective(900px) rotateY(3deg) scale(1.02) translateY(-2px); opacity:1; }
          100% { transform:perspective(900px) rotateY(0deg) scale(1) translateY(0); opacity:1; }
        }

        /* Floating motes drift upward */
        @keyframes fs-mote {
          0%   { opacity:0; transform:translateY(0) scale(1); }
          10%  { opacity:1; }
          85%  { opacity:0.6; }
          100% { opacity:0; transform:translateY(-85vh) scale(0.4) rotate(45deg); }
        }

        /* Living mesh-gradient drift (GPU-only) */
        @keyframes fs-mesh-1 {
          0%,100% { transform:translate3d(-6%, -4%, 0) scale(1.25) rotate(0deg); }
          50%     { transform:translate3d(6%, 5%, 0) scale(1.38) rotate(12deg); }
        }
        @keyframes fs-mesh-2 {
          0%,100% { transform:translate3d(8%, 6%, 0) scale(1.3) rotate(0deg); }
          50%     { transform:translate3d(-7%, -5%, 0) scale(1.2) rotate(-14deg); }
        }
        @keyframes fs-mesh-3 {
          0%,100% { transform:translate3d(0%, 8%, 0) scale(1.15); }
          50%     { transform:translate3d(-5%, -6%, 0) scale(1.32); }
        }

        /* Focus mode lyric entrance animation */
        @keyframes fs-focus-lyric-in {
          0%   { opacity:0; transform:translateY(10px) scale(0.97); filter:blur(4px); }
          100% { opacity:1; transform:translateY(0) scale(1); filter:blur(0px); }
        }
        @keyframes fs-focus-next-in {
          0%   { opacity:0; transform:translateY(6px); }
          100% { opacity:1; transform:translateY(0); }
        }

        /* Top/bottom horizontal shine sweep */
        @keyframes fs-shine-h {
          0%   { transform:translateX(-100%); }
          100% { transform:translateX(100vw); }
        }

        /* Scrollbar hide */
        .fs-scroll-hide::-webkit-scrollbar { display: none; }
        .fs-scroll-hide { -ms-overflow-style: none; scrollbar-width: none; }

        /* Fullscreen WHITE border light comet */
        .fs-border-light {
          position:absolute; inset:0; z-index:60; pointer-events:none;
          padding:2px; border-radius:0;
          background: conic-gradient(from var(--fs-angle),
            transparent 0deg,
            transparent 30deg,
            rgba(255,255,255,0.08) 45deg,
            rgba(255,255,255,0.7) 58deg,
            rgba(255,255,255,1) 65deg,
            rgba(255,255,255,0.7) 72deg,
            rgba(255,255,255,0.08) 85deg,
            transparent 100deg,
            transparent 360deg
          );
          -webkit-mask: linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0);
          -webkit-mask-composite: xor;
          mask-composite: exclude;
          animation: fs-border-spin 5s linear infinite;
          filter: blur(0.3px);
        }

        /* Album art WHITE border light comet */
        .fs-art-border {
          position:absolute; inset:-3px; z-index:3; pointer-events:none;
          border-radius:23px; padding:2.5px;
          background: conic-gradient(from var(--fs-angle),
            transparent 0deg,
            transparent 25deg,
            rgba(255,255,255,0.1) 42deg,
            rgba(255,255,255,0.8) 57deg,
            rgba(255,255,255,1) 65deg,
            rgba(255,255,255,0.8) 73deg,
            rgba(255,255,255,0.1) 88deg,
            transparent 105deg,
            transparent 360deg
          );
          -webkit-mask: linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0);
          -webkit-mask-composite: xor;
          mask-composite: exclude;
          animation: fs-art-border-spin 3.5s linear infinite;
        }
      `}</style>

      {/* ════ 100% OPAQUE SOLID BASE (ZERO TRANSPARENCY) ════════════════════ */}
      <div className="absolute inset-0 bg-[#07070b] z-0" />

      {/* Living Mesh-Gradient Background (Apple Music / Tidal style) */}
      <div className="absolute inset-0 z-0 overflow-hidden pointer-events-none">
        {/* Previous cover crossfade out */}
        {prevCoverUrl && (
          <img
            src={prevCoverUrl}
            alt=""
            className="absolute inset-0 w-full h-full object-cover scale-125 transition-opacity duration-700 opacity-0"
            style={{ filter: "blur(80px) brightness(0.42) saturate(1.4)" }}
          />
        )}

        {/* Layer 1: Primary drifting cover */}
        <img
          key={`mesh1-${currentTrack.coverUrl}`}
          src={currentTrack.coverUrl}
          alt=""
          className="absolute inset-0 w-full h-full object-cover"
          style={{
            filter: "blur(75px) brightness(0.44) saturate(1.45)",
            opacity: 0.85,
            animation: "fs-mesh-1 26s ease-in-out infinite",
            animationPlayState: isPlaying ? "running" : "paused",
            willChange: "transform",
          }}
        />

        {/* Layer 2: Secondary counter-drifting cover */}
        <img
          key={`mesh2-${currentTrack.coverUrl}`}
          src={currentTrack.coverUrl}
          alt=""
          className="absolute inset-0 w-full h-full object-cover mix-blend-screen"
          style={{
            filter: "blur(95px) brightness(0.32) saturate(1.6)",
            opacity: 0.45,
            animation: "fs-mesh-2 32s ease-in-out infinite",
            animationPlayState: isPlaying ? "running" : "paused",
            willChange: "transform",
          }}
        />

        {/* Layer 3: Deep core glow */}
        <img
          key={`mesh3-${currentTrack.coverUrl}`}
          src={currentTrack.coverUrl}
          alt=""
          className="absolute inset-0 w-full h-full object-cover"
          style={{
            filter: "blur(110px) brightness(0.28) saturate(1.3)",
            opacity: 0.5,
            animation: "fs-mesh-3 22s ease-in-out infinite",
            animationPlayState: isPlaying ? "running" : "paused",
            willChange: "transform",
          }}
        />

        {/* Optional Ambient Mood Video Layer (when Mood mode is active) */}
        {visualMode === "mood" && (
          <video
            key={moodVideoSrc}
            autoPlay
            loop
            muted
            playsInline
            className="absolute inset-0 w-full h-full object-cover transition-opacity duration-700"
            style={{
              opacity: 0.38,
              filter: "blur(6px) saturate(1.15)",
            }}
          >
            <source src={moodVideoSrc} type="video/mp4" />
          </video>
        )}

        {/* Opaque gradients that blend seamlessly with deep black */}
        <div className="absolute inset-0 bg-gradient-to-b from-[#07070b]/85 via-[#07070b]/50 to-[#07070b]/92" />
        <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_center,transparent_22%,#07070b_88%)]" />
      </div>

      {/* Horizontal shine sweeps */}
      <div className="absolute top-0 left-0 right-0 h-px overflow-hidden pointer-events-none z-[3]">
        <div style={{ position:"absolute", top:0, left:0, width:220, height:"100%", background:"linear-gradient(to right, transparent, rgba(255,255,255,0.7), transparent)", animation:"fs-shine-h 7s linear infinite" }} />
      </div>
      <div className="absolute bottom-0 left-0 right-0 h-px overflow-hidden pointer-events-none z-[3]">
        <div style={{ position:"absolute", top:0, left:0, width:220, height:"100%", background:"linear-gradient(to right, transparent, rgba(255,255,255,0.5), transparent)", animation:"fs-shine-h 7s linear 3.5s infinite" }} />
      </div>

      {/* Floating white motes */}
      <FloatingMotes />

      {/* ════ FULLSCREEN WHITE BORDER LIGHT ═════════════════════════════════ */}
      <div className="fs-border-light" />

      {/* ════ TOP PROGRESS BAR ══════════════════════════════════════════════ */}
      <div className="absolute top-0 left-0 right-0 h-[2px] bg-white/5 z-30">
        <div
          style={{
            height: "100%",
            width: `${pct}%`,
            background: "linear-gradient(to right, rgba(255,255,255,0.5), rgba(255,255,255,1))",
            transition: "width 0.3s linear",
            boxShadow: "0 0 12px 2px rgba(255,255,255,0.6)",
          }}
        />
      </div>

      {/* ════ TOP NAV BAR ═══════════════════════════════════════════════════ */}
      <div
        className={cn(
          "absolute top-0 left-0 right-0 z-20 flex items-center justify-between px-4 sm:px-6 pt-4 sm:pt-5 transition-all duration-500",
          showContent ? "opacity-100 translate-y-0" : "opacity-0 -translate-y-3"
        )}
      >
        <button
          onClick={handleClose}
          title="Close player"
          className="p-2.5 rounded-full bg-white/8 backdrop-blur-xl border border-white/12 hover:bg-white/15 hover:scale-110 transition-all duration-200"
        >
          <ChevronDown className="w-5 h-5 text-white/70" />
        </button>

        <div className="flex items-center gap-2 sm:gap-2.5">
          {/* Visual Mode Switcher Pill */}
          <div className="flex items-center p-1 rounded-full bg-white/[0.06] border border-white/10 backdrop-blur-xl">
            {(
              [
                { id: "lyrics", label: "Lyrics", icon: AlignLeft },
                { id: "focus", label: "Focus", icon: Disc3 },
                { id: "mood", label: "Mood", icon: Sparkles },
              ] as const
            ).map((mode) => {
              const Icon = mode.icon;
              const active = visualMode === mode.id;
              return (
                <button
                  key={mode.id}
                  onClick={() => setVisualMode(mode.id)}
                  className={cn(
                    "flex items-center gap-1 sm:gap-1.5 px-2.5 py-1 sm:px-3 sm:py-1.5 rounded-full text-[11px] font-semibold tracking-wide transition-all duration-300",
                    active
                      ? "bg-white text-[#07070b] shadow-[0_0_16px_rgba(255,255,255,0.45)]"
                      : "text-white/50 hover:text-white/85"
                  )}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{mode.label}</span>
                </button>
              );
            })}
          </div>

          {/* True Browser Fullscreen Toggle (hides tabs & taskbar) */}
          <button
            onClick={toggleBrowserFullscreen}
            title={isBrowserFullscreen ? "Exit full screen" : "True full screen (hide tabs & taskbar)"}
            className={cn(
              "p-2.5 rounded-full border backdrop-blur-xl transition-all duration-200 hover:scale-110",
              isBrowserFullscreen
                ? "text-[#07070b] bg-white border-white shadow-[0_0_16px_rgba(255,255,255,0.45)]"
                : "text-white/70 bg-white/8 border-white/12 hover:bg-white/15 hover:text-white"
            )}
          >
            {isBrowserFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
          </button>

          {user && (
            <button
              onClick={() => toggleFavorite(currentTrack.id, currentTrack)}
              className={cn(
                "p-2.5 rounded-full border transition-all duration-300 hover:scale-110",
                fav ? "text-white bg-white/20 border-white/30" : "text-white/40 bg-white/6 border-white/10 hover:text-white/80"
              )}
            >
              <Heart className={cn("w-5 h-5", fav && "fill-current")} />
            </button>
          )}
        </div>
      </div>

      {/* ════ MAIN CONTENT CONTAINER (PERFECTLY CENTERED & BALANCED) ════════ */}
      <div
        className={cn(
          "relative z-10 h-full w-full max-w-6xl mx-auto flex flex-col lg:flex-row items-center px-3 sm:px-10 lg:px-14 pt-16 pb-20 lg:py-0 gap-4 lg:gap-14 overflow-hidden transition-all duration-500",
          visualMode === "focus" ? "justify-center" : "justify-between"
        )}
      >

        {/* ── LEFT: LYRICS (Apple-smooth scroll, generous padding, zero clipping) ─ */}
        {visualMode !== "focus" && (
          <div
            ref={lyricsRef}
            onWheel={() => {
              userScrollingRef.current = true;
              if (scrollRafRef.current) cancelAnimationFrame(scrollRafRef.current);
              window.clearTimeout(userScrollTimerRef.current);
              userScrollTimerRef.current = window.setTimeout(() => {
                userScrollingRef.current = false;
              }, 2500);
            }}
            onTouchMove={() => {
              userScrollingRef.current = true;
              if (scrollRafRef.current) cancelAnimationFrame(scrollRafRef.current);
            }}
            className={cn(
              "relative w-full lg:w-auto flex-1 lg:flex-[1.15] max-w-2xl h-[calc(100dvh-11rem)] lg:h-[76vh] overflow-y-auto overflow-x-hidden fs-scroll-hide px-3 sm:px-8 focus:outline-none",
              showContent ? "opacity-100 translate-x-0" : "opacity-0 -translate-x-6"
            )}
            style={{
              transition: "opacity 0.6s ease, transform 0.6s ease",
              willChange: "scroll-position",
              WebkitMaskImage: "linear-gradient(to bottom, transparent 0%, black 14%, black 86%, transparent 100%)",
              maskImage: "linear-gradient(to bottom, transparent 0%, black 14%, black 86%, transparent 100%)",
            }}
          >
          {parsedLyrics.length > 0 ? (
            <div className="space-y-6 py-[38vh]">
              {parsedLyrics.map((line, index) => {
                const isActive = index === activeLyricLine;
                const distance = Math.abs(index - activeLyricLine);
                const isPast = index < activeLyricLine;
                const isClickable = line.time !== -1;
                const words = line.text.split(" ").filter((w) => w.length > 0);

                // Fluid scale, opacity & subtle Apple depth-of-field on distant lines
                const scale = isActive ? 1.03 : Math.max(0.78, 0.95 - distance * 0.045);
                const lineOpacity = isActive
                  ? 1
                  : Math.max(0.09, isPast ? 0.36 - distance * 0.05 : 0.26 - distance * 0.04);
                const lineBlur = distance >= 2 ? Math.min(1.6, (distance - 1) * 0.55) : 0;

                return (
                  <div
                    key={index}
                    data-lyric={index}
                    onClick={() => isClickable && seekTo(line.time)}
                    className={cn(
                      "lyric-line max-w-[93%] text-xl sm:text-3xl lg:text-[2.65rem] font-black leading-[1.28] tracking-tight select-none",
                      isClickable ? "cursor-pointer" : "cursor-default"
                    )}
                    style={{
                      transform: `scale(${scale})`,
                      opacity: lineOpacity,
                      filter: lineBlur > 0 ? `blur(${lineBlur}px)` : "none",
                      transition: "transform 0.65s cubic-bezier(0.22, 1, 0.36, 1), opacity 0.55s ease, filter 0.55s ease",
                      transformOrigin: "left center",
                      willChange: "transform, opacity",
                    }}
                  >
                    {isSyncedLyrics && line.time !== -1 ? (
                      <span>
                        {words.map((word, wi) => (
                          <span
                            key={wi}
                            className="lyric-word"
                            style={{
                              backgroundColor: isPast ? "rgba(255, 255, 255, 0.98)" : "rgba(255, 255, 255, 0.26)",
                              backgroundImage: "none",
                              WebkitBackgroundClip: "text",
                              backgroundClip: "text",
                              WebkitTextFillColor: "transparent",
                              display: "inline-block",
                              filter: "none",
                              padding: "0.24em 0.14em",
                              marginTop: "-0.16em",
                              marginBottom: "-0.16em",
                              willChange: "background-image, filter",
                            }}
                          >
                            {word}
                          </span>
                        ))}
                      </span>
                    ) : (
                      <span
                        style={{
                          color: isPast ? "rgba(255,255,255,0.45)" : isActive ? "rgba(255,255,255,1)" : "rgba(255,255,255,0.22)",
                          transition: "color 0.4s ease",
                        }}
                      >
                        {line.text || "♪"}
                      </span>
                    )}
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="h-full flex flex-col items-center justify-center gap-4">
              <Music2 className="w-16 h-16 text-white/10" />
              <p className="text-xl text-white/20 italic font-light">No lyrics available</p>
            </div>
          )}
        </div>
        )}

        {/* ── RIGHT: PHYSICAL VINYL JACKET + AESTHETIC STUDIO CONTROLS ───── */}
        <div
          className={cn(
            "flex-col items-center justify-center gap-3 sm:gap-4 pb-4 transition-all duration-600",
            visualMode === "focus"
              ? "flex w-full max-w-md max-h-[calc(100dvh-8.5rem)] lg:max-h-none overflow-y-auto lg:overflow-visible fs-scroll-hide py-2 lg:py-0 lg:scale-105"
              : "hidden lg:flex flex-[0.85] max-w-sm",
            showContent ? "opacity-100 translate-y-0" : "opacity-0 translate-y-6"
          )}
        >
          {/* Physical Album Jacket with Tuck-In Spinning Vinyl & Track Switch Flip */}
          <div
            className="relative flex items-center justify-center pr-10"
            style={{
              transform: isPlaying ? "translateX(0px)" : "translateX(20px)",
              transition: "transform 0.65s cubic-bezier(0.22, 1, 0.36, 1)",
            }}
          >
            {/* Blurred ambient color aura behind jacket */}
            <div
              className="absolute rounded-[28px]"
              style={{
                inset: -14,
                background: `url(${currentTrack.coverUrl}) center/cover`,
                filter: "blur(36px) brightness(0.45)",
                borderRadius: 28,
              }}
            />

            {/* Tuck-in / Slide-out Wrapper for Vinyl Record */}
            <div
              className="absolute pointer-events-none"
              style={{
                width: 215,
                height: 215,
                right: -24,
                top: "50%",
                marginTop: -107.5,
                zIndex: 1,
                transform: isPlaying ? "translateX(0px) scale(1)" : "translateX(-68px) scale(0.92)",
                opacity: isPlaying ? 1 : 0.65,
                transition: "transform 0.65s cubic-bezier(0.22, 1, 0.36, 1), opacity 0.55s ease",
                willChange: "transform, opacity",
              }}
            >
              {/* Apple "Liquid Glass" Frosted Tinted Vinyl Record */}
              <div
                className="relative w-full h-full rounded-full overflow-hidden"
                style={{
                  background: "rgba(255, 255, 255, 0.10)",
                  backdropFilter: "blur(18px) saturate(1.4)",
                  boxShadow: "0 14px 40px rgba(0,0,0,0.65), 0 0 28px rgba(255,255,255,0.14), inset 0 0 0 1.5px rgba(255,255,255,0.42)",
                  animation: "vinylSpin 16s linear infinite",
                  animationPlayState: isPlaying ? "running" : "paused",
                }}
              >
                {/* Song-tinted translucent glass core */}
                <img
                  src={currentTrack.coverUrl}
                  alt=""
                  className="absolute inset-0 w-full h-full object-cover scale-125"
                  style={{
                    filter: "blur(18px) saturate(1.85) brightness(0.92)",
                    opacity: 0.62,
                  }}
                />

                {/* Frosted glass radial depth & bright specular bevel rim */}
                <div
                  className="absolute inset-0 rounded-full"
                  style={{
                    background: "radial-gradient(circle at center, rgba(255,255,255,0.16) 0%, rgba(255,255,255,0.06) 58%, rgba(255,255,255,0.22) 93%, rgba(255,255,255,0.48) 100%)",
                  }}
                />

                {/* Etched light-catching micro-grooves */}
                <div
                  className="absolute inset-0 rounded-full"
                  style={{
                    background: "repeating-radial-gradient(circle at center, transparent 0, transparent 2.5px, rgba(255,255,255,0.095) 3px, rgba(0,0,0,0.1) 3.8px, transparent 4.5px)",
                  }}
                />

                {/* Spinning anisotropic glass sheen reflections */}
                <div
                  className="absolute inset-0 rounded-full opacity-55"
                  style={{
                    background: "conic-gradient(from 40deg, transparent 0deg, rgba(255,255,255,0.34) 36deg, transparent 78deg, transparent 180deg, rgba(255,255,255,0.32) 216deg, transparent 258deg)",
                  }}
                />

                {/* Frosted glass center collar + record label */}
                <div className="absolute inset-0 flex items-center justify-center">
                  <div className="w-24 h-24 rounded-full bg-white/15 border border-white/30 backdrop-blur-md flex items-center justify-center shadow-inner">
                    <div className="w-20 h-20 rounded-full overflow-hidden border border-white/35 shadow-lg flex items-center justify-center relative">
                      <img
                        src={currentTrack.coverUrl}
                        alt=""
                        className="w-full h-full object-cover"
                      />
                      {/* Spindle hole */}
                      <div className="absolute w-4 h-4 rounded-full bg-[#0a0a0f] border border-white/45 shadow-inner" />
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* Physical Album Jacket (Performs 3D Apple spring flip on track change) */}
            <div
              key={trackFlipKey}
              className="relative overflow-hidden z-[2]"
              style={{
                width: 226,
                height: 226,
                borderRadius: 20,
                boxShadow: "0 24px 60px rgba(0,0,0,0.85), 0 0 0 1px rgba(255,255,255,0.08)",
                animation: trackFlipKey > 0 ? "fs-jacket-flip 0.58s cubic-bezier(0.22, 1, 0.36, 1) forwards" : "none",
              }}
            >
              {prevCoverUrl && (
                <img
                  src={prevCoverUrl}
                  alt=""
                  className="absolute inset-0 w-full h-full object-cover transition-opacity duration-500 opacity-0"
                />
              )}
              <img
                src={currentTrack.coverUrl}
                alt={currentTrack.title}
                className="relative w-full h-full object-cover"
              />
              {/* Embossed inner sleeve shadow & top gloss bevel */}
              <div className="absolute inset-0 pointer-events-none" style={{ boxShadow: "inset 0 0 35px rgba(0,0,0,0.4), inset 0 1px 0 rgba(255,255,255,0.25)", borderRadius: 20 }} />
            </div>

            {/* Flowing white border comet light around the album jacket */}
            <div className="fs-art-border" style={{ width: 232, height: 232, left: "50%", marginLeft: -136 }} />
          </div>

          {/* Track info (Clean Editorial Typography) */}
          <div className="text-center px-2 z-[2] mt-1">
            <h2 className="text-lg font-bold text-white/95 leading-tight line-clamp-2 tracking-tight">
              {decodeHtmlEntities(currentTrack.title)}
            </h2>
            <p className="text-xs text-white/45 mt-1 font-medium tracking-[0.2em] uppercase">
              {decodeHtmlEntities(currentTrack.artist)}
              {currentTrack.mood ? (
                <span className="text-white/25"> • {currentTrack.mood}</span>
              ) : null}
            </p>
            {isCrossfading && (
              <span className="inline-flex items-center gap-1.5 mt-2 px-2.5 py-0.5 rounded-full bg-white/10 border border-white/20 text-[9px] font-bold tracking-[0.22em] uppercase text-white/90 animate-pulse">
                <Sparkles className="w-2.5 h-2.5" />
                Automix
              </span>
            )}
          </div>

          {/* Focus Mode Animated Lyrics Stage */}
          {visualMode === "focus" && parsedLyrics[activeLyricLine]?.text && (
            <div className="w-full max-w-md px-4 py-1 flex flex-col items-center text-center gap-1.5 z-[2]">
              <div
                key={`focus-active-${activeLyricLine}`}
                ref={focusLyricRef}
                className="text-base sm:text-lg font-bold leading-[1.45] tracking-tight select-none"
                style={{
                  animation: "fs-focus-lyric-in 0.48s cubic-bezier(0.22, 1, 0.36, 1) forwards",
                }}
              >
                {isSyncedLyrics && parsedLyrics[activeLyricLine].time !== -1 ? (
                  <span>
                    {parsedLyrics[activeLyricLine].text
                      .split(" ")
                      .filter((w) => w.length > 0)
                      .map((word, wi) => (
                        <span
                          key={wi}
                          className="lyric-word"
                          style={{
                            backgroundColor: "rgba(255, 255, 255, 0.28)",
                            backgroundImage: "none",
                            WebkitBackgroundClip: "text",
                            backgroundClip: "text",
                            WebkitTextFillColor: "transparent",
                            display: "inline-block",
                            padding: "0.14em 0.12em",
                            willChange: "background-image, filter",
                          }}
                        >
                          {word}
                        </span>
                      ))}
                  </span>
                ) : (
                  <span className="text-white/90">
                    {parsedLyrics[activeLyricLine].text}
                  </span>
                )}
              </div>

              {parsedLyrics[activeLyricLine + 1]?.text && (
                <p
                  key={`focus-next-${activeLyricLine + 1}`}
                  className="text-xs font-medium text-white/30 line-clamp-1 max-w-sm"
                  style={{
                    animation: "fs-focus-next-in 0.55s cubic-bezier(0.22, 1, 0.36, 1) 0.08s both",
                  }}
                >
                  {parsedLyrics[activeLyricLine + 1].text}
                </p>
              )}
            </div>
          )}

          {/* Apple Siri / Spatial Audio Layered Silk Wave */}
          <div className="w-full z-[2] flex justify-center py-0.5">
            <SiriSpatialWave
              analyser={analyser}
              isPlaying={isPlaying}
              progress={progress}
            />
          </div>

          {/* Seek bar (Pure White Glow) */}
          <div className="w-full z-[2] px-1">
            <SeekBar
              value={progress}
              duration={duration || currentTrack.duration || 0}
              isPlaying={isPlaying}
              onSeek={seekTo}
              size="fullscreen"
            />
            <div className="flex justify-between mt-1 text-[10px] text-white/30 font-mono tracking-widest">
              <span>{formatTime(progress)}</span>
              <span>{formatTime(duration || currentTrack.duration || 0)}</span>
            </div>
          </div>

          {/* Playback controls */}
          <div className="flex items-center gap-3 z-[2]">
            <button onClick={toggleShuffle} className={cn("p-2 rounded-full transition-all duration-200 hover:scale-110", isShuffled ? "text-white bg-white/15" : "text-white/35 hover:text-white/70")}>
              <Shuffle className="w-4 h-4" />
            </button>

            <button onClick={previousTrack} className="p-2.5 rounded-full bg-white/8 hover:bg-white/15 transition-all duration-200 hover:scale-110 text-white/70 hover:text-white border border-white/10">
              <SkipBack className="w-5 h-5" />
            </button>

            {/* Play/Pause — frosted glass */}
            <button
              onClick={togglePlay}
              className="relative flex items-center justify-center transition-all duration-300 hover:scale-105 active:scale-95"
              style={{
                width: 60, height: 60, borderRadius: 18,
                background: "rgba(255,255,255,0.12)",
                backdropFilter: "blur(20px)",
                border: "1.5px solid rgba(255,255,255,0.25)",
                boxShadow: isPlaying
                  ? "0 0 0 1px rgba(255,255,255,0.1), 0 8px 32px rgba(0,0,0,0.5), 0 0 50px rgba(255,255,255,0.12)"
                  : "0 0 0 1px rgba(255,255,255,0.08), 0 8px 32px rgba(0,0,0,0.4)",
              }}
            >
              {isPlaying ? <Pause className="w-6 h-6 text-white" /> : <Play className="w-6 h-6 text-white ml-0.5" />}
            </button>

            <button onClick={nextTrack} className="p-2.5 rounded-full bg-white/8 hover:bg-white/15 transition-all duration-200 hover:scale-110 text-white/70 hover:text-white border border-white/10">
              <SkipForward className="w-5 h-5" />
            </button>

            <button onClick={toggleRepeat} className={cn("p-2 rounded-full transition-all duration-200 hover:scale-110", repeatMode !== "none" ? "text-white bg-white/15" : "text-white/35 hover:text-white/70")}>
              {repeatMode === "one" ? <Repeat1 className="w-4 h-4" /> : <Repeat className="w-4 h-4" />}
            </button>
          </div>

          {/* Volume + YouTube */}
          <div className="flex items-center gap-3 z-[2]">
            <div
              className="flex items-center gap-2 px-3 py-2 border border-white/10"
              style={{ borderRadius: 999, background: "rgba(255,255,255,0.06)", backdropFilter: "blur(16px)" }}
            >
              <button onClick={() => setVolume(volume === 0 ? 0.7 : 0)} className="text-white/40 hover:text-white transition-colors">
                {volume === 0 ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
              </button>
              <VolumeBar value={volume} onChange={setVolume} variant="white" className="w-20" />
            </div>

            <button
              onClick={() => setShowYouTube(true)}
              className="flex items-center gap-1.5 px-3 py-2 rounded-full border border-white/10 bg-white/5 text-white/40 hover:text-white/80 hover:bg-white/10 transition-all duration-200 text-xs font-medium"
              style={{ backdropFilter: "blur(16px)" }}
            >
              <Youtube className="w-3.5 h-3.5" />
              <span>Watch</span>
            </button>
          </div>
        </div>
      </div>

      {/* ════ MOBILE MINI TRANSPORT BAR (Lyrics / Mood mode on < lg phones) ════ */}
      {visualMode !== "focus" && showContent && (
        <div
          className="fixed bottom-4 left-4 z-40 flex lg:hidden items-center gap-1.5 px-2.5 py-1.5 rounded-full border border-white/15 shadow-xl"
          style={{
            background: "rgba(255, 255, 255, 0.08)",
            backdropFilter: "blur(20px)",
          }}
        >
          <button
            onClick={previousTrack}
            className="p-2 rounded-full text-white/75 hover:text-white active:scale-90 transition-all"
            title="Previous"
          >
            <SkipBack className="w-4 h-4" />
          </button>
          <button
            onClick={togglePlay}
            className="w-9 h-9 rounded-full bg-white text-[#07070b] flex items-center justify-center shadow active:scale-95 transition-transform"
            title={isPlaying ? "Pause" : "Play"}
          >
            {isPlaying ? <Pause className="w-4 h-4 fill-current" /> : <Play className="w-4 h-4 fill-current ml-0.5" />}
          </button>
          <button
            onClick={nextTrack}
            className="p-2 rounded-full text-white/75 hover:text-white active:scale-90 transition-all"
            title="Next"
          >
            <SkipForward className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* ════ INTERACTIVE "UP NEXT" QUEUE PILL & DRAWER ═════════════════════ */}
      {upcomingTracks.length > 0 && showContent && (
        <div className="fixed bottom-4 right-4 lg:bottom-5 lg:right-6 z-40 flex flex-col items-end gap-2">
          {/* Expandable Mini Queue Drawer */}
          {showQueue && (
            <div
              className="w-[calc(100vw-2rem)] max-w-72 rounded-2xl p-3 border border-white/12 shadow-2xl overflow-hidden"
              style={{
                background: "rgba(12, 12, 18, 0.85)",
                backdropFilter: "blur(24px)",
              }}
            >
              <div className="flex items-center justify-between px-2 pb-2 mb-1.5 border-b border-white/10">
                <span className="text-[10px] font-bold uppercase tracking-[0.2em] text-white/50 flex items-center gap-1.5">
                  <ListMusic className="w-3.5 h-3.5 text-white/70" />
                  Up Next
                </span>
                <span className="text-[10px] text-white/30 font-mono">{upcomingTracks.length} tracks</span>
              </div>
              <div className="space-y-1 max-h-60 overflow-y-auto fs-scroll-hide">
                {upcomingTracks.map((track, index) => {
                  const isDragging = dragQueueIdx === index;
                  const isDragTarget = dragOverQueueIdx === index && dragQueueIdx !== null && dragQueueIdx !== index;
                  return (
                    <div
                      key={`${track.id}-${index}`}
                      draggable
                      onDragStart={(e) => {
                        setDragQueueIdx(index);
                        e.dataTransfer.effectAllowed = "move";
                        e.dataTransfer.setData("text/plain", String(index));
                      }}
                      onDragOver={(e) => {
                        e.preventDefault();
                        e.dataTransfer.dropEffect = "move";
                        if (dragOverQueueIdx !== index) setDragOverQueueIdx(index);
                      }}
                      onDragLeave={() => {
                        if (dragOverQueueIdx === index) setDragOverQueueIdx(null);
                      }}
                      onDrop={(e) => {
                        e.preventDefault();
                        if (dragQueueIdx !== null && dragQueueIdx !== index) {
                          reorderUpcomingTracks(dragQueueIdx, index);
                        }
                        setDragQueueIdx(null);
                        setDragOverQueueIdx(null);
                      }}
                      onDragEnd={() => {
                        setDragQueueIdx(null);
                        setDragOverQueueIdx(null);
                      }}
                      onClick={() => {
                        playTrack(track);
                        setShowQueue(false);
                      }}
                      className={cn(
                        "w-full flex items-center gap-2 p-1.5 rounded-xl hover:bg-white/10 transition-all text-left group cursor-grab active:cursor-grabbing select-none border border-transparent",
                        isDragging && "opacity-40 scale-[0.98]",
                        isDragTarget && "border-white/40 bg-white/15"
                      )}
                    >
                      <GripVertical className="w-3.5 h-3.5 text-white/25 group-hover:text-white/60 transition-colors flex-shrink-0" />
                      <img
                        src={track.coverUrl}
                        alt=""
                        draggable={false}
                        className="w-9 h-9 rounded-lg object-cover flex-shrink-0 border border-white/10"
                      />
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-semibold text-white/85 truncate group-hover:text-white">
                          {track.title}
                        </p>
                        <p className="text-[10px] text-white/40 truncate">{track.artist}</p>
                      </div>
                      <Play className="w-3.5 h-3.5 text-white/0 group-hover:text-white/80 transition-colors flex-shrink-0 mr-1" />
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Sleek Up Next Glass Pill */}
          <button
            onClick={() => setShowQueue((prev) => !prev)}
            className="flex items-center gap-2.5 pl-2 pr-3.5 py-1.5 rounded-full border border-white/12 hover:border-white/25 transition-all duration-200 hover:scale-[1.02] shadow-xl"
            style={{
              background: "rgba(255, 255, 255, 0.06)",
              backdropFilter: "blur(20px)",
            }}
          >
            <img
              src={upcomingTracks[0].coverUrl}
              alt=""
              className="w-7 h-7 rounded-full object-cover border border-white/20"
            />
            <div className="text-left max-w-[95px] sm:max-w-[140px]">
              <p className="text-[9px] uppercase tracking-[0.18em] text-white/40 font-semibold leading-none">
                Up Next
              </p>
              <p className="text-xs font-semibold text-white/85 truncate mt-0.5 leading-none">
                {upcomingTracks[0].title}
              </p>
            </div>
            <ChevronUp
              className={cn(
                "w-3.5 h-3.5 text-white/50 transition-transform duration-300",
                showQueue && "rotate-180"
              )}
            />
          </button>
        </div>
      )}
    </div>
  );

  return createPortal(
    <>
      {content}
      {currentTrack && (
        <YouTubeVideoModal
          isOpen={showYouTube}
          onClose={() => setShowYouTube(false)}
          title={currentTrack.title}
          artist={currentTrack.artist}
          coverUrl={currentTrack.coverUrl}
        />
      )}
    </>,
    document.body
  );
}
