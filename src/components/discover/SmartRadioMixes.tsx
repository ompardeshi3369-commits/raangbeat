import { useState, useEffect, useMemo, useCallback, useRef } from "react";
import { Radio, Play, Pause, Sparkles, RefreshCw, ListPlus, ChevronDown, ChevronUp, Loader2, Disc3 } from "lucide-react";
import { usePlayer, Track } from "@/contexts/PlayerContext";
import { useMongoRecentlyPlayed } from "@/hooks/useMongoRecentlyPlayed";
import { useMongoFavorites } from "@/hooks/useMongoFavorites";
import { jiosaavnApi, JioSaavnTrack } from "@/lib/jiosaavn";
import { deduplicateSongs, shuffleArray } from "@/lib/musicUtils";
import { cn } from "@/lib/utils";
import { toast } from "sonner";

type MixMood = "romantic" | "party" | "chill" | "devotional" | "workout";

interface SmartMixDefinition {
  id: string;
  title: string;
  subtitle: string;
  badge: string;
  mood: MixMood;
  gradient: string;
  borderGlow: string;
  kind: "artist" | "time" | "mood" | "release";
  seedArtists: string[];
  seedQueries: string[];
  allowRemixes?: boolean;
}

interface SmartRadioMixesProps {
  newReleases: JioSaavnTrack[];
  trending: JioSaavnTrack[];
}

const MOOD_KEYWORDS: Record<MixMood, string[]> = {
  romantic: ["pyar", "ishq", "love", "dil", "mohabbat", "romance", "jaan", "sanam", "tum", "tera", "mera", "sajni", "raanjhana"],
  party: ["party", "dance", "dj", "club", "nach", "bhangra", "disco", "beat", "garmi", "badshah", "honey singh", "diljit"],
  chill: ["lofi", "chill", "acoustic", "unplugged", "sukoon", "rain", "night", "khamosh", "safar", "rahat", "prateek kuhad", "anuv jain"],
  devotional: ["bhajan", "aarti", "mantra", "chalisa", "shiva", "krishna", "ram", "hanuman", "mata", "ganesh", "om", "devotional"],
  workout: ["workout", "gym", "pump", "power", "motivation", "josh", "apna time", "kar har maidaan", "zinda", "beast", "rap", "raftaar"],
};

const MOOD_MIX_META: Record<MixMood, { title: string; subtitle: string; gradient: string; borderGlow: string; queries: string[] }> = {
  workout: {
    title: "Workout Pump Mix",
    subtitle: "High-tempo anthems to keep your momentum high",
    gradient: "from-rose-600/85 via-orange-600/75 to-amber-500/70",
    borderGlow: "hover:border-orange-400/50",
    queries: ["hindi workout gym songs", "high energy bollywood rap"],
  },
  party: {
    title: "Afterhours Party Mix",
    subtitle: "Upbeat floor-fillers matched to your groove",
    gradient: "from-fuchsia-600/85 via-purple-600/75 to-indigo-600/75",
    borderGlow: "hover:border-fuchsia-400/50",
    queries: ["bollywood dance party hits", "punjabi party hits"],
  },
  romantic: {
    title: "Heartbeats Radio",
    subtitle: "Warm melodies drawn from your favorite vibes",
    gradient: "from-pink-600/85 via-rose-500/75 to-red-500/70",
    borderGlow: "hover:border-pink-400/50",
    queries: ["best hindi romantic songs", "soulful love songs"],
  },
  devotional: {
    title: "Peaceful Soul Radio",
    subtitle: "Calming chants and serene acoustic devotionals",
    gradient: "from-amber-600/85 via-orange-500/75 to-yellow-500/70",
    borderGlow: "hover:border-amber-400/50",
    queries: ["peaceful hindi bhajan", "morning devotional calm"],
  },
  chill: {
    title: "Velvet Chill Mix",
    subtitle: "Laid-back tracks tailored to your listening history",
    gradient: "from-emerald-600/85 via-teal-600/75 to-cyan-600/75",
    borderGlow: "hover:border-teal-400/50",
    queries: ["hindi indie acoustic chill", "soothing bollywood unplugged"],
  },
};

const IGNORED_ARTISTS = new Set(["unknown", "unknown artist", "various artists", "va"]);

