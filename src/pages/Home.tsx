import { useState, useEffect, useMemo, useRef } from "react";
import { usePlayer, Track } from "@/contexts/PlayerContext";
import { jiosaavnApi, JioSaavnTrack } from "@/lib/jiosaavn";
import { deduplicateSongs, shuffleArray, isDevotionalContent } from "@/lib/musicUtils";
import { BassReactiveBackground } from "@/components/effects/BassReactiveBackground";

import { TrendingSection } from "@/components/home/TrendingSection";
import { GlassCard } from "@/components/ui/GlassCard";
import { AnimatedActionButton } from "@/components/ui/AnimatedActionButton";
import { AudioVisualizer } from "@/components/effects/AudioVisualizer";
import { AIRecommendations } from "@/components/ai/AIRecommendations";
import { AddToPlaylistModal } from "@/components/playlist/AddToPlaylistModal";
import { Play, Pause, Heart, Loader2, Sparkles, ListMusic, Flame } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { Navigate, Link, useSearchParams } from "react-router-dom";
import { useMongoFavorites } from "@/hooks/useMongoFavorites";
import { MainLayout } from "@/components/layout/MainLayout";
import { cn } from "@/lib/utils";

// Detect mood from song title/artist keywords
const ROMANTIC_KEYWORDS = ["love", "ishq", "pyar", "dil", "mohabbat", "sanam", "jaan", "tumse", "tere", "teri", "sajna", "sajan", "humsafar", "mehboob", "aashiq", "valentine", "romance", "romantic", "pyaar", "dhadkan", "zindagi", "pehli nazar", "deewaniyat", "sitaare"];
const PARTY_KEYWORDS = ["party", "dance", "dj", "beat", "club", "naach", "nachle", "garba", "balle", "bhangra", "moves", "groove", "baby", "swag", "remix", "mashup", "gaana", "dhol", "peene", "thumka"];
const CHILL_KEYWORDS = ["chill", "relax", "soft", "calm", "peace", "soothing", "sufi", "acoustic", "unplugged", "lofi", "meditation", "instrumental", "breeze", "arz kiya hai"];
const DEVOTIONAL_KEYWORDS = ["bhajan", "aarti", "prayer", "devotional", "bhakti", "chalisa", "rama", "shiva", "ganesha", "namo", "shlok", "stotra", "mahadev", "bappa", "darshan", "shri", "namah", "vithal", "radha", "shyam", "hare", "krishna", "parvati", "kailash", "bhole", "bajrang", "shankar"];
const WORKOUT_KEYWORDS = ["workout", "gym", "pump", "energy", "power", "strong", "run", "fire", "ziddi", "beast", "motivation", "dhurandhar"];

function detectMood(title: string, artist: string): string {
  const text = `${title} ${artist}`.toLowerCase();

  // Explicit overrides for specific songs/artists to prevent false positives
  if (text.includes("hanumankind") || text.includes("dhurandhar")) return "workout";
  if (text.includes("udit narayan") && text.includes("cheez badi")) return "party";
  if (text.includes("hanuman") && !text.includes("hanumankind")) return "devotional"; // Only tag Hanuman if NOT Hanumankind

  // Explicit overrides for specific songs/artists to prevent false positives
  if (text.includes("hanumankind") || text.includes("dhurandhar")) return "workout";
  if (text.includes("udit narayan") && text.includes("cheez badi")) return "party";
  if (text.includes("hanuman") && !text.includes("hanumankind")) return "devotional"; // Only tag Hanuman if NOT Hanumankind

  const matches = (keywords: string[]) =>
    keywords.some(k => {
      const escapedK = k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const regex = new RegExp(`\\b${escapedK}\\b`, 'i');
      return regex.test(text);
    });

  if (text.includes("chalisa")) return "devotional";

  // Priority logic
  if (matches(DEVOTIONAL_KEYWORDS)) return "devotional";
  if (matches(PARTY_KEYWORDS)) return "party";
  if (matches(WORKOUT_KEYWORDS)) return "workout";
  if (matches(CHILL_KEYWORDS)) return "chill";
  if (matches(ROMANTIC_KEYWORDS)) return "romantic";

  return "romantic"; // Default for Bollywood
}

