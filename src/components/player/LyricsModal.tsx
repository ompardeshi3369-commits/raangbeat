import { useEffect, useState, useMemo, useRef } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Music2, RefreshCw, ExternalLink, Play, Pause, Maximize2 } from "lucide-react";
import { usePlayer } from "@/contexts/PlayerContext";
import { cn } from "@/lib/utils";

interface ParsedLyric {
  time: number;
  text: string;
}

const parseLrc = (lrc: string): ParsedLyric[] => {
  const lines = lrc.split(/\r?\n/);
  const result: ParsedLyric[] = [];
  const timeRegex = /\[(\d{1,2}):(\d{2})(?:[.:](\d{1,3}))?\]/g;

  for (const line of lines) {
    const matches = [...line.matchAll(timeRegex)];
    const text = line.replace(/\[[^\]]*\]/g, "").trim();
    if (!text) continue;
    if (matches.length > 0) {
      for (const match of matches) {
        const mins = parseInt(match[1], 10);
        const secs = parseInt(match[2], 10);
        const msStr = (match[3] || "0").padEnd(3, "0").slice(0, 3);
        const time = mins * 60 + secs + parseInt(msStr, 10) / 1000;
        result.push({ time, text });
      }
    } else {
      result.push({ time: -1, text });
    }
  }
  return result.sort((a, b) => a.time - b.time);
};

function geniusSearchUrl(title: string, artist: string): string {
  const q = encodeURIComponent(`${title} ${artist}`);
  return `https://genius.com/search?q=${q}`;
}

function formatTime(s: number): string {
  const mins = Math.floor(s / 60);
  const secs = Math.floor(s % 60);
  return `${mins}:${secs.toString().padStart(2, "0")}`;
}

interface LyricsModalProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  artist: string;
  lyrics: string | null;
  mood?: string | null;
  onRefresh?: () => void;
  isRefreshing?: boolean;
}

const PARTICLES = [
  { left: "12%", top: "20%", size: 2.5, delay: "0s", dur: "9s" },
  { left: "78%", top: "16%", size: 2, delay: "1.4s", dur: "11s" },
  { left: "26%", top: "68%", size: 3, delay: "2.1s", dur: "10s" },
  { left: "84%", top: "58%", size: 2, delay: "0.7s", dur: "12s" },
  { left: "52%", top: "38%", size: 2.5, delay: "3s", dur: "8.5s" },
  { left: "64%", top: "82%", size: 2, delay: "1.8s", dur: "10.5s" },
];