function extractPrimaryArtists(rawArtist?: string): string[] {
  if (!rawArtist) return [];
  return rawArtist
    .split(/[,&]|feat\.?|ft\.?/i)
    .map((a) => a.trim())
    .filter((a) => a.length > 2 && !IGNORED_ARTISTS.has(a.toLowerCase()));
}

function detectTextMood(title = "", artist = ""): MixMood | null {
  const hay = `${title} ${artist}`.toLowerCase();
  for (const [mood, keywords] of Object.entries(MOOD_KEYWORDS) as [MixMood, string[]][]) {
    if (keywords.some((kw) => hay.includes(kw))) {
      return mood;
    }
  }
  return null;
}

const isCleanOriginal = (title: string) => {
  const t = title.toLowerCase();
  return ![
    "remix", "mashup", "dj ", "lofi", " mix", "medley",
    "jukebox", "nonstop", "non stop", "karaoke", "tribute",
    "cover", "reprint", "re-print", "edited", "radio edit",
    "extended", "instrumental", "reprise",
  ].some((kw) => t.includes(kw));
};

const toPlayerTrack = (song: JioSaavnTrack, mood: MixMood): Track => ({
  id: song.id,
  title: song.title,
  artist: song.artist,
  artistId: song.artistId,
  coverUrl: song.coverUrl,
  audioUrl: song.audioUrl,
  duration: song.duration,
  mood,
});

function getTimeOfDayMix(): Omit<SmartMixDefinition, "seedArtists"> {
  const hour = new Date().getHours();
  if (hour >= 5 && hour < 11) {
    return {
      id: "time-vibe",
      title: "Morning Acoustic Mix",
      subtitle: "Fresh acoustic melodies for your morning",
      badge: "Morning Vibe",
      mood: "chill",
      gradient: "from-amber-500/85 via-orange-500/75 to-rose-500/70",
      borderGlow: "hover:border-amber-400/50",
      kind: "time",
      seedQueries: ["morning acoustic hindi", "soothing unplugged hindi"],
    };
  }
  if (hour >= 11 && hour < 17) {
    return {
      id: "time-vibe",
      title: "Afternoon Flow Mix",
      subtitle: "Smooth rhythms to keep you in the zone",
      badge: "Midday Flow",
      mood: "chill",
      gradient: "from-sky-600/85 via-cyan-600/75 to-teal-500/75",
      borderGlow: "hover:border-cyan-400/50",
      kind: "time",
      seedQueries: ["feel good indie hindi", "afternoon acoustic chill"],
    };
  }
  if (hour >= 17 && hour < 21) {
    return {
      id: "time-vibe",
      title: "Golden Hour Drive",
      subtitle: "Evening highway essentials curated for sunset",
      badge: "Evening Drive",
      mood: "romantic",
      gradient: "from-violet-600/85 via-fuchsia-600/75 to-orange-500/70",
      borderGlow: "hover:border-violet-400/50",
      kind: "time",
      seedQueries: ["long drive hindi songs", "bollywood road trip hits"],
    };
  }
  return {
    id: "time-vibe",
    title: "Late Night Lofi Mix",
    subtitle: "Slowed atmospheric beats for late-night sessions",
    badge: "Late Night Vibe",
    mood: "chill",
    gradient: "from-indigo-700/90 via-slate-800/85 to-purple-800/80",
    borderGlow: "hover:border-indigo-400/50",
    kind: "time",
    seedQueries: ["hindi lofi chill", "late night lofi hindi"],
    allowRemixes: true,
  };
}