function parseHeroLyrics(raw: string): Array<{ time: number; text: string }> {
  const lines = raw.split(/\r?\n/);
  const parsed: Array<{ time: number; text: string }> = [];
  const timeRegex = /\[(\d{1,2}):(\d{2})(?:[.:](\d{1,3}))?\]/g;

  for (const line of lines) {
    const matches = [...line.matchAll(timeRegex)];
    const text = line.replace(/\[[^\]]*\]/g, "").trim();
    if (!text) continue;
    if (matches.length > 0) {
      for (const m of matches) {
        const mins = parseInt(m[1], 10);
        const secs = parseInt(m[2], 10);
        const msStr = (m[3] || "0").padEnd(3, "0").slice(0, 3);
        const time = mins * 60 + secs + parseInt(msStr, 10) / 1000;
        parsed.push({ time, text });
      }
    } else {
      parsed.push({ time: -1, text });
    }
  }
  return parsed.sort((a, b) => a.time - b.time);
}

// Convert JioSaavn track to internal Track format
const jiosaavnToTrack = (song: JioSaavnTrack, mood?: string): Track => ({
  id: song.id,
  title: song.title,
  artist: song.artist,
  artistId: song.artistId,
  coverUrl: song.coverUrl,
  audioUrl: song.audioUrl,
  duration: song.duration,
  mood,
  tags: song.tags,
  year: song.year,
  language: song.language,
});

const moodEmojis: Record<string, string> = {
  romantic: "💕",
  chill: "🌿",
  party: "🎉",
  devotional: "🙏",
  workout: "💪",
};

const moodColors: Record<string, string> = {
  romantic: "from-pink-500/20 to-red-500/10", // Kept unchanged as requested
  chill: "from-emerald-500/30 to-teal-500/20",
  party: "from-violet-600/30 to-fuchsia-600/20",
  devotional: "from-amber-500/40 to-orange-600/40", // Made significantly more visible
  workout: "from-red-600/30 to-orange-600/20",
};

// Filter out remixes, mashups, DJ edits — show only original songs
const isOriginalSong = (title: string) => {
  const t = title.toLowerCase();
  return ![
    "remix", "mashup", "dj ", "lofi", " mix", "medley",
    "jukebox", "nonstop", "non stop", "karaoke", "tribute",
    "cover", "reprint", "re-print", "edited", "radio edit",
    "extended", "instrumental", "reprise",
  ].some(kw => t.includes(kw));
};

// Global cache to prevent refetching and loading lag when navigating back to Home
let cachedHomeTracks: Track[] | null = null;
let cachedAllTracksPage = 1;
let cachedHasMore = true;