export function LyricsModal({
  isOpen,
  onClose,
  title,
  artist,
  lyrics,
  onRefresh,
  isRefreshing,
}: LyricsModalProps) {
  const { currentTrack, isPlaying, progress, duration, seekTo, togglePlay, analyser } = usePlayer();
  const scrollViewportRef = useRef<HTMLDivElement>(null);
  const bassGlowRef = useRef<HTMLDivElement>(null);

  const lastProgressRef = useRef(progress);
  const lastUpdateRef = useRef(performance.now());
  const smoothedNowRef = useRef(progress);
  const lastLineRef = useRef(-1);
  const userScrollingRef = useRef(false);
  const userScrollTimerRef = useRef<number>();

  const parsedLyrics = useMemo(() => (lyrics ? parseLrc(lyrics) : []), [lyrics]);
  const isSyncedLyrics = useMemo(() => parsedLyrics.some((p) => p.time !== -1), [parsedLyrics]);
  const [activeLine, setActiveLine] = useState(0);

  const coverUrl = currentTrack?.coverUrl || "";
  const totalDuration = duration || currentTrack?.duration || 0;

  useEffect(() => {
    lastProgressRef.current = progress;
    lastUpdateRef.current = performance.now();
    smoothedNowRef.current = progress;
  }, [progress]);

  // Reset active line when track/lyrics change
  useEffect(() => {
    lastLineRef.current = -1;
    setActiveLine(0);
  }, [title, lyrics]);

  // Unsynced fallback progression based on track progress
  useEffect(() => {
    if (isSyncedLyrics || parsedLyrics.length === 0 || !totalDuration) return;
    const pct = Math.min(1, Math.max(0, progress / totalDuration));
    const idx = Math.min(Math.floor(pct * parsedLyrics.length), parsedLyrics.length - 1);
    if (idx !== lastLineRef.current) {
      lastLineRef.current = idx;
      setActiveLine(idx);
    }
  }, [progress, totalDuration, parsedLyrics.length, isSyncedLyrics]);

  // Live audio-reactive bass glow behind the lyrics
  useEffect(() => {
    if (!isOpen) return;
    let rafId = 0;
    let buf = new Uint8Array(128);
    let smoothBass = 0.15;

    const tick = () => {
      rafId = requestAnimationFrame(tick);
      let target = isPlaying ? 0.35 + (Math.sin(performance.now() * 0.004) * 0.5 + 0.5) * 0.2 : 0.12;
      if (isPlaying && analyser) {
        if (buf.length !== analyser.frequencyBinCount) {
          buf = new Uint8Array(analyser.frequencyBinCount);
        }
        analyser.getByteFrequencyData(buf);
        let b = 0;
        for (let i = 1; i <= 10; i++) b += buf[i] || 0;
        const avg = b / 10 / 255;
        if (avg > 0.02) target = Math.min(1, 0.2 + avg * 1.1);
      }
      smoothBass += (target - smoothBass) * 0.12;
      if (bassGlowRef.current) {
        bassGlowRef.current.style.opacity = (0.18 + smoothBass * 0.34).toFixed(3);
        bassGlowRef.current.style.transform = `scale(${(0.95 + smoothBass * 0.18).toFixed(3)})`;
      }
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [isOpen, isPlaying, analyser]);

  // 60fps Word-by-Word Karaoke Highlight Loop
  useEffect(() => {
    const paintLineWords = (idx: number, now: number, withGlow: boolean) => {
      const container = scrollViewportRef.current;
      if (!container || idx < 0 || !parsedLyrics[idx]) return;
      const lineEl = container.querySelector(`[data-line-index="${idx}"]`);
      if (!lineEl) return;
      const wordEls = lineEl.querySelectorAll<HTMLElement>(".lm-lyric-word");
      if (wordEls.length === 0) return;

      const lineStart = parsedLyrics[idx].time;
      if (lineStart === -1) return;
      const nextLine = parsedLyrics[idx + 1];
      const rawGap = nextLine ? nextLine.time - lineStart : 8;

      const words = Array.from(wordEls).map((el) => el.textContent || "");
      const totalChars = words.reduce((sum, w) => sum + w.length, 0);
      const lineDur = Math.min(rawGap * 0.92, words.length * 1.0);

      let cursor = lineStart;
      wordEls.forEach((el, wi) => {
        const wDur = ((words[wi].length + 1) / (totalChars + words.length)) * lineDur;
        const wStart = cursor;
        const wEnd = wStart + wDur;
        cursor = wEnd;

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
          el.style.filter = withGlow ? "drop-shadow(0 0 12px rgba(255,255,255,0.38))" : "none";
        }
      });
    };

    if (!isOpen || !isSyncedLyrics || parsedLyrics.length === 0) return;

    if (!isPlaying) {
      paintLineWords(activeLine, lastProgressRef.current, false);
      return;
    }

    let rafId = 0;
    const loop = () => {
      rafId = requestAnimationFrame(loop);
      const elapsed = (performance.now() - lastUpdateRef.current) / 1000;
      let now = lastProgressRef.current + elapsed;
      if (Math.abs(now - smoothedNowRef.current) < 1.5) {
        now = Math.max(now, smoothedNowRef.current);
      }
      smoothedNowRef.current = now;

      let idx = 0;
      for (let i = 0; i < parsedLyrics.length; i++) {
        if (now >= parsedLyrics[i].time) idx = i;
        else break;
      }

      if (idx !== lastLineRef.current) {
        lastLineRef.current = idx;
        setActiveLine(idx);
      }
      paintLineWords(idx, now, true);
    };

    rafId = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(rafId);
  }, [isOpen, isPlaying, isSyncedLyrics, parsedLyrics, activeLine]);

  // Smoothly center active lyric inside viewport
  useEffect(() => {
    if (!isOpen || userScrollingRef.current) return;
    const viewport = scrollViewportRef.current;
    if (!viewport || activeLine < 0) return;
    const activeEl = viewport.querySelector(`[data-line-index="${activeLine}"]`) as HTMLElement | null;
    if (!activeEl) return;

    const targetScroll =
      activeEl.offsetTop - viewport.clientHeight / 2 + activeEl.clientHeight / 2;

    requestAnimationFrame(() => {
      viewport.scrollTo({ top: Math.max(0, targetScroll), behavior: "smooth" });
    });
  }, [activeLine, isOpen]);

  const handleOpenFullscreen = () => {
    onClose();
    window.dispatchEvent(new CustomEvent("open-fullscreen"));
  };

  const geniusUrl = geniusSearchUrl(title, artist);

  return (
    <Dialog open={isOpen} onOpenChange={onClose}>
      <DialogContent className="sm:max-w-lg rounded-3xl border border-white/15 bg-[#090b12]/92 backdrop-blur-3xl shadow-[0_28px_80px_rgba(0,0,0,0.85),inset_0_1px_0_rgba(255,255,255,0.16)] overflow-hidden p-0 text-white">
        <style>{`
          @keyframes lm-mesh-a {
            0%, 100% { transform: translate(-8%, -6%) scale(1.35) rotate(0deg); }
            50% { transform: translate(8%, 8%) scale(1.5) rotate(12deg); }
          }
          @keyframes lm-mesh-b {
            0%, 100% { transform: translate(10%, 8%) scale(1.4) rotate(0deg); }
            50% { transform: translate(-10%, -8%) scale(1.3) rotate(-14deg); }
          }
          @keyframes lm-particle-float {
            0%, 100% { transform: translateY(0px) scale(1); opacity: 0.2; }
            50% { transform: translateY(-18px) scale(1.35); opacity: 0.65; }
          }
          .lm-scroll-hide {
            scrollbar-width: none;
            -ms-overflow-style: none;
          }
          .lm-scroll-hide::-webkit-scrollbar {
            display: none;
          }
        `}</style>

        {/* Apple Album-Cover Animated Mesh Background + Audio-Reactive Aura */}
        <div className="absolute inset-0 z-0 pointer-events-none overflow-hidden">
          {coverUrl && (
            <>
              <img
                src={coverUrl}
                alt=""
                className="absolute inset-0 w-full h-full object-cover blur-3xl saturate-150 opacity-45"
                style={{ animation: "lm-mesh-a 16s ease-in-out infinite" }}
              />
              <img
                src={coverUrl}
                alt=""
                className="absolute inset-0 w-full h-full object-cover blur-3xl saturate-150 opacity-30 mix-blend-screen"
                style={{ animation: "lm-mesh-b 22s ease-in-out infinite" }}
              />
            </>
          )}
          <div className="absolute inset-0 bg-gradient-to-b from-[#07080e]/75 via-[#090b13]/72 to-[#07080e]/90" />

          {/* Live audio-reactive radial halo */}
          <div
            ref={bassGlowRef}
            className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-80 h-80 rounded-full pointer-events-none transition-opacity duration-200"
            style={{
              background: "radial-gradient(circle, rgba(103, 232, 249, 0.28) 0%, rgba(232, 121, 249, 0.14) 45%, transparent 72%)",
              filter: "blur(32px)",
              opacity: 0.22,
            }}
          />

          {/* Subtle drifting micro-particles */}
          {PARTICLES.map((p, idx) => (
            <span
              key={idx}
              className="absolute rounded-full bg-white/70"
              style={{
                left: p.left,
                top: p.top,
                width: p.size,
                height: p.size,
                animation: `lm-particle-float ${p.dur} ease-in-out ${p.delay} infinite`,
              }}
            />
          ))}
        </div>

        <div className="relative z-10 flex flex-col">
          {/* Clean Frosted Header with Album Art */}
          <div className="px-6 pt-5 pb-3 border-b border-white/10">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-3 text-white pr-7">
                {coverUrl ? (
                  <img
                    src={coverUrl}
                    alt={title}
                    className="w-11 h-11 rounded-xl object-cover border border-white/20 shadow-lg flex-shrink-0"
                  />
                ) : (
                  <div className="w-11 h-11 rounded-xl bg-white/10 border border-white/15 flex items-center justify-center flex-shrink-0">
                    <Music2 className="w-5 h-5 text-white/80" />
                  </div>
                )}

                <div className="flex-1 min-w-0 text-left">
                  <p className="text-base font-bold truncate leading-tight text-white">{title}</p>
                  <p className="text-xs font-normal text-white/60 truncate mt-0.5">{artist}</p>
                </div>

                <div className="flex items-center gap-1.5 flex-shrink-0">
                  <a
                    href={geniusUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    title="View lyrics on Genius"
                    className="flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-medium bg-white/10 hover:bg-white/20 text-white/85 hover:text-white transition-all border border-white/15"
                  >
                    <ExternalLink className="w-3 h-3" />
                    Genius
                  </a>

                  {onRefresh && (
                    <button
                      onClick={onRefresh}
                      disabled={isRefreshing}
                      className="p-1.5 rounded-full bg-white/10 hover:bg-white/20 text-white/80 hover:text-white border border-white/15 transition-colors disabled:opacity-50"
                      title="Refresh lyrics"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? "animate-spin" : ""}`} />
                    </button>
                  )}
                </div>
              </DialogTitle>
            </DialogHeader>
          </div>

          {/* Scrollable Lyrics Area with Hidden Scrollbar & Top/Bottom Fade Mask */}
          <div
            ref={scrollViewportRef}
            onWheel={() => {
              userScrollingRef.current = true;
              window.clearTimeout(userScrollTimerRef.current);
              userScrollTimerRef.current = window.setTimeout(() => {
                userScrollingRef.current = false;
              }, 2400);
            }}
            onTouchMove={() => {
              userScrollingRef.current = true;
              window.clearTimeout(userScrollTimerRef.current);
              userScrollTimerRef.current = window.setTimeout(() => {
                userScrollingRef.current = false;
              }, 2400);
            }}
            className="h-[380px] overflow-y-auto px-6 lm-scroll-hide relative"
            style={{
              WebkitMaskImage: "linear-gradient(to bottom, transparent 0%, black 14%, black 86%, transparent 100%)",
              maskImage: "linear-gradient(to bottom, transparent 0%, black 14%, black 86%, transparent 100%)",
            }}
          >
            {parsedLyrics.length > 0 ? (
              <div className="space-y-4 py-36">
                {parsedLyrics.map((line, index) => {
                  const isActive = index === activeLine;
                  const distance = Math.abs(index - activeLine);
                  const isPast = index < activeLine;
                  const isClickable = line.time !== -1;
                  const words = line.text.split(" ").filter((w) => w.length > 0);
                  const scale = isActive ? 1.03 : Math.max(0.88, 0.97 - distance * 0.03);
                  const opacity = isActive
                    ? 1
                    : Math.max(0.16, isPast ? 0.38 - distance * 0.06 : 0.32 - distance * 0.05);

                  return (
                    <div
                      key={index}
                      data-line-index={index}
                      onClick={() => isClickable && seekTo(line.time)}
                      className={cn(
                        "text-xl font-bold leading-snug tracking-tight select-none",
                        isClickable ? "cursor-pointer" : "cursor-default"
                      )}
                      style={{
                        transform: `scale(${scale})`,
                        opacity,
                        transformOrigin: "left center",
                        transition: "transform 0.55s cubic-bezier(0.22, 1, 0.36, 1), opacity 0.45s ease",
                      }}
                    >
                      {isSyncedLyrics && line.time !== -1 ? (
                        <span>
                          {words.map((word, wi) => (
                            <span
                              key={wi}
                              className="lm-lyric-word inline-block"
                              style={{
                                backgroundColor: isPast ? "rgba(255, 255, 255, 0.96)" : "rgba(255, 255, 255, 0.28)",
                                backgroundImage: "none",
                                WebkitBackgroundClip: "text",
                                backgroundClip: "text",
                                WebkitTextFillColor: "transparent",
                                padding: "0.14em 0.13em",
                                marginTop: "-0.14em",
                                marginBottom: "-0.14em",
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
                            color: isActive ? "rgba(255,255,255,0.98)" : "rgba(255,255,255,0.42)",
                            textShadow: isActive ? "0 0 18px rgba(255,255,255,0.35)" : "none",
                            transition: "color 0.4s ease, text-shadow 0.4s ease",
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
              <div className="flex flex-col items-center justify-center h-full text-white/60 gap-4">
                <Music2 className="w-12 h-12 opacity-30" />
                <p className="text-sm">Lyrics not available for this song</p>
                <a
                  href={geniusUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center gap-2 px-4 py-2 rounded-full bg-white/10 hover:bg-white/20 text-white/85 text-sm font-medium transition-all border border-white/15"
                >
                  <ExternalLink className="w-4 h-4" />
                  Search lyrics on Genius
                </a>
              </div>
            )}
          </div>

          {/* Mini Liquid-Glass Footer Bar */}
          <div className="px-6 py-3 border-t border-white/10 bg-black/25 backdrop-blur-xl flex items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={togglePlay}
                className="w-9 h-9 rounded-full bg-white text-[#090b12] flex items-center justify-center shadow-lg hover:scale-105 active:scale-95 transition-transform"
                title={isPlaying ? "Pause" : "Play"}
              >
                {isPlaying ? (
                  <Pause className="w-4 h-4 fill-current" />
                ) : (
                  <Play className="w-4 h-4 fill-current ml-0.5" />
                )}
              </button>
              <span className="text-xs font-mono text-white/55 tabular-nums">
                {formatTime(progress)} / {formatTime(totalDuration)}
              </span>
            </div>

            <button
              type="button"
              onClick={handleOpenFullscreen}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-white/10 hover:bg-white/20 border border-white/15 text-xs font-medium text-white/90 hover:text-white transition-all"
            >
              <Maximize2 className="w-3.5 h-3.5" />
              Fullscreen
            </button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
