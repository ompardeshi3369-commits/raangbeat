import { createContext, useContext, useState, useRef, useEffect, ReactNode, useCallback, SetStateAction } from "react";
import { useAuth } from "./AuthContext";
import { songsApi, recentlyPlayedApi, MongoSong } from "@/lib/mongodb";
import { jiosaavnApi } from "@/lib/jiosaavn";
import { inferTrackMood, isDevotionalContent } from "@/lib/musicUtils";

export const EQ_FREQUENCIES = [60, 170, 310, 600, 1000, 3000, 6000, 12000] as const;
const DEFAULT_EQ_BANDS = [0, 0, 0, 0, 0, 0, 0, 0];

export interface Track {
  id: string;
  title: string;
  artist: string;
  artistId: string;
  coverUrl: string;
  audioUrl: string;
  duration: number;
  mood?: string;
  tags?: string[];
  year?: string;
  language?: string;
}

export interface PlayerContextType {
  currentTrack: Track | null;
  queue: Track[];
  isPlaying: boolean;
  progress: number;
  duration: number;
  volume: number;
  isShuffled: boolean;
  repeatMode: "none" | "one" | "all";
  isLoading: boolean;
  sleepTimer: number | null;
  autoplay: boolean;
  audioElement: HTMLAudioElement | null;
  eqBands: number[];
  bassBoost: number;
  automixEnabled: boolean;
  crossfadeSeconds: number;
  isCrossfading: boolean;
  playTrack: (track: Track) => void;
  pauseTrack: () => void;
  resumeTrack: () => void;
  togglePlay: () => void;
  nextTrack: () => void;
  previousTrack: () => void;
  seekTo: (time: number) => void;
  setVolume: (volume: number) => void;
  toggleShuffle: () => void;
  toggleRepeat: () => void;
  toggleAutoplay: () => void;
  addToQueue: (track: Track) => void;
  removeFromQueue: (trackId: string) => void;
  setQueue: (tracks: SetStateAction<Track[]>) => void;
  loadSongs: () => Promise<void>;
  setSleepTimer: (minutes: number | null) => void;
  setEqBands: (bands: number[]) => void;
  setBassBoost: (db: number) => void;
  setAutomixEnabled: (enabled: boolean) => void;
  setCrossfadeSeconds: (seconds: number) => void;
  analyser: AnalyserNode | null;
}

const PlayerContext = createContext<PlayerContextType | undefined>(undefined);

const loadSavedAudioSettings = () => {
  try {
    const raw = localStorage.getItem("raangbeat_audio_fx");
    if (raw) {
      const parsed = JSON.parse(raw);
      return {
        eqBands: Array.isArray(parsed.eqBands) && parsed.eqBands.length === 8 ? parsed.eqBands : DEFAULT_EQ_BANDS,
        bassBoost: typeof parsed.bassBoost === "number" ? parsed.bassBoost : 0,
        automixEnabled: typeof parsed.automixEnabled === "boolean" ? parsed.automixEnabled : true,
        crossfadeSeconds: typeof parsed.crossfadeSeconds === "number" ? parsed.crossfadeSeconds : 4,
      };
    }
  } catch {
    // Ignore invalid storage
  }
  return {
    eqBands: DEFAULT_EQ_BANDS,
    bassBoost: 0,
    automixEnabled: true,
    crossfadeSeconds: 4,
  };
};

// Helper to convert MongoDB song to Track
const mongoSongToTrack = (song: MongoSong): Track => ({
  id: song._id,
  title: song.title,
  artist: song.artistName,
  artistId: song.artistId,
  coverUrl: song.coverUrl || "",
  audioUrl: song.audioUrl,
  duration: song.duration || 0,
  mood: song.mood,
});