export default function Home() {
  const { user, isLoading: authLoading } = useAuth();
  const { currentTrack, queue, progress, isPlaying, playTrack, togglePlay, setQueue } = usePlayer();
  const { toggleFavorite, isFavorite } = useMongoFavorites();
  const [searchParams] = useSearchParams();
  const showAI = searchParams.get('ai') === 'true';

  const [apiTracks, setApiTracks] = useState<Track[]>(cachedHomeTracks || []);
  const [isLoading, setIsLoading] = useState(!cachedHomeTracks);
  const [allTracksPage, setAllTracksPage] = useState(cachedAllTracksPage);
  const [visibleCount, setVisibleCount] = useState(20); // start with 20 cards, expand on demand
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(cachedHasMore);
  const [playlistTrack, setPlaylistTrack] = useState<Track | null>(null); // shared modal
  const [heroLyricsRaw, setHeroLyricsRaw] = useState<string | null>(null);
  const [heroActiveIdx, setHeroActiveIdx] = useState(0);
  const heroLyricLineRef = useRef<HTMLDivElement>(null);
  const heroLastProgressRef = useRef(0);
  const heroLastUpdateRef = useRef(performance.now());
  const heroSmoothedNowRef = useRef(0);
  const heroLastLineRef = useRef(-1);
  const TRACKS_PER_PAGE = 20;

  // Derived featured track (kept above early returns so hooks stay unconditional)
  const featuredTrack = currentTrack || apiTracks[0];
  const currentMood = currentTrack?.mood || null;
  const isHeroTrackPlaying = currentTrack?.id === featuredTrack?.id && isPlaying;

  useEffect(() => {
    heroLastProgressRef.current = progress;
    heroLastUpdateRef.current = performance.now();
    heroSmoothedNowRef.current = progress;
  }, [progress]);

  useEffect(() => {
    let cancelled = false;
    setHeroActiveIdx(0);
    heroLastLineRef.current = -1;
    if (!featuredTrack?.id) {
      setHeroLyricsRaw(null);
      return;
    }
    if (featuredTrack.id.startsWith("jiosaavn_")) {
      const actualId = featuredTrack.id.replace("jiosaavn_", "");
      jiosaavnApi
        .getLyrics(actualId, featuredTrack.title, featuredTrack.artist)
        .then((res) => {
          if (!cancelled) setHeroLyricsRaw(res?.lyrics || null);
        })
        .catch(() => {
          if (!cancelled) setHeroLyricsRaw(null);
        });
    } else {
      setHeroLyricsRaw(null);
    }
    return () => {
      cancelled = true;
    };
  }, [featuredTrack?.id, featuredTrack?.title, featuredTrack?.artist]);

  const parsedHeroLyrics = useMemo(
    () => (heroLyricsRaw ? parseHeroLyrics(heroLyricsRaw) : []),
    [heroLyricsRaw]
  );

  const isHeroSyncedLyrics = useMemo(
    () => parsedHeroLyrics.some((l) => l.time !== -1),
    [parsedHeroLyrics]
  );

  // 60fps Word-by-Word Apple Karaoke Sweep matching FullscreenPlayer
  useEffect(() => {
    const paintWords = (idx: number, now: number, withGlow: boolean) => {
      const lineEl = heroLyricLineRef.current;
      if (!lineEl || idx < 0 || !parsedHeroLyrics[idx]) return;
      const wordEls = lineEl.querySelectorAll<HTMLElement>(".hero-lyric-word");
      if (wordEls.length === 0) return;

      const lineStart = parsedHeroLyrics[idx].time;
      if (lineStart === -1) return;
      const nextLine = parsedHeroLyrics[idx + 1];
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

    if (!isHeroTrackPlaying || !isHeroSyncedLyrics || parsedHeroLyrics.length === 0) {
      paintWords(heroActiveIdx, heroLastProgressRef.current, false);
      return;
    }

    let rafId = 0;
    const loop = () => {
      rafId = requestAnimationFrame(loop);
      const elapsed = (performance.now() - heroLastUpdateRef.current) / 1000;
      let now = heroLastProgressRef.current + elapsed;
      if (Math.abs(now - heroSmoothedNowRef.current) < 1.5) {
        now = Math.max(now, heroSmoothedNowRef.current);
      }
      heroSmoothedNowRef.current = now;

      let activeIdx = 0;
      for (let i = 0; i < parsedHeroLyrics.length; i++) {
        if (now >= parsedHeroLyrics[i].time) activeIdx = i;
        else break;
      }

      if (activeIdx !== heroLastLineRef.current) {
        heroLastLineRef.current = activeIdx;
        setHeroActiveIdx(activeIdx);
      }
      paintWords(activeIdx, now, true);
    };

    rafId = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(rafId);
  }, [isHeroTrackPlaying, isHeroSyncedLyrics, parsedHeroLyrics, heroActiveIdx]);

  const heroLyricSpotlight = useMemo(() => {
    if (parsedHeroLyrics.length === 0) return null;
    const idx = isHeroSyncedLyrics && currentTrack?.id === featuredTrack?.id ? heroActiveIdx : 0;
    return {
      index: idx,
      current: parsedHeroLyrics[idx]?.text || "",
      next: parsedHeroLyrics[idx + 1]?.text || "",
      isSynced: isHeroSyncedLyrics && currentTrack?.id === featuredTrack?.id,
    };
  }, [parsedHeroLyrics, isHeroSyncedLyrics, currentTrack?.id, featuredTrack?.id, heroActiveIdx]);

  // Load songs from JioSaavn API
  useEffect(() => {
    const loadApiSongs = async () => {
      // CACHE FIX: If we already have tracks in memory, load them instantly without overwriting user's active queue
      if (cachedHomeTracks && cachedHomeTracks.length > 0) {
        const cachedNonDevotional = cachedHomeTracks.filter(
          (t) => t.mood !== "devotional" && !isDevotionalContent(t.title, t.artist)
        );
        setQueue((prev) =>
          prev.length > 0
            ? prev
            : cachedNonDevotional.length > 0
              ? cachedNonDevotional
              : cachedHomeTracks!
        );
        return;
      }

      setIsLoading(true);
      try {
        // Random page 1-4 so every visit shows different songs
        const rp = () => Math.floor(Math.random() * 4) + 1;

        const [
          trendingRes,
          newReleasesRes,
          romanticRes,
          partyRes,
          chillRes,
          workoutRes,
          devotionalRes,
          popRes
        ] = await Promise.all([
          jiosaavnApi.getTrending(rp(), 40),
          jiosaavnApi.getNewReleases(rp(), 40),
          jiosaavnApi.getSongsByMood("romantic", rp(), 20),
          jiosaavnApi.getSongsByMood("party", rp(), 20),
          jiosaavnApi.getSongsByMood("chill", rp(), 30),
          jiosaavnApi.getSongsByMood("workout", rp(), 30),
          jiosaavnApi.getSongsByMood("devotional", rp(), 15),
          jiosaavnApi.searchSongs("latest bollywood hindi", rp(), 20),
        ]);

        // Combine and filter — only original songs with lyrics, no mashups
        const allSongs = [
          ...(trendingRes?.songs || []),
          ...(newReleasesRes?.songs || []),
          ...(romanticRes?.songs || []),
          ...(partyRes?.songs || []),
          ...(chillRes?.songs || []),
          ...(workoutRes?.songs || []),
          ...(devotionalRes?.songs || []),
          ...(popRes?.songs || []),
        ].filter(song => song.hasLyrics && isOriginalSong(song.title));

        // Deduplicate + shuffle for fresh order every visit
        const uniqueSongs = deduplicateSongs(allSongs);
        const shuffledSongs = shuffleArray(uniqueSongs);

        // Assign moods
        const tracks = shuffledSongs.map((song) =>
          jiosaavnToTrack(song as JioSaavnTrack, detectMood(song.title, song.artist))
        );

        setApiTracks(tracks);
        // Only seed the initial queue if empty — never overwrite an active album/mix/custom queue
        const nonDevotional = tracks.filter(
          (t) => t.mood !== "devotional" && !isDevotionalContent(t.title, t.artist)
        );
        const initialQueue = nonDevotional.length > 0 ? nonDevotional : tracks;
        setQueue((prev) => (prev.length > 0 ? prev : initialQueue));
        
        // Save to cache so next visit is instant!
        cachedHomeTracks = tracks;
      } catch (error) {
        console.error("Error loading songs from JioSaavn:", error);
      } finally {
        setIsLoading(false);
      }
    };

    if (user) {
      loadApiSongs();
    }
  }, [user, setQueue]);

  // Load more: first expand already-loaded tracks, then fetch from API
  const loadMoreTracks = async () => {
    if (isLoadingMore) return;

    // If there are more cached tracks not yet shown, just reveal them
    const currentShown = visibleCount;
    const totalLoaded = apiTracks.length - 15; // first 15 in trending
    if (currentShown < totalLoaded) {
      setVisibleCount(prev => prev + TRACKS_PER_PAGE);
      return;
    }

    if (!hasMore) return;
    setIsLoadingMore(true);
    try {
      const nextPage = allTracksPage + 1;
      const [trendingRes, newReleasesRes] = await Promise.all([
        jiosaavnApi.getTrending(nextPage, 20),
        jiosaavnApi.getNewReleases(nextPage, 20),
      ]);
      const newSongs = [
        ...(trendingRes?.songs || []),
        ...(newReleasesRes?.songs || []),
      ].filter(s => s.hasLyrics && isOriginalSong(s.title));

      if (newSongs.length === 0) {
        setHasMore(false);
        cachedHasMore = false;
      } else {
        const newTracks = newSongs.map(s => jiosaavnToTrack(s as JioSaavnTrack, detectMood(s.title, s.artist)));
        setApiTracks(prev => {
          const existingIds = new Set(prev.map(t => t.id));
          const updated = [...prev, ...newTracks.filter(t => !existingIds.has(t.id))];
          cachedHomeTracks = updated; // Update cache
          return updated;
        });
        setVisibleCount(prev => prev + TRACKS_PER_PAGE);
        setAllTracksPage(nextPage);
        cachedAllTracksPage = nextPage;
      }
    } catch (err) {
      console.error("Error loading more tracks:", err);
    } finally {
      setIsLoadingMore(false);
    }
  };



  if (authLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <Loader2 className="w-12 h-12 text-primary animate-spin" />
      </div>
    );
  }

  if (!user) return <Navigate to="/login" replace />;

  const sonicStackTracks = (() => {
    if (!featuredTrack) return [];
    const idx = queue.findIndex((t) => t.id === featuredTrack.id);
    const pool =
      queue.length > 1
        ? idx === -1
          ? queue
          : [...queue.slice(idx + 1), ...queue.slice(0, idx)]
        : apiTracks.filter((t) => t.id !== featuredTrack.id);
    return pool.slice(0, 3);
  })();

  const greetingLabel = (() => {
    const h = new Date().getHours();
    if (h >= 5 && h < 12) return "Good Morning";
    if (h >= 12 && h < 17) return "Good Afternoon";
    if (h >= 17 && h < 21) return "Good Evening";
    return "Late Night Session";
  })();

  return (
    <MainLayout>

      <div className="min-h-screen pb-32 relative overflow-hidden">
        {/* Bass-reactive pulse effects */}
        <BassReactiveBackground />

        <main className="max-w-7xl mx-auto px-4 py-8 relative z-10">
          {/* Current Mood Indicator */}
          {currentMood && isPlaying && (
            <div className={cn(
              "fixed top-20 right-4 z-40 px-4 py-2 rounded-full backdrop-blur-xl border border-border/50 animate-fade-in flex items-center gap-2",
              `bg-gradient-to-r ${moodColors[currentMood] || "from-primary/20 to-accent/10"}`
            )}>
              <Sparkles className="w-4 h-4 text-primary animate-pulse" />
              <span className="text-sm font-medium capitalize">
                {moodEmojis[currentMood] || "🎵"} {currentMood} vibes
              </span>
            </div>
          )}

          {/* Full-Width Apple Liquid-Glass Hero */}
          {isLoading ? (
            <div className="flex items-center justify-center h-64">
              <Loader2 className="w-12 h-12 text-primary animate-spin" />
            </div>
          ) : featuredTrack ? (
            <section className="mb-10 animate-fade-in space-y-4">
              <div>
                <p className="text-xs font-semibold uppercase tracking-[0.2em] text-muted-foreground">
                  {greetingLabel}
                </p>
                <h1 className="text-2xl md:text-3xl font-bold tracking-tight text-foreground mt-0.5">
                  Listen Now
                </h1>
              </div>

              <div className="relative rounded-3xl overflow-hidden border border-white/12 bg-[#0d0f1b]/75 backdrop-blur-2xl p-6 md:p-8 shadow-[0_24px_60px_rgba(0,0,0,0.45),inset_0_1px_0_rgba(255,255,255,0.14)] flex flex-col md:flex-row items-center gap-7">
                {/* Ambient album cover tint */}
                <div className="absolute inset-0 pointer-events-none overflow-hidden">
                  <img src={featuredTrack.coverUrl} alt="" className="w-full h-full object-cover blur-3xl opacity-25 scale-150 saturate-150" />
                  <div className="absolute inset-0 bg-gradient-to-br from-[#0b0d18]/75 via-[#0f1122]/60 to-[#090b14]/85" />
                </div>

                {/* Artwork with subtle Apple Liquid-Glass vinyl peek when playing */}
                <div className="relative group flex-shrink-0">
                  <div
                    className={cn(
                      "hidden sm:block absolute top-3 bottom-3 -right-5 w-40 md:w-48 rounded-full border border-white/15 bg-gradient-to-br from-neutral-900 via-neutral-800 to-black shadow-2xl transition-all duration-700 pointer-events-none",
                      currentTrack?.id === featuredTrack.id && isPlaying
                        ? "opacity-90 translate-x-2 animate-spin"
                        : "opacity-0 translate-x-0"
                    )}
                    style={{ animationDuration: "10s" }}
                  >
                    <div className="absolute inset-4 rounded-full border border-white/10" />
                    <div className="absolute inset-10 rounded-full border border-white/10" />
                    <div className="absolute inset-[42%] rounded-full bg-white/15 border border-white/25" />
                  </div>
                  <img
                    src={featuredTrack.coverUrl}
                    alt={featuredTrack.title}
                    className="relative z-10 w-44 h-44 md:w-56 md:h-56 rounded-2xl object-cover shadow-2xl border border-white/15 transition-transform duration-500 group-hover:scale-[1.03]"
                  />
                  <button
                    onClick={() => currentTrack?.id === featuredTrack.id ? togglePlay() : playTrack(featuredTrack)}
                    className="absolute inset-0 z-20 flex items-center justify-center bg-black/35 opacity-0 group-hover:opacity-100 transition-opacity rounded-2xl"
                  >
                    <div className="w-16 h-16 rounded-full bg-white text-[#090b14] flex items-center justify-center shadow-xl hover:scale-105 transition-transform">
                      {currentTrack?.id === featuredTrack.id && isPlaying ? (
                        <Pause className="w-7 h-7 fill-current" />
                      ) : (
                        <Play className="w-7 h-7 fill-current ml-0.5" />
                      )}
                    </div>
                  </button>
                </div>

                {/* Info & Apple Pills */}
                <div className="relative text-center md:text-left flex-1 min-w-0 sm:pl-3">
                  <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-white/10 border border-white/12 text-[11px] font-semibold uppercase tracking-wider text-white/80 mb-3">
                    <span className={cn("w-1.5 h-1.5 rounded-full", currentTrack?.id === featuredTrack.id && isPlaying ? "bg-emerald-400 animate-pulse" : "bg-white/60")} />
                    {currentTrack?.id === featuredTrack.id ? "Now Playing" : "Featured Pick"}
                  </div>

                  <h2 className="text-3xl md:text-5xl font-bold tracking-tight text-white line-clamp-2">
                    {featuredTrack.title}
                  </h2>
                  {featuredTrack.artistId ? (
                    <Link
                      to={`/artist/${featuredTrack.artistId}`}
                      state={{ preloadedArtist: { id: featuredTrack.artistId, name: featuredTrack.artist } }}
                      className="text-lg md:text-xl text-white/65 hover:text-white transition-colors block truncate mt-1.5"
                    >
                      {featuredTrack.artist}
                    </Link>
                  ) : (
                    <p className="text-lg md:text-xl text-white/65 truncate mt-1.5">{featuredTrack.artist}</p>
                  )}

                  <div className="flex flex-wrap items-center justify-center md:justify-start gap-3 mt-5">
                    <button
                      onClick={() => currentTrack?.id === featuredTrack.id ? togglePlay() : playTrack(featuredTrack)}
                      className="inline-flex items-center gap-2 px-7 py-3 rounded-full bg-white text-[#090b14] font-semibold text-sm shadow-[0_6px_24px_rgba(255,255,255,0.22)] hover:scale-105 active:scale-95 transition-all"
                    >
                      {currentTrack?.id === featuredTrack.id && isPlaying ? (
                        <>
                          <Pause className="w-4 h-4 fill-current" /> Pause
                        </>
                      ) : (
                        <>
                          <Play className="w-4 h-4 fill-current" /> Play Now
                        </>
                      )}
                    </button>

                    <button
                      onClick={() => toggleFavorite(featuredTrack.id, featuredTrack)}
                      className={cn(
                        "p-3 rounded-full border transition-all hover:scale-105",
                        isFavorite(featuredTrack.id)
                          ? "bg-rose-500/20 border-rose-400/40 text-rose-400"
                          : "bg-white/[0.07] border-white/12 text-white/75 hover:text-white hover:bg-white/12"
                      )}
                      title={isFavorite(featuredTrack.id) ? "Remove from Favorites" : "Add to Favorites"}
                    >
                      <Heart className={cn("w-4 h-4", isFavorite(featuredTrack.id) && "fill-current")} />
                    </button>
                  </div>
                </div>

                {/* Right Side: 3D Fanned Cover Art Deck + Live 2-Line Lyric Spotlight */}
                <div className="relative hidden lg:flex flex-col items-end justify-center gap-5 w-[330px] flex-shrink-0 pr-2">
                  {/* Option 2: 3D Fanned Cover Art Deck ("Sonic Stack") */}
                  {sonicStackTracks.length > 0 && (
                    <div className="flex flex-col items-end">
                      <span className="text-[10px] font-semibold uppercase tracking-[0.2em] text-white/40 mb-3">
                        Up Next Stack
                      </span>
                      <div className="group/deck relative flex items-center justify-center h-28 w-56">
                        {sonicStackTracks.map((stackTrack, sIdx) => {
                          const poses = [
                            "-translate-x-12 translate-y-2 -rotate-12 scale-95 z-10 opacity-80",
                            "translate-x-0 translate-y-0 rotate-0 scale-105 z-20 opacity-100",
                            "translate-x-12 translate-y-2 rotate-12 scale-95 z-10 opacity-80",
                          ];
                          const hoverFan = [
                            "group-hover/deck:-translate-x-16 group-hover/deck:-rotate-[14deg]",
                            "group-hover/deck:-translate-y-1.5 group-hover/deck:scale-110",
                            "group-hover/deck:translate-x-16 group-hover/deck:rotate-[14deg]",
                          ];
                          return (
                            <button
                              key={stackTrack.id}
                              type="button"
                              onClick={() => playTrack(stackTrack)}
                              title={`Play ${stackTrack.title} — ${stackTrack.artist}`}
                              className={cn(
                                "group/card absolute w-24 h-24 rounded-2xl overflow-hidden border border-white/20 shadow-[0_14px_34px_rgba(0,0,0,0.6)] transition-all duration-500 ease-out",
                                "hover:!z-30 hover:!-translate-y-3 hover:!scale-110 hover:!rotate-0 hover:!opacity-100",
                                poses[sIdx] || poses[1],
                                hoverFan[sIdx] || ""
                              )}
                            >
                              <img
                                src={stackTrack.coverUrl}
                                alt={stackTrack.title}
                                className="w-full h-full object-cover"
                              />
                              <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/20 to-transparent opacity-0 group-hover/card:opacity-100 transition-opacity flex flex-col items-center justify-end p-2">
                                <Play className="w-5 h-5 text-white fill-white mb-1 drop-shadow" />
                                <span className="text-[10px] font-semibold text-white truncate w-full text-center">
                                  {stackTrack.title}
                                </span>
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* Option 1: Live 2-Line Apple Word-by-Word Lyric Spotlight */}
                  <button
                    type="button"
                    onClick={() => window.dispatchEvent(new CustomEvent("open-fullscreen"))}
                    className="group/lyrics w-full text-right space-y-1.5 px-2 py-1 rounded-xl hover:bg-white/[0.04] transition-colors"
                    title="Open Fullscreen Lyrics"
                  >
                    {heroLyricSpotlight ? (
                      <div key={heroLyricSpotlight.index} className="space-y-1 animate-in fade-in slide-in-from-bottom-1 duration-300">
                        <div
                          ref={heroLyricLineRef}
                          className="text-sm sm:text-[15px] font-bold tracking-tight leading-snug text-right line-clamp-1"
                        >
                          {heroLyricSpotlight.isSynced ? (
                            heroLyricSpotlight.current
                              .split(" ")
                              .filter((w) => w.length > 0)
                              .map((word, wi) => (
                                <span
                                  key={wi}
                                  className="hero-lyric-word inline-block"
                                  style={{
                                    backgroundColor: "rgba(255, 255, 255, 0.28)",
                                    backgroundImage: "none",
                                    WebkitBackgroundClip: "text",
                                    backgroundClip: "text",
                                    WebkitTextFillColor: "transparent",
                                    padding: "0.14em 0.14em",
                                    marginTop: "-0.14em",
                                    marginBottom: "-0.14em",
                                    willChange: "background-image, filter",
                                  }}
                                >
                                  {word}
                                </span>
                              ))
                          ) : (
                            <span className="text-white/90">{heroLyricSpotlight.current}</span>
                          )}
                        </div>
                        {heroLyricSpotlight.next && (
                          <p className="text-xs text-white/40 truncate pl-4">
                            {heroLyricSpotlight.next}
                          </p>
                        )}
                      </div>
                    ) : (
                      <>
                        <p className="text-xs font-medium text-white/60 group-hover/lyrics:text-white/90 transition-colors">
                          Open Fullscreen Lyrics →
                        </p>
                        <p className="text-[11px] text-white/35 truncate">
                          {featuredTrack.title} • {featuredTrack.artist}
                        </p>
                      </>
                    )}
                  </button>
                </div>
              </div>
            </section>
          ) : null}

          {/* Trending Section */}
          <TrendingSection />

          {/* AI Recommendations Section */}
          {showAI && (
            <section className="mb-8 animate-fade-in">
              <AIRecommendations allTracks={apiTracks} />
            </section>
          )}

          {/* Track List — shared playlist modal at section level, not per-card */}
          <section>
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-xl font-semibold flex items-center gap-2">
                <span className="w-1 h-6 bg-gradient-to-b from-primary to-accent rounded-full" />
                All Tracks
              </h3>
              {!showAI && (
                <Link
                  to="/home?ai=true"
                  className="flex items-center gap-2 text-sm text-neon-purple hover:text-neon-purple/80 transition-colors"
                >
                  <Sparkles className="w-4 h-4" />
                  Get AI Recommendations
                </Link>
              )}
            </div>
            {/* Single shared playlist modal — one instance for all cards */}
            <div
              className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4"
              style={{ contentVisibility: "auto" }}
            >
              {apiTracks.slice(15, 15 + visibleCount).map((track) => (
                <TrackCard key={track.id} track={track} allTracks={apiTracks} onAddToPlaylist={setPlaylistTrack} />
              ))}
            </div>
            {playlistTrack && (
              <AddToPlaylistModal
                isOpen={!!playlistTrack}
                onClose={() => setPlaylistTrack(null)}
                songId={playlistTrack.id}
                songTitle={playlistTrack.title}
                trackData={playlistTrack}
              />
            )}
            {/* Load More button — same pattern as Discover page */}
            <div className="flex justify-center mt-8 mb-2">
              {hasMore ? (
                <button
                  onClick={loadMoreTracks}
                  disabled={isLoadingMore}
                  className="flex items-center gap-2 px-8 py-3 rounded-xl bg-card border border-border/50 hover:border-primary/40 hover:bg-primary/5 disabled:opacity-50 disabled:cursor-not-allowed transition-all font-medium text-sm group"
                >
                  {isLoadingMore ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin text-primary" />
                      Loading...
                    </>
                  ) : (
                    <>
                      <Flame className="w-4 h-4 text-primary group-hover:scale-110 transition-transform" />
                      Load More Songs
                    </>
                  )}
                </button>
              ) : (
                <p className="text-sm text-muted-foreground">All songs loaded ✓</p>
              )}
            </div>
          </section>
        </main>
      </div>
    </MainLayout>
  );
}

function buildVibeMatchedQueue(selected: Track, pool: Track[]): Track[] {
  const mood = selected.mood || "romantic";
  const isSelectedDevotional = mood === "devotional" || isDevotionalContent(selected.title, selected.artist);

  if (isSelectedDevotional) {
    const same = pool.filter(
      (t) => t.id !== selected.id && (t.mood === "devotional" || isDevotionalContent(t.title, t.artist))
    );
    return [selected, ...same];
  }

  const quietMoods = new Set(["chill", "sad", "romantic"]);
  const isQuiet = quietMoods.has(mood);

  const nonDevotional = pool.filter(
    (t) => t.id !== selected.id && t.mood !== "devotional" && !isDevotionalContent(t.title, t.artist)
  );
  const exactMood = nonDevotional.filter((t) => t.mood === mood);
  const compatible = isQuiet
    ? nonDevotional.filter((t) => t.mood !== mood && quietMoods.has(t.mood || ""))
    : nonDevotional.filter((t) => t.mood !== mood);

  return [selected, ...exactMood, ...compatible].slice(0, 40);
}

function TrackCard({ track, allTracks, onAddToPlaylist }: { track: Track; allTracks: Track[]; onAddToPlaylist: (t: Track) => void }) {
  const { currentTrack, queue, progress, isPlaying, playTrack, togglePlay, setQueue } = usePlayer();
  const { toggleFavorite, isFavorite } = useMongoFavorites();
  const isActive = currentTrack?.id === track.id;

  const handleCardPlay = () => {
    if (isActive) {
      togglePlay();
      return;
    }
    setQueue(buildVibeMatchedQueue(track, allTracks));
    playTrack(track);
  };

  return (
    <GlassCard
      className={cn(
        "p-4 flex items-center gap-3 transition-colors duration-200",
        isActive && isPlaying && `bg-gradient-to-r ${moodColors[track.mood || ""] || "from-primary/10 to-accent/5"}`
      )}
      hover
    >
      <div className="relative group cursor-pointer flex-shrink-0" onClick={handleCardPlay}>
        <img src={track.coverUrl} alt={track.title} loading="lazy" className="w-12 h-12 rounded-lg object-cover" />
          {isActive && isPlaying && (
            <div className="absolute inset-0 rounded-lg border-2 border-primary animate-pulse" />
          )}
          <div className="absolute inset-0 flex items-center justify-center bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity rounded-lg">
            {isActive && isPlaying ? <Pause className="w-5 h-5" /> : <Play className="w-5 h-5 ml-0.5" />}
          </div>
        </div>
        <div className="flex-1 min-w-0">
          <p className={cn("font-medium transition-colors text-sm leading-tight truncate", isActive && "text-primary")} title={track.title}>
            {track.title}
          </p>
          <Link to={`/artist/${track.artistId}`} className="text-xs text-muted-foreground hover:text-primary transition-colors block truncate" title={track.artist}>
            {track.artist}
          </Link>
          {track.mood && (
            <span className={cn(
              "inline-flex items-center gap-1 text-[10px] px-1.5 py-0.5 rounded-full mt-1",
              track.mood === "romantic" && "bg-pink-500/20 text-pink-400",
              track.mood === "chill" && "bg-green-500/20 text-green-400",
              track.mood === "party" && "bg-purple-500/20 text-purple-400",
              track.mood === "devotional" && "bg-orange-500/20 text-orange-400",
              track.mood === "workout" && "bg-red-500/20 text-red-400",
            )}>
              {moodEmojis[track.mood]} {track.mood}
            </span>
          )}
        </div>
      <div className="flex items-center gap-1.5 flex-shrink-0">
        <AnimatedActionButton
          type="playlist"
          onClick={() => onAddToPlaylist(track)}
          title="Add to playlist"
          className="!p-1.5"
        >
          <ListMusic className="w-4 h-4" />
        </AnimatedActionButton>
        <AnimatedActionButton
          type="like"
          onClick={() => toggleFavorite(track.id, track)}
          isActive={isFavorite(track.id)}
          className="!p-1.5"
        >
          <Heart className={cn("w-4 h-4", isFavorite(track.id) && "fill-current")} />
        </AnimatedActionButton>
        {isActive && <AudioVisualizer isPlaying={isPlaying} barCount={4} className="w-6 h-6" />}
      </div>
    </GlassCard>
  );
}