export function SmartRadioMixes({ newReleases, trending }: SmartRadioMixesProps) {
  const { history } = useMongoRecentlyPlayed();
  const { favoriteMetadata } = useMongoFavorites();
  const { setQueue, playTrack, addToQueue, currentTrack, isPlaying, togglePlay } = usePlayer();

  const [mixTracks, setMixTracks] = useState<Record<string, Track[]>>({});
  const [loadingMixIds, setLoadingMixIds] = useState<Record<string, boolean>>({});
  const [expandedMixId, setExpandedMixId] = useState<string | null>(null);
  const [activeMixId, setActiveMixId] = useState<string | null>(null);
  const fetchedSignatureRef = useRef<string>("");

  // Analyze recent history + favorites for personalized artist & mood tastes
  const userTaste = useMemo(() => {
    const artistWeights = new Map<string, number>();
    const moodCounts: Record<MixMood, number> = {
      romantic: 0,
      party: 0,
      chill: 0,
      devotional: 0,
      workout: 0,
    };

    const recordArtists = (artistStr: string | undefined, weight: number) => {
      for (const name of extractPrimaryArtists(artistStr)) {
        artistWeights.set(name, (artistWeights.get(name) || 0) + weight);
      }
    };

    history.slice(0, 30).forEach((item) => {
      const meta = item.metadata;
      if (!meta) return;
      recordArtists(meta.artist, 2);
      const detected = detectTextMood(meta.title, meta.artist);
      if (detected) moodCounts[detected] += 1;
    });

    favoriteMetadata.forEach((fav) => {
      const meta = fav.metadata;
      if (!meta) return;
      recordArtists(meta.artist, 3);
      const detected = detectTextMood(meta.title, meta.artist);
      if (detected) moodCounts[detected] += 2;
    });

    const topArtists = Array.from(artistWeights.entries())
      .sort((a, b) => b[1] - a[1])
      .map(([name]) => name)
      .slice(0, 3);

    const sortedMoods = (Object.entries(moodCounts) as [MixMood, number][])
      .sort((a, b) => b[1] - a[1]);

    const topMood = sortedMoods[0]?.[1] > 0 ? sortedMoods[0][0] : "workout";
    const secondaryMood = sortedMoods[1]?.[1] > 0 ? sortedMoods[1][0] : "workout";

    return { topArtists, topMood, secondaryMood };
  }, [history, favoriteMetadata]);

  // Build 4 smart mixes adapted to time of day + listening moods + top artists
  const mixDefinitions = useMemo<SmartMixDefinition[]>(() => {
    const timeMix = getTimeOfDayMix();
    const hasPersonalArtists = userTaste.topArtists.length > 0;
    const primaryArtist = userTaste.topArtists[0];

    // Mix 1: Artist Radio
    const artistMix: SmartMixDefinition = hasPersonalArtists
      ? {
          id: "artist-radio",
          title: `${primaryArtist} Radio`,
          subtitle:
            userTaste.topArtists.length > 1
              ? `With ${userTaste.topArtists.slice(1, 3).join(", ")} & similar sounds`
              : `Inspired by your recent plays of ${primaryArtist}`,
          badge: "Your Artist Radio",
          mood: userTaste.topMood,
          gradient: "from-primary/85 via-violet-600/75 to-indigo-700/80",
          borderGlow: "hover:border-primary/60",
          kind: "artist",
          seedArtists: userTaste.topArtists,
          seedQueries: userTaste.topArtists.map((a) => `${a} best songs`),
        }
      : {
          id: "artist-radio",
          title: "Your Artist Radio",
          subtitle: "Curated acoustic & blockbuster signatures",
          badge: "Artist Spotlight",
          mood: "romantic",
          gradient: "from-primary/85 via-violet-600/75 to-indigo-700/80",
          borderGlow: "hover:border-primary/60",
          kind: "artist",
          seedArtists: ["Arijit Singh", "Pritam"],
          seedQueries: ["Arijit Singh hits", "Pritam best songs"],
        };

    // Mix 2: Time-of-day Vibe Mix
    const fullTimeMix: SmartMixDefinition = {
      ...timeMix,
      seedArtists: userTaste.topArtists.slice(0, 2),
    };

    // Mix 3: Mood Mix (avoid duplicating time-of-day mood if identical)
    let chosenMood: MixMood = userTaste.topMood;
    if (chosenMood === timeMix.mood) {
      chosenMood = userTaste.secondaryMood !== timeMix.mood
        ? userTaste.secondaryMood
        : chosenMood === "workout"
          ? "party"
          : "workout";
    }
    const moodMeta = MOOD_MIX_META[chosenMood];
    const moodMix: SmartMixDefinition = {
      id: "mood-mix",
      title: moodMeta.title,
      subtitle: moodMeta.subtitle,
      badge: `${chosenMood.charAt(0).toUpperCase() + chosenMood.slice(1)} Vibe`,
      mood: chosenMood,
      gradient: moodMeta.gradient,
      borderGlow: moodMeta.borderGlow,
      kind: "mood",
      seedArtists: userTaste.topArtists.slice(0, 1),
      seedQueries: moodMeta.queries,
    };

    // Mix 4: Fresh Release Radar Mix
    const releaseMix: SmartMixDefinition = {
      id: "release-radar",
      title: "Fresh Release Mix",
      subtitle: hasPersonalArtists
        ? `New drops paired with ${primaryArtist} energy`
        : "Latest releases filtered for clean originals",
      badge: "Release Radar",
      mood: "chill",
      gradient: "from-cyan-600/85 via-blue-600/75 to-indigo-600/80",
      borderGlow: "hover:border-blue-400/50",
      kind: "release",
      seedArtists: userTaste.topArtists.slice(0, 2),
      seedQueries: ["latest hindi songs", "new bollywood releases"],
    };

    return [artistMix, fullTimeMix, moodMix, releaseMix];
  }, [userTaste]);

  const buildMixPlaylist = useCallback(
    async (mix: SmartMixDefinition, randomizePage = false): Promise<Track[]> => {
      setLoadingMixIds((prev) => ({ ...prev, [mix.id]: true }));
      try {
        const page = randomizePage ? Math.floor(Math.random() * 3) + 1 : 1;
        let candidates: JioSaavnTrack[] = [];

        if (mix.kind === "artist") {
          const queries = mix.seedQueries.slice(0, 2);
          const results = await Promise.all(
            queries.map((q) => jiosaavnApi.searchSongs(q, page, 16))
          );
          candidates = results.flatMap((r) => r.songs || []);
        } else if (mix.kind === "time" || mix.kind === "mood") {
          const [moodRes, searchRes] = await Promise.all([
            jiosaavnApi.getSongsByMood(mix.mood, page, 20),
            jiosaavnApi.searchSongs(mix.seedQueries[0], page, 15),
          ]);
          candidates = [...(searchRes.songs || []), ...(moodRes.songs || [])];
        } else {
          // Release Radar: blend fresh releases + trending/artist flavor
          let releasePool = newReleases;
          if (releasePool.length < 8) {
            const freshRes = await jiosaavnApi.getNewReleases(page, 25);
            releasePool = freshRes.songs || [];
          }
          const extra =
            mix.seedArtists[0]
              ? (await jiosaavnApi.searchSongs(mix.seedArtists[0], 1, 10)).songs || []
              : trending.slice(0, 8);
          candidates = [...releasePool, ...extra];
        }

        const filtered = mix.allowRemixes
          ? candidates
          : candidates.filter((s) => isCleanOriginal(s.title));

        const deduped = deduplicateSongs(
          filtered.length >= 6 ? filtered : candidates
        ) as JioSaavnTrack[];

        const tracks = shuffleArray(deduped)
          .slice(0, 18)
          .map((s) => toPlayerTrack(s, mix.mood));

        setMixTracks((prev) => ({ ...prev, [mix.id]: tracks }));
        return tracks;
      } catch (err) {
        console.error(`Failed to build ${mix.title}:`, err);
        return [];
      } finally {
        setLoadingMixIds((prev) => ({ ...prev, [mix.id]: false }));
      }
    },
    [newReleases, trending]
  );

  // Pre-build the 4 mix previews once taste signature or initial newReleases arrive
  useEffect(() => {
    const sig = `${mixDefinitions.map((m) => `${m.id}:${m.title}`).join("|")}::${newReleases.length > 0}`;
    if (fetchedSignatureRef.current === sig) return;
    fetchedSignatureRef.current = sig;

    mixDefinitions.forEach((mix) => {
      buildMixPlaylist(mix, false);
    });
  }, [mixDefinitions, newReleases.length, buildMixPlaylist]);

  const handlePlayMix = async (mix: SmartMixDefinition, e?: React.MouseEvent) => {
    e?.stopPropagation();
    let tracks = mixTracks[mix.id];

    if (activeMixId === mix.id && tracks?.some((t) => t.id === currentTrack?.id)) {
      togglePlay();
      return;
    }

    if (!tracks || tracks.length === 0) {
      tracks = await buildMixPlaylist(mix, false);
    }
    if (tracks.length === 0) {
      toast.error(`Couldn't load tracks for ${mix.title}`);
      return;
    }

    setActiveMixId(mix.id);
    setQueue(tracks);
    playTrack(tracks[0]);
    toast.success(`Playing ${mix.title}`);
  };

  const handleQueueMix = async (mix: SmartMixDefinition, e: React.MouseEvent) => {
    e.stopPropagation();
    let tracks = mixTracks[mix.id];
    if (!tracks || tracks.length === 0) {
      tracks = await buildMixPlaylist(mix, false);
    }
    if (tracks.length === 0) return;

    tracks.forEach((t) => addToQueue(t));
    toast.success(`Added ${tracks.length} songs from ${mix.title} to queue`);
  };

  const handleRefreshMix = (mix: SmartMixDefinition, e: React.MouseEvent) => {
    e.stopPropagation();
    buildMixPlaylist(mix, true);
  };

  const expandedMix = mixDefinitions.find((m) => m.id === expandedMixId) || null;
  const expandedTracks = expandedMix ? mixTracks[expandedMix.id] || [] : [];

  return (
    <section className="space-y-4">
      <div className="flex items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold flex items-center gap-2">
            <Radio className="w-5 h-5 text-primary" />
            Smart Radio Mixes
            <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-primary/15 text-primary border border-primary/25">
              For You
            </span>
          </h2>
          <p className="text-xs text-muted-foreground mt-0.5">
            Instant daily mixes built from your recent moods, favorite artists & current vibe
          </p>
        </div>
      </div>

      {/* 4 Daily Smart Mix Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {mixDefinitions.map((mix) => {
          const tracks = mixTracks[mix.id] || [];
          const isLoading = !!loadingMixIds[mix.id];
          const isExpanded = expandedMixId === mix.id;
          const isMixPlaying =
            activeMixId === mix.id &&
            isPlaying &&
            tracks.some((t) => t.id === currentTrack?.id);

          // Up to 4 unique covers for a 2x2 collage
          const covers = Array.from(new Set(tracks.map((t) => t.coverUrl).filter(Boolean))).slice(0, 4);

          return (
            <div
              key={mix.id}
              onClick={() => setExpandedMixId((prev) => (prev === mix.id ? null : mix.id))}
              className={cn(
                "group relative rounded-2xl overflow-hidden border border-border/50 bg-card/60 backdrop-blur-md transition-all duration-300 cursor-pointer hover:shadow-xl hover:-translate-y-0.5",
                mix.borderGlow,
                isExpanded && "ring-2 ring-primary/60 border-primary/60"
              )}
            >
              {/* Visual Cover Art / Collage Header */}
              <div className={cn("relative h-36 bg-gradient-to-br overflow-hidden", mix.gradient)}>
                {covers.length >= 4 ? (
                  <div className="grid grid-cols-2 grid-rows-2 w-full h-full opacity-55 group-hover:scale-105 transition-transform duration-500">
                    {covers.map((src, i) => (
                      <img key={i} src={src} alt="" className="w-full h-full object-cover" />
                    ))}
                  </div>
                ) : covers[0] ? (
                  <img
                    src={covers[0]}
                    alt=""
                    className="w-full h-full object-cover opacity-50 group-hover:scale-105 transition-transform duration-500"
                  />
                ) : null}

                {/* Gradient scrim */}
                <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/30 to-black/15" />

                {/* Top Badge & Refresh */}
                <div className="absolute top-3 left-3 right-3 flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-semibold uppercase tracking-wider bg-black/45 text-white/95 backdrop-blur-md border border-white/15">
                    <Sparkles className="w-2.5 h-2.5 text-primary" />
                    {mix.badge}
                  </span>

                  <button
                    onClick={(e) => handleRefreshMix(mix, e)}
                    className="p-1.5 rounded-full bg-black/45 hover:bg-black/70 text-white/80 hover:text-white transition-colors backdrop-blur-md border border-white/10"
                    title="Refresh mix"
                    disabled={isLoading}
                  >
                    <RefreshCw className={cn("w-3.5 h-3.5", isLoading && "animate-spin")} />
                  </button>
                </div>

                {/* Title & Play Button */}
                <div className="absolute bottom-3 left-3 right-3 flex items-end justify-between gap-2">
                  <div className="min-w-0">
                    <h3 className="font-bold text-white text-base leading-tight truncate drop-shadow">
                      {mix.title}
                    </h3>
                    <p className="text-[11px] text-white/75 truncate mt-0.5">
                      {tracks.length > 0 ? `${tracks.length} tracks` : "Curating mix..."}
                    </p>
                  </div>

                  <button
                    onClick={(e) => handlePlayMix(mix, e)}
                    className="w-10 h-10 rounded-full bg-primary text-primary-foreground flex items-center justify-center shadow-lg shadow-primary/30 hover:scale-105 active:scale-95 transition-transform flex-shrink-0"
                    title={isMixPlaying ? "Pause Mix" : "Play Mix"}
                  >
                    {isLoading && tracks.length === 0 ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : isMixPlaying ? (
                      <Pause className="w-4 h-4 fill-current" />
                    ) : (
                      <Play className="w-4 h-4 fill-current ml-0.5" />
                    )}
                  </button>
                </div>
              </div>

              {/* Card Footer */}
              <div className="p-3 flex items-center justify-between gap-2 bg-card/80">
                <p className="text-xs text-muted-foreground line-clamp-1 flex-1">
                  {mix.subtitle}
                </p>
                <div className="flex items-center gap-1 flex-shrink-0">
                  <button
                    onClick={(e) => handleQueueMix(mix, e)}
                    className="p-1.5 rounded-lg hover:bg-muted text-muted-foreground hover:text-foreground transition-colors"
                    title="Add mix to queue"
                  >
                    <ListPlus className="w-4 h-4" />
                  </button>
                  <span className="p-1 text-muted-foreground/70">
                    {isExpanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                  </span>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Expandable Inline Mix Tracklist Preview */}
      {expandedMix && (
        <div className="rounded-2xl border border-border/60 bg-card/70 backdrop-blur-md p-4 space-y-3 animate-in fade-in slide-in-from-top-2 duration-200">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-2 border-b border-border/50">
            <div className="flex items-center gap-3">
              <div className={cn("w-10 h-10 rounded-xl bg-gradient-to-br flex items-center justify-center text-white", expandedMix.gradient)}>
                <Disc3 className="w-5 h-5" />
              </div>
              <div>
                <h3 className="font-semibold text-base">{expandedMix.title}</h3>
                <p className="text-xs text-muted-foreground">{expandedMix.subtitle}</p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <button
                onClick={(e) => handleRefreshMix(expandedMix, e)}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-muted hover:bg-muted/80 text-xs font-medium transition-colors"
              >
                <RefreshCw className={cn("w-3.5 h-3.5", loadingMixIds[expandedMix.id] && "animate-spin")} />
                Refresh
              </button>
              <button
                onClick={(e) => handleQueueMix(expandedMix, e)}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-muted hover:bg-muted/80 text-xs font-medium transition-colors"
              >
                <ListPlus className="w-3.5 h-3.5" />
                Queue All
              </button>
              <button
                onClick={(e) => handlePlayMix(expandedMix, e)}
                className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-primary text-primary-foreground text-xs font-semibold hover:bg-primary/90 transition-colors"
              >
                <Play className="w-3.5 h-3.5 fill-current" />
                Play Mix
              </button>
            </div>
          </div>

          {loadingMixIds[expandedMix.id] && expandedTracks.length === 0 ? (
            <div className="py-8 flex items-center justify-center text-muted-foreground gap-2 text-sm">
              <Loader2 className="w-4 h-4 animate-spin" />
              Building your mix...
            </div>
          ) : expandedTracks.length === 0 ? (
            <div className="py-8 text-center text-sm text-muted-foreground">
              No tracks found for this mix yet. Try refreshing!
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2 max-h-72 overflow-y-auto pr-1">
              {expandedTracks.map((track, idx) => {
                const isCurrent = currentTrack?.id === track.id;
                return (
                  <button
                    key={`${track.id}-${idx}`}
                    onClick={() => {
                      setActiveMixId(expandedMix.id);
                      setQueue(expandedTracks);
                      playTrack(track);
                    }}
                    className={cn(
                      "group flex items-center gap-3 p-2 rounded-xl text-left transition-all border border-transparent",
                      isCurrent
                        ? "bg-primary/15 border-primary/40"
                        : "hover:bg-muted/60 hover:border-border/50"
                    )}
                  >
                    <span className="text-xs font-mono text-muted-foreground w-4 text-center flex-shrink-0">
                      {idx + 1}
                    </span>
                    <div className="relative w-10 h-10 rounded-lg overflow-hidden flex-shrink-0">
                      <img src={track.coverUrl} alt={track.title} className="w-full h-full object-cover" />
                      <div className="absolute inset-0 bg-black/40 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity">
                        <Play className="w-4 h-4 text-white fill-white" />
                      </div>
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className={cn("text-sm font-medium truncate", isCurrent && "text-primary")}>
                        {track.title}
                      </p>
                      <p className="text-xs text-muted-foreground truncate">{track.artist}</p>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