export function PlayerProvider({ children }: { children: ReactNode }) {
  const savedFx = useRef(loadSavedAudioSettings()).current;

  const deckARef = useRef<HTMLAudioElement | null>(null);
  const deckBRef = useRef<HTMLAudioElement | null>(null);
  const activeDeckRef = useRef<"A" | "B">("A");
  const audioRef = useRef<HTMLAudioElement | null>(null);

  const { user } = useAuth();
  const [currentTrack, setCurrentTrack] = useState<Track | null>(null);
  const [queue, setQueueState] = useState<Track[]>([]);
  const [isPlaying, setIsPlaying] = useState(false);
  const [progress, setProgress] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolumeState] = useState(0.7);
  const [isShuffled, setIsShuffled] = useState(false);
  const [repeatMode, setRepeatMode] = useState<"none" | "one" | "all">("none");
  const [isLoading, setIsLoading] = useState(true);
  const [sleepTimer, setSleepTimerState] = useState<number | null>(null);
  const [autoplay, setAutoplay] = useState(true);
  const sleepTimerRef = useRef<NodeJS.Timeout | null>(null);

  // Real Web Audio Equalizer & Automix state
  const [eqBands, setEqBandsState] = useState<number[]>(savedFx.eqBands);
  const [bassBoost, setBassBoostState] = useState<number>(savedFx.bassBoost);
  const [automixEnabled, setAutomixEnabledState] = useState<boolean>(savedFx.automixEnabled);
  const [crossfadeSeconds, setCrossfadeSecondsState] = useState<number>(savedFx.crossfadeSeconds);
  const [isCrossfading, setIsCrossfading] = useState(false);

  // Refs to avoid stale closures in audio event handlers & RAF loops
  const queueRef = useRef(queue);
  useEffect(() => { queueRef.current = queue; }, [queue]);

  const currentTrackRef = useRef(currentTrack);
  useEffect(() => { currentTrackRef.current = currentTrack; }, [currentTrack]);

  const isPlayingRef = useRef(isPlaying);
  useEffect(() => { isPlayingRef.current = isPlaying; }, [isPlaying]);

  const volumeRef = useRef(volume);
  useEffect(() => { volumeRef.current = volume; }, [volume]);

  const isShuffledRef = useRef(isShuffled);
  useEffect(() => { isShuffledRef.current = isShuffled; }, [isShuffled]);

  const repeatModeRef = useRef(repeatMode);
  useEffect(() => { repeatModeRef.current = repeatMode; }, [repeatMode]);

  const autoplayRef = useRef(autoplay);
  useEffect(() => { autoplayRef.current = autoplay; }, [autoplay]);

  const eqBandsRef = useRef(eqBands);
  useEffect(() => { eqBandsRef.current = eqBands; }, [eqBands]);

  const bassBoostRef = useRef(bassBoost);
  useEffect(() => { bassBoostRef.current = bassBoost; }, [bassBoost]);

  const automixEnabledRef = useRef(automixEnabled);
  useEffect(() => { automixEnabledRef.current = automixEnabled; }, [automixEnabled]);

  const crossfadeSecondsRef = useRef(crossfadeSeconds);
  useEffect(() => { crossfadeSecondsRef.current = crossfadeSeconds; }, [crossfadeSeconds]);

  // Persist EQ & Automix settings
  useEffect(() => {
    try {
      localStorage.setItem(
        "raangbeat_audio_fx",
        JSON.stringify({ eqBands, bassBoost, automixEnabled, crossfadeSeconds })
      );
    } catch {
      // Ignore storage quota errors
    }
  }, [eqBands, bassBoost, automixEnabled, crossfadeSeconds]);

  // Web Audio API Graph Refs
  const audioContextRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const [analyser, setAnalyser] = useState<AnalyserNode | null>(null);
  const gainARef = useRef<GainNode | null>(null);
  const gainBRef = useRef<GainNode | null>(null);
  const bassFilterRef = useRef<BiquadFilterNode | null>(null);
  const eqFiltersRef = useRef<BiquadFilterNode[]>([]);

  // Crossfade & prefetch refs
  const isCrossfadingRef = useRef(false);
  const crossfadeRafRef = useRef<number | null>(null);
  const prefetchedNextRef = useRef<{ forTrackId: string; track: Track | null } | null>(null);
  const prefetchInFlightRef = useRef<string | null>(null);
  // Session skip/history tracking for Spotify/Apple-style adaptive autoplay
  const skippedSongIdsRef = useRef<Set<string>>(new Set());
  const skippedArtistCountsRef = useRef<Map<string, number>>(new Map());
  const playedSessionIdsRef = useRef<Set<string>>(new Set());

  const initWebAudio = useCallback(() => {
    if (audioContextRef.current || !deckARef.current || !deckBRef.current) return;

    try {
      const AudioContextClass = window.AudioContext || (window as any).webkitAudioContext;
      const context: AudioContext = new AudioContextClass();

      const gainA = context.createGain();
      const gainB = context.createGain();
      gainA.gain.value = activeDeckRef.current === "A" ? 1 : 0;
      gainB.gain.value = activeDeckRef.current === "B" ? 1 : 0;

      const masterGain = context.createGain();
      masterGain.gain.value = 1;

      // Dedicated Bass Boost lowshelf filter
      const bassFilter = context.createBiquadFilter();
      bassFilter.type = "lowshelf";
      bassFilter.frequency.value = 85;
      bassFilter.gain.value = bassBoostRef.current;

      // 8-band Graphic Equalizer chain
      const eqFilters = EQ_FREQUENCIES.map((freq, idx) => {
        const filter = context.createBiquadFilter();
        filter.frequency.value = freq;
        if (idx === 0) {
          filter.type = "lowshelf";
        } else if (idx === EQ_FREQUENCIES.length - 1) {
          filter.type = "highshelf";
        } else {
          filter.type = "peaking";
          filter.Q.value = 1.4;
        }
        filter.gain.value = eqBandsRef.current[idx] || 0;
        return filter;
      });

      const analyserNode = context.createAnalyser();
      analyserNode.fftSize = 256;
      analyserNode.smoothingTimeConstant = 0.8;

      const sourceA = context.createMediaElementSource(deckARef.current);
      const sourceB = context.createMediaElementSource(deckBRef.current);

      sourceA.connect(gainA);
      sourceB.connect(gainB);
      gainA.connect(masterGain);
      gainB.connect(masterGain);

      // Chain: masterGain -> bassFilter -> eqFilters[0..7] -> analyser -> destination
      let prevNode: AudioNode = masterGain;
      prevNode.connect(bassFilter);
      prevNode = bassFilter;

      for (const filter of eqFilters) {
        prevNode.connect(filter);
        prevNode = filter;
      }

      prevNode.connect(analyserNode);
      analyserNode.connect(context.destination);

      audioContextRef.current = context;
      gainARef.current = gainA;
      gainBRef.current = gainB;
      bassFilterRef.current = bassFilter;
      eqFiltersRef.current = eqFilters;
      analyserRef.current = analyserNode;
      setAnalyser(analyserNode);
    } catch (err) {
      console.error("Failed to initialize Web Audio API:", err);
    }
  }, []);

  // Apply live EQ bands & Bass Boost updates smoothly
  useEffect(() => {
    const ctx = audioContextRef.current;
    if (!ctx) return;
    const now = ctx.currentTime;
    if (bassFilterRef.current) {
      bassFilterRef.current.gain.setTargetAtTime(bassBoost, now, 0.02);
    }
    eqFiltersRef.current.forEach((filter, idx) => {
      filter.gain.setTargetAtTime(eqBands[idx] || 0, now, 0.02);
    });
  }, [eqBands, bassBoost]);

  const setEqBands = useCallback((bands: number[]) => {
    setEqBandsState(bands);
  }, []);

  const setBassBoost = useCallback((db: number) => {
    setBassBoostState(db);
  }, []);

  const setAutomixEnabled = useCallback((enabled: boolean) => {
    setAutomixEnabledState(enabled);
  }, []);

  const setCrossfadeSeconds = useCallback((seconds: number) => {
    setCrossfadeSecondsState(Math.max(0, Math.min(10, seconds)));
  }, []);

  // Load songs - now optional, pages can set their own queue
  const loadSongs = useCallback(async () => {
    setIsLoading(false);
  }, []);

  useEffect(() => {
    loadSongs();
  }, [loadSongs]);

  // Cancel any ongoing crossfade cleanly
  const cancelCrossfade = useCallback(() => {
    if (crossfadeRafRef.current !== null) {
      cancelAnimationFrame(crossfadeRafRef.current);
      crossfadeRafRef.current = null;
    }
    isCrossfadingRef.current = false;
    setIsCrossfading(false);
  }, []);

  // Stop playback when user logs out
  useEffect(() => {
    if (!user) {
      cancelCrossfade();
      [deckARef.current, deckBRef.current].forEach((deck) => {
        if (deck) {
          deck.pause();
          deck.currentTime = 0;
        }
      });
      setIsPlaying(false);
      setCurrentTrack(null);
      setProgress(0);
    }
  }, [user, cancelCrossfade]);

  // Smart Resume - Save progress to localStorage
  useEffect(() => {
    if (currentTrack && progress > 5) {
      const resumeData = {
        trackId: currentTrack.id,
        progress: progress,
        timestamp: Date.now(),
      };
      localStorage.setItem("raangbeat_resume", JSON.stringify(resumeData));
    }
  }, [currentTrack?.id, Math.floor(progress / 10)]);

  // Restore last session on load
  useEffect(() => {
    const restoreSession = () => {
      if (queue.length === 0 || currentTrack) return;

      const savedData = localStorage.getItem("raangbeat_resume");
      if (!savedData) return;

      try {
        const { trackId, progress: savedProgress, timestamp } = JSON.parse(savedData);
        if (Date.now() - timestamp > 24 * 60 * 60 * 1000) return;

        const track = queue.find(t => t.id === trackId);
        const active = deckARef.current;
        if (track && active) {
          active.src = track.audioUrl;
          active.currentTime = savedProgress;
          setCurrentTrack(track);
          setProgress(savedProgress);
        }
      } catch (e) {
        console.error("Error restoring session:", e);
      }
    };

    restoreSession();
  }, [queue.length]);

  // Record play to MongoDB and track session history
  const recordPlay = async (track: Track) => {
    playedSessionIdsRef.current.add(track.id);
    if (!user) return;
    try {
      const isExternal = track.id.startsWith("jiosaavn_");

      if (isExternal) {
        await recentlyPlayedApi.addWithMetadata(user.id, track.id, {
          title: track.title,
          artist: track.artist,
          artistId: track.artistId,
          coverUrl: track.coverUrl,
          audioUrl: track.audioUrl,
          duration: track.duration,
        });
      } else {
        try {
          await recentlyPlayedApi.add(user.id, track.id);
          await songsApi.incrementPlays(track.id);
        } catch {
          // Silently fail for non-MongoDB IDs
        }
      }
    } catch (error) {
      console.error("Error recording play:", error);
    }
  };

  const resolveAudioUrlForTrack = async (track: Track): Promise<Track> => {
    let audioUrl = track.audioUrl;
    if (track.id.startsWith("jiosaavn_") && (!audioUrl || audioUrl.length < 10)) {
      try {
        const songData = await jiosaavnApi.getSong(track.id);
        if (songData?.audioUrl) {
          audioUrl = songData.audioUrl;
          return { ...track, audioUrl };
        }
      } catch (err) {
        console.error("Failed to fetch song URL:", err);
      }
    }
    return track;
  };

  const fetchRelatedSong = async (track: Track): Promise<Track | null> => {
    try {
      const currentQueue = queueRef.current;
      const resolvedMood = inferTrackMood(track.title, track.artist, track.mood, track.tags);
      const isSourceDevotional = resolvedMood === "devotional" || isDevotionalContent(track.title, track.artist);
      const isQuietVibe = resolvedMood === "chill" || resolvedMood === "sad" || resolvedMood === "romantic";
      const hasArtist = !!track.artist && track.artist !== "Unknown Artist";

      // Fetch collaborative song-to-song suggestions + artist/mood pools in parallel
      const [suggestionsRes, artistRes, moodRes] = await Promise.allSettled([
        jiosaavnApi.getSongSuggestions(track.id, 15),
        hasArtist
          ? jiosaavnApi.searchSongs(
              resolvedMood ? `${track.artist} ${resolvedMood} songs` : `${track.artist} songs`,
              1,
              15
            )
          : Promise.resolve({ songs: [] }),
        jiosaavnApi.getSongsByMood(resolvedMood || "romantic", 1, 15),
      ]);

      const suggestionSongs = suggestionsRes.status === "fulfilled" ? suggestionsRes.value || [] : [];
      const suggestionIds = new Set(suggestionSongs.map((s) => s.id));
      const artistSongs = artistRes.status === "fulfilled" ? artistRes.value.songs || [] : [];
      const moodSongs = moodRes.status === "fulfilled" ? moodRes.value.songs || [] : [];

      let combined = [...suggestionSongs, ...artistSongs, ...moodSongs];
      if (combined.length < 4) {
        const fallbackRes = await jiosaavnApi.searchSongs(`${track.title} similar songs`, 1, 10).catch(() => ({ songs: [] }));
        combined = [...combined, ...(fallbackRes.songs || [])];
      }
      if (combined.length === 0) {
        const trendRes = await jiosaavnApi.getTrending().catch(() => ({ songs: [] }));
        combined = trendRes.songs || [];
      }

      const seen = new Set<string>();
      const candidates = combined.filter((s: any) => {
        if (!s?.id || seen.has(s.id)) return false;
        seen.add(s.id);
        if (s.id === track.id || currentQueue.some((q) => q.id === s.id)) return false;
        if (skippedSongIdsRef.current.has(s.id) || playedSessionIdsRef.current.has(s.id)) return false;

        const candidateDevotional = isDevotionalContent(s.title, s.artist, s.album);
        if (!isSourceDevotional && candidateDevotional) return false;
        if (isSourceDevotional && !candidateDevotional) return false;

        if (isQuietVibe && /\b(dj|remix|mashup|club|party|workout|gym|phonk)\b/i.test(s.title || "")) {
          return false;
        }
        return true;
      });

      const sourceYear = parseInt(track.year || "", 10);
      const sourceLang = (track.language || "").toLowerCase();
      const sourceArtist = (track.artist || "").toLowerCase();

      // Multi-signal similarity scoring (Language + Artist + Era + Collaborative Suggestion + Mood + Skip Penalty)
      const scored = candidates.map((s: any) => {
        let score = 0;
        if (suggestionIds.has(s.id)) score += 45;
        const candLang = (s.language || "").toLowerCase();
        if (sourceLang && candLang && sourceLang === candLang) score += 35;

        const candArtist = (s.artist || "").toLowerCase();
        if (sourceArtist && candArtist && (candArtist.includes(sourceArtist) || sourceArtist.includes(candArtist))) {
          score += 28;
        }

        const candMood = inferTrackMood(s.title, s.artist, s.mood, s.tags);
        if (resolvedMood && candMood === resolvedMood) score += 22;

        const candYear = parseInt(s.year || "", 10);
        if (!isNaN(sourceYear) && !isNaN(candYear) && Math.abs(sourceYear - candYear) <= 4) {
          score += 15;
        }

        const skipPenalty = skippedArtistCountsRef.current.get(candArtist) || 0;
        if (skipPenalty > 0) score -= skipPenalty * 70;

        score += Math.random() * 8;
        return { song: s, score };
      });

      scored.sort((a, b) => b.score - a.score);

      const pool = scored.slice(0, 4).map((item) => item.song);
      if (pool.length > 0) {
        const picked = pool[Math.floor(Math.random() * pool.length)];
        return {
          ...picked,
          mood: picked.mood || resolvedMood,
        };
      }
    } catch (e) {
      console.error("Autoplay fetch failed", e);
    }
    return null;
  };

  // Resolve the next upcoming track (without mutating active playback)
  const resolveUpcomingTrack = useCallback(async (fromTrack: Track): Promise<Track | null> => {
    const q = queueRef.current;
    if (q.length === 0) return null;

    const currentIndex = q.findIndex((t) => t.id === fromTrack.id);
    let nextIndex = -1;

    if (isShuffledRef.current) {
      nextIndex = Math.floor(Math.random() * q.length);
      if (nextIndex === currentIndex && q.length > 1) {
        nextIndex = (currentIndex + 1) % q.length;
      }
    } else {
      nextIndex = currentIndex + 1;
    }

    let candidate: Track | null = null;
    if (nextIndex >= q.length) {
      if (repeatModeRef.current === "all") {
        candidate = q[0];
      } else if (autoplayRef.current) {
        const related = await fetchRelatedSong(fromTrack);
        if (related) {
          setQueue((prev) => (prev.some((t) => t.id === related.id) ? prev : [...prev, related]));
          candidate = related;
        }
      }
    } else {
      candidate = q[nextIndex] || null;
    }

    if (!candidate) return null;
    return resolveAudioUrlForTrack(candidate);
  }, []);

  // Core Dual-Deck Equal-Power Crossfade (Automix)
  const crossfadeToTrack = useCallback(async (rawTrack: Track, fadeSeconds: number) => {
    const deckA = deckARef.current;
    const deckB = deckBRef.current;
    if (!deckA || !deckB) return;

    initWebAudio();
    if (audioContextRef.current?.state === "suspended") {
      audioContextRef.current.resume().catch(() => {});
    }

    const track = await resolveAudioUrlForTrack(rawTrack);
    if (!track.audioUrl) return;

    cancelCrossfade();

    const outgoingDeckId = activeDeckRef.current;
    const incomingDeckId = outgoingDeckId === "A" ? "B" : "A";
    const outgoingAudio = outgoingDeckId === "A" ? deckA : deckB;
    const incomingAudio = incomingDeckId === "A" ? deckA : deckB;
    const outgoingGainNode = outgoingDeckId === "A" ? gainARef.current : gainBRef.current;
    const incomingGainNode = incomingDeckId === "A" ? gainARef.current : gainBRef.current;

    // Ensure track is in queue
    setQueue((prev) => {
      if (prev.some((t) => t.id === track.id)) return prev;
      const ct = currentTrackRef.current;
      const idx = ct ? prev.findIndex((t) => t.id === ct.id) : -1;
      if (idx >= 0) {
        const next = [...prev];
        next.splice(idx + 1, 0, track);
        return next;
      }
      return [...prev, track];
    });

    // Switch primary deck immediately so UI & controls target the incoming song
    activeDeckRef.current = incomingDeckId;
    audioRef.current = incomingAudio;
    isCrossfadingRef.current = true;
    setIsCrossfading(true);

    incomingAudio.src = track.audioUrl;
    incomingAudio.currentTime = 0;

    const masterVol = volumeRef.current;
    if (incomingGainNode && audioContextRef.current) {
      incomingAudio.volume = masterVol;
      incomingGainNode.gain.setValueAtTime(0.001, audioContextRef.current.currentTime);
    } else {
      incomingAudio.volume = 0;
    }

    setCurrentTrack(track);
    setProgress(0);
    setDuration(track.duration || 0);
    setIsPlaying(true);
    recordPlay(track);

    incomingAudio.play().catch((err) => {
      console.error("Crossfade playback error:", err);
    });

    const durationMs = Math.max(250, fadeSeconds * 1000);
    const startTime = performance.now();

    const step = () => {
      if (!isCrossfadingRef.current) return;
      const elapsed = performance.now() - startTime;
      const t = Math.min(1, elapsed / durationMs);

      // Equal-power trigonometric curve prevents middle volume drop
      const outCurve = Math.cos(t * Math.PI * 0.5);
      const inCurve = Math.sin(t * Math.PI * 0.5);

      const ctx = audioContextRef.current;
      if (ctx && outgoingGainNode && incomingGainNode) {
        outgoingGainNode.gain.setValueAtTime(Math.max(0, outCurve), ctx.currentTime);
        incomingGainNode.gain.setValueAtTime(Math.min(1, inCurve), ctx.currentTime);
      } else {
        outgoingAudio.volume = Math.max(0, volumeRef.current * outCurve);
        incomingAudio.volume = Math.min(1, volumeRef.current * inCurve);
      }

      if (t < 1) {
        crossfadeRafRef.current = requestAnimationFrame(step);
      } else {
        outgoingAudio.pause();
        outgoingAudio.currentTime = 0;
        outgoingAudio.src = "";
        if (ctx && outgoingGainNode && incomingGainNode) {
          outgoingGainNode.gain.setValueAtTime(0, ctx.currentTime);
          incomingGainNode.gain.setValueAtTime(1, ctx.currentTime);
        } else {
          incomingAudio.volume = volumeRef.current;
        }
        crossfadeRafRef.current = null;
        isCrossfadingRef.current = false;
        setIsCrossfading(false);
      }
    };

    crossfadeRafRef.current = requestAnimationFrame(step);
  }, [cancelCrossfade, initWebAudio]);

  const playTrack = async (track: Track) => {
    const activeAudio = activeDeckRef.current === "A" ? deckARef.current : deckBRef.current;
    const inactiveAudio = activeDeckRef.current === "A" ? deckBRef.current : deckARef.current;
    if (!activeAudio || !inactiveAudio) return;

    initWebAudio();
    if (audioContextRef.current?.state === "suspended") {
      audioContextRef.current.resume().catch(() => {});
    }

    // If Automix is active and another song is currently playing, do a quick 1.1s smooth transition
    if (
      automixEnabledRef.current &&
      isPlayingRef.current &&
      currentTrackRef.current &&
      currentTrackRef.current.id !== track.id &&
      !isCrossfadingRef.current
    ) {
      await crossfadeToTrack(track, 1.1);
      return;
    }

    cancelCrossfade();

    // Ensure the track exists in the queue
    setQueue(prev => {
      const exists = prev.some(t => t.id === track.id);
      if (!exists) {
        const ct = currentTrackRef.current;
        const currentIdx = ct ? prev.findIndex(t => t.id === ct.id) : -1;
        if (currentIdx >= 0) {
          const newQueue = [...prev];
          newQueue.splice(currentIdx + 1, 0, track);
          return newQueue;
        }
        return [...prev, track];
      }
      return prev;
    });

    const resolvedTrack = await resolveAudioUrlForTrack(track);

    // Stop the inactive deck & reset gains cleanly
    inactiveAudio.pause();
    inactiveAudio.currentTime = 0;

    const ctx = audioContextRef.current;
    const activeGain = activeDeckRef.current === "A" ? gainARef.current : gainBRef.current;
    const inactiveGain = activeDeckRef.current === "A" ? gainBRef.current : gainARef.current;
    if (ctx && activeGain && inactiveGain) {
      activeGain.gain.setValueAtTime(1, ctx.currentTime);
      inactiveGain.gain.setValueAtTime(0, ctx.currentTime);
    }

    activeAudio.volume = volumeRef.current;
    activeAudio.src = resolvedTrack.audioUrl || "";
    activeAudio.play().catch((err) => {
      console.error("Playback error:", err);
    });
    audioRef.current = activeAudio;
    setCurrentTrack(resolvedTrack);
    setProgress(0);
    setIsPlaying(true);
    recordPlay(resolvedTrack);
  };

  const pauseTrack = () => {
    cancelCrossfade();
    deckARef.current?.pause();
    deckBRef.current?.pause();
    // Ensure active deck gain is 1 for clean resume
    const ctx = audioContextRef.current;
    const activeGain = activeDeckRef.current === "A" ? gainARef.current : gainBRef.current;
    const inactiveGain = activeDeckRef.current === "A" ? gainBRef.current : gainARef.current;
    if (ctx && activeGain && inactiveGain) {
      activeGain.gain.setValueAtTime(1, ctx.currentTime);
      inactiveGain.gain.setValueAtTime(0, ctx.currentTime);
    }
    setIsPlaying(false);
  };

  const resumeTrack = () => {
    initWebAudio();
    if (audioContextRef.current && audioContextRef.current.state === "suspended") {
      audioContextRef.current.resume().catch(() => {});
    }
    const activeAudio = activeDeckRef.current === "A" ? deckARef.current : deckBRef.current;
    activeAudio?.play();
    setIsPlaying(true);
  };

  const togglePlay = () => {
    if (isPlaying) {
      pauseTrack();
    } else if (currentTrack) {
      resumeTrack();
    } else if (queue.length > 0) {
      playTrack(queue[0]);
    }
  };

  const nextTrack = async () => {
    const ct = currentTrackRef.current;
    if (!ct) return;

    // Live skip adaptation: if user skips within first 8s, downweight artist & song for this session
    const activeAudio = activeDeckRef.current === "A" ? deckARef.current : deckBRef.current;
    if (activeAudio && activeAudio.currentTime > 0.2 && activeAudio.currentTime < 8) {
      skippedSongIdsRef.current.add(ct.id);
      const artistKey = (ct.artist || "").toLowerCase();
      if (artistKey) {
        skippedArtistCountsRef.current.set(
          artistKey,
          (skippedArtistCountsRef.current.get(artistKey) || 0) + 1
        );
      }
      prefetchedNextRef.current = null;
    }

    const upcoming = await resolveUpcomingTrack(ct);
    if (upcoming) {
      await playTrack(upcoming);
    } else {
      pauseTrack();
    }
  };

  const previousTrack = () => {
    if (!currentTrack || queue.length === 0) return;

    if (progress > 3) {
      seekTo(0);
      return;
    }

    const currentIndex = queue.findIndex((t) => t.id === currentTrack.id);
    const prevIndex = (currentIndex - 1 + queue.length) % queue.length;
    playTrack(queue[prevIndex]);
  };

  const seekTo = (time: number) => {
    const activeAudio = activeDeckRef.current === "A" ? deckARef.current : deckBRef.current;
    if (activeAudio) {
      activeAudio.currentTime = time;
      setProgress(time);
    }
  };

  const setVolume = (newVolume: number) => {
    if (deckARef.current) deckARef.current.volume = newVolume;
    if (deckBRef.current) deckBRef.current.volume = newVolume;
    setVolumeState(newVolume);
  };

  const toggleShuffle = () => {
    setIsShuffled(!isShuffled);
  };

  const toggleRepeat = () => {
    const modes: Array<"none" | "one" | "all"> = ["none", "one", "all"];
    const currentIndex = modes.indexOf(repeatMode);
    setRepeatMode(modes[(currentIndex + 1) % modes.length]);
  };

  const toggleAutoplay = () => {
    setAutoplay(!autoplay);
  };

  const setQueue = useCallback((value: SetStateAction<Track[]>) => {
    prefetchedNextRef.current = null;
    setQueueState((prev) => {
      const next = typeof value === "function" ? value(prev) : value;
      queueRef.current = next;
      return next;
    });
  }, []);

  const addToQueue = useCallback((track: Track) => {
    prefetchedNextRef.current = null;
    setQueueState((prev) => {
      if (prev.some((t) => t.id === track.id)) return prev;
      const next = [...prev, track];
      queueRef.current = next;
      return next;
    });
  }, []);

  const removeFromQueue = useCallback((trackId: string) => {
    prefetchedNextRef.current = null;
    setQueueState((prev) => {
      const next = prev.filter((t) => t.id !== trackId);
      queueRef.current = next;
      return next;
    });
  }, []);

  const setSleepTimer = (minutes: number | null) => {
    if (sleepTimerRef.current) {
      clearTimeout(sleepTimerRef.current);
      sleepTimerRef.current = null;
    }

    if (minutes) {
      setSleepTimerState(minutes);
      sleepTimerRef.current = setTimeout(() => {
        pauseTrack();
        setSleepTimerState(null);
      }, minutes * 60 * 1000);
    } else {
      setSleepTimerState(null);
    }
  };

  // Create Deck A & Deck B ONCE on mount — never recreate them
  useEffect(() => {
    const deckA = new Audio();
    const deckB = new Audio();
    deckA.volume = volumeRef.current;
    deckB.volume = volumeRef.current;
    deckA.crossOrigin = "anonymous";
    deckB.crossOrigin = "anonymous";

    deckARef.current = deckA;
    deckBRef.current = deckB;
    audioRef.current = deckA;

    const handleFirstInteraction = () => {
      initWebAudio();
      document.removeEventListener("click", handleFirstInteraction);
      document.removeEventListener("keydown", handleFirstInteraction);
    };

    document.addEventListener("click", handleFirstInteraction);
    document.addEventListener("keydown", handleFirstInteraction);

    const createHandlers = (deckId: "A" | "B", audio: HTMLAudioElement) => {
      const onTimeUpdate = () => {
        if (activeDeckRef.current !== deckId) return;
        const curTime = audio.currentTime;
        const dur = audio.duration;
        setProgress(curTime);

        // Automix Crossfade scheduling
        if (
          !automixEnabledRef.current ||
          crossfadeSecondsRef.current <= 0 ||
          repeatModeRef.current === "one" ||
          isCrossfadingRef.current ||
          !isFinite(dur) ||
          dur < crossfadeSecondsRef.current * 2 + 2
        ) {
          return;
        }

        const remaining = dur - curTime;
        const ct = currentTrackRef.current;
        if (!ct) return;

        // Prefetch upcoming track slightly before the crossfade point
        if (
          remaining <= crossfadeSecondsRef.current + 4 &&
          remaining > crossfadeSecondsRef.current &&
          prefetchInFlightRef.current !== ct.id &&
          prefetchedNextRef.current?.forTrackId !== ct.id
        ) {
          prefetchInFlightRef.current = ct.id;
          resolveUpcomingTrack(ct)
            .then((next) => {
              prefetchedNextRef.current = { forTrackId: ct.id, track: next };
            })
            .finally(() => {
              if (prefetchInFlightRef.current === ct.id) {
                prefetchInFlightRef.current = null;
              }
            });
        }

        // Trigger equal-power Automix crossfade cleanly
        if (remaining <= crossfadeSecondsRef.current && remaining > 0.25) {
          const cached =
            prefetchedNextRef.current?.forTrackId === ct.id
              ? prefetchedNextRef.current.track
              : null;

          if (cached) {
            prefetchedNextRef.current = null;
            crossfadeToTrack(cached, Math.min(crossfadeSecondsRef.current, Math.max(1.5, remaining)));
          } else if (prefetchInFlightRef.current !== ct.id) {
            prefetchInFlightRef.current = ct.id;
            resolveUpcomingTrack(ct)
              .then((next) => {
                if (next && activeDeckRef.current === deckId && !isCrossfadingRef.current) {
                  crossfadeToTrack(next, Math.min(crossfadeSecondsRef.current, Math.max(1.5, audio.duration - audio.currentTime)));
                }
              })
              .finally(() => {
                if (prefetchInFlightRef.current === ct.id) {
                  prefetchInFlightRef.current = null;
                }
              });
          }
        }
      };

      const onLoadedMetadata = () => {
        if (activeDeckRef.current !== deckId) return;
        setDuration(audio.duration);
      };

      const onEnded = () => {
        if (activeDeckRef.current !== deckId) return;
        if (repeatModeRef.current === "one") {
          audio.currentTime = 0;
          audio.play();
        } else {
          nextTrack();
        }
      };

      return { onTimeUpdate, onLoadedMetadata, onEnded };
    };

    const handlersA = createHandlers("A", deckA);
    const handlersB = createHandlers("B", deckB);

    deckA.addEventListener("timeupdate", handlersA.onTimeUpdate);
    deckA.addEventListener("loadedmetadata", handlersA.onLoadedMetadata);
    deckA.addEventListener("ended", handlersA.onEnded);

    deckB.addEventListener("timeupdate", handlersB.onTimeUpdate);
    deckB.addEventListener("loadedmetadata", handlersB.onLoadedMetadata);
    deckB.addEventListener("ended", handlersB.onEnded);

    return () => {
      cancelCrossfade();
      document.removeEventListener("click", handleFirstInteraction);
      document.removeEventListener("keydown", handleFirstInteraction);
      deckA.removeEventListener("timeupdate", handlersA.onTimeUpdate);
      deckA.removeEventListener("loadedmetadata", handlersA.onLoadedMetadata);
      deckA.removeEventListener("ended", handlersA.onEnded);
      deckB.removeEventListener("timeupdate", handlersB.onTimeUpdate);
      deckB.removeEventListener("loadedmetadata", handlersB.onLoadedMetadata);
      deckB.removeEventListener("ended", handlersB.onEnded);
      deckA.pause();
      deckB.pause();
    };
  }, [initWebAudio, cancelCrossfade, resolveUpcomingTrack, crossfadeToTrack]);

  return (
    <PlayerContext.Provider
      value={{
        currentTrack,
        queue,
        isPlaying,
        progress,
        duration,
        volume,
        isShuffled,
        repeatMode,
        isLoading,
        sleepTimer,
        autoplay,
        audioElement: audioRef.current,
        eqBands,
        bassBoost,
        automixEnabled,
        crossfadeSeconds,
        isCrossfading,
        playTrack,
        pauseTrack,
        resumeTrack,
        togglePlay,
        nextTrack,
        previousTrack,
        seekTo,
        setVolume,
        toggleShuffle,
        toggleRepeat,
        toggleAutoplay,
        addToQueue,
        removeFromQueue,
        setQueue,
        loadSongs,
        setSleepTimer,
        setEqBands,
        setBassBoost,
        setAutomixEnabled,
        setCrossfadeSeconds,
        analyser: analyser || analyserRef.current,
      }}
    >
      {children}
    </PlayerContext.Provider>
  );
}

export function usePlayer() {
  const context = useContext(PlayerContext);
  if (context === undefined) {
    throw new Error("usePlayer must be used within a PlayerProvider");
  }
  return context;
}
