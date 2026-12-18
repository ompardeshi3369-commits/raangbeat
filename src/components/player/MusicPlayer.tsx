import { useState, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { usePlayer } from "@/contexts/PlayerContext";
import { LyricsModal } from "./LyricsModal";
import { QueueModal } from "./QueueModal";
import { SleepTimerModal } from "./SleepTimerModal";
import { EqualizerModal, EqualizerPreset } from "./EqualizerModal";
import { FullscreenPlayer } from "./FullscreenPlayer";
import { YouTubeVideoModal } from "./YouTubeVideoModal";
import { SeekBar } from "./SeekBar";
import { VolumeBar } from "./VolumeBar";
import { supabase } from "@/integrations/supabase/client";
import { jiosaavnApi } from "@/lib/jiosaavn";
import {
  Play,
  Pause,
  SkipBack,
  SkipForward,
  Volume2,
  VolumeX,
  Shuffle,
  Repeat,
  Repeat1,
  Music2,
  ListMusic,
  Moon,
  Heart,
  SlidersHorizontal,
  Flame,
  ChevronUp,
  Maximize2,
  Youtube,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { useMongoFavorites } from "@/hooks/useMongoFavorites";
import { useAuth } from "@/contexts/AuthContext";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";

function formatTime(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return `${mins}:${secs.toString().padStart(2, "0")}`;
}

export function MusicPlayer() {
  const navigate = useNavigate();
  const {
    currentTrack, isPlaying, progress, duration, volume,
    isShuffled, repeatMode, sleepTimer, togglePlay, nextTrack, previousTrack,
    seekTo, setVolume, toggleShuffle, toggleRepeat, setSleepTimer,
    eqBands, bassBoost, setEqBands, setBassBoost,
    automixEnabled, setAutomixEnabled, crossfadeSeconds, setCrossfadeSeconds,
    isCrossfading,
  } = usePlayer();

  const { user } = useAuth();
  const { isFavorite, toggleFavorite } = useMongoFavorites();
  const [showLyrics, setShowLyrics] = useState(false);
  const [showQueue, setShowQueue] = useState(false);
  const [showSleepTimer, setShowSleepTimer] = useState(false);
  const [showEqualizer, setShowEqualizer] = useState(false);
  const [showYouTube, setShowYouTube] = useState(false);
  const [currentLyrics, setCurrentLyrics] = useState<string | null>(null);
  const [isRefreshingLyrics, setIsRefreshingLyrics] = useState(false);
  const [isExpanded, setIsExpanded] = useState(false);
  const [showFullscreen, setShowFullscreen] = useState(false);

  // Listen for global command palette actions
  useEffect(() => {
    const onOpenEqualizer = () => setShowEqualizer(true);
    const onOpenFullscreen = () => setShowFullscreen(true);
    window.addEventListener("open-equalizer", onOpenEqualizer);
    window.addEventListener("open-fullscreen", onOpenFullscreen);
    return () => {
      window.removeEventListener("open-equalizer", onOpenEqualizer);
      window.removeEventListener("open-fullscreen", onOpenFullscreen);
    };
  }, []);

  // Reactions state
  const [activeReaction, setActiveReaction] = useState<string | null>(null);
  const [showReactionPicker, setShowReactionPicker] = useState(false);

  useEffect(() => {
    if (currentTrack) {
      fetchLyrics(currentTrack.id);
    }
  }, [currentTrack?.id]);

  const fetchLyrics = async (songId: string, forceRefresh = false) => {
    if (forceRefresh) setIsRefreshingLyrics(true);
    // Check if it's a JioSaavn song
    if (songId.startsWith("jiosaavn_")) {
      try {
        const actualId = songId.replace("jiosaavn_", "");
        const result = await jiosaavnApi.getLyrics(actualId, currentTrack?.title, currentTrack?.artist);
        setCurrentLyrics(result?.lyrics || null);
      } catch (error) {
        console.error("Error fetching lyrics:", error);
        setCurrentLyrics(null);
      }
      setIsRefreshingLyrics(false);
      return;
    }

    // Fallback to local Supabase songs
    const { data } = await supabase
      .from("songs")
      .select("lyrics")
      .eq("id", songId)
      .maybeSingle();
    setCurrentLyrics(data?.lyrics || null);
    setIsRefreshingLyrics(false);
  };

  const refreshLyrics = () => {
    if (currentTrack) fetchLyrics(currentTrack.id, true);
  };

  const handleApplyPreset = (preset: EqualizerPreset) => {
    setEqBands(preset.bands);
    setBassBoost(preset.bassBoost);
  };

  const handleReaction = (emoji: string) => {
    setActiveReaction(activeReaction === emoji ? null : emoji);
    setShowReactionPicker(false);
  };

  if (!currentTrack || !user) return null;

  const trackIsFavorite = isFavorite(currentTrack.id);
  const hasEqActive = eqBands.some((b) => b !== 0) || bassBoost !== 0 || automixEnabled;
  const totalDuration = duration || currentTrack.duration || 0;

  return (
    <>
      <div className="fixed bottom-[66px] md:bottom-3 left-2.5 right-2.5 md:left-3 md:right-3 z-50 pointer-events-none">
        <div
          className={cn(
            "pointer-events-auto relative mx-auto max-w-6xl rounded-2xl overflow-hidden",
            "backdrop-blur-2xl bg-[#0d0e14]/82 border border-white/12",
            "shadow-[0_20px_50px_rgba(0,0,0,0.65),inset_0_1px_0_rgba(255,255,255,0.14)]",
            "transition-all duration-500 ease-out animate-fade-in"
          )}
        >
          {/* Adaptive blurred album cover ambient tint */}
          <div className="absolute inset-0 pointer-events-none overflow-hidden">
            {currentTrack.coverUrl && (
              <img
                src={currentTrack.coverUrl}
                alt=""
                className="w-full h-full object-cover blur-3xl opacity-25 scale-150 saturate-150 transition-opacity duration-700"
              />
            )}
            <div className="absolute inset-0 bg-gradient-to-t from-black/55 via-black/30 to-white/[0.03]" />
          </div>

          {/* Main Apple Liquid-Glass 3-Zone Bar */}
          <div className="relative px-3.5 sm:px-5 py-2.5">
            <div className="grid grid-cols-[minmax(0,1fr)_auto] md:grid-cols-[minmax(0,1fr)_minmax(280px,460px)_minmax(0,1fr)] items-center gap-3 md:gap-5">
              {/* LEFT: Artwork + Track Info + Favorite */}
              <div className="flex items-center gap-3 min-w-0">
                <button
                  type="button"
                  onClick={() => setShowFullscreen(true)}
                  className="relative group flex-shrink-0 w-12 h-12 rounded-xl overflow-hidden border border-white/15 shadow-lg focus:outline-none"
                  title="Open Fullscreen Player"
                >
                  <img
                    src={currentTrack.coverUrl}
                    alt={currentTrack.title}
                    className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-105"
                  />
                  <div className="absolute inset-0 bg-black/45 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                    <Maximize2 className="w-4 h-4 text-white" />
                  </div>
                </button>

                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setShowFullscreen(true)}
                      className="text-sm font-semibold truncate text-white hover:text-white/85 transition-colors text-left"
                    >
                      {currentTrack.title}
                    </button>
                    {isCrossfading && (
                      <span className="text-[9px] px-1.5 py-0.5 rounded-full bg-white/15 text-white/90 font-semibold tracking-wider uppercase flex-shrink-0 border border-white/15">
                        Automix
                      </span>
                    )}
                  </div>
                  {currentTrack.artistId ? (
                    <button
                      type="button"
                      onClick={() =>
                        navigate(`/artist/${currentTrack.artistId}`, {
                          state: { preloadedArtist: { id: currentTrack.artistId, name: currentTrack.artist } },
                        })
                      }
                      className="text-xs text-white/55 hover:text-white/90 transition-colors truncate block max-w-full text-left"
                    >
                      {currentTrack.artist}
                    </button>
                  ) : (
                    <p className="text-xs text-white/55 truncate">{currentTrack.artist}</p>
                  )}
                </div>

                {user && (
                  <button
                    onClick={() => toggleFavorite(currentTrack.id, currentTrack)}
                    className={cn(
                      "p-1.5 rounded-full transition-all hover:scale-110 flex-shrink-0",
                      trackIsFavorite
                        ? "text-rose-400 hover:bg-rose-500/15"
                        : "text-white/45 hover:text-white hover:bg-white/10"
                    )}
                    title={trackIsFavorite ? "Remove from Favorites" : "Add to Favorites"}
                  >
                    <Heart className={cn("w-4 h-4", trackIsFavorite && "fill-current")} />
                  </button>
                )}
              </div>

              {/* CENTER: Apple Transport + Crisp Scrubber */}
              <div className="flex flex-col items-center gap-1.5 w-full">
                <div className="flex items-center gap-2 sm:gap-3.5">
                  <button
                    onClick={toggleShuffle}
                    className={cn(
                      "relative p-1.5 rounded-full transition-colors hidden md:flex items-center justify-center",
                      isShuffled
                        ? "text-white bg-white/15"
                        : "text-white/45 hover:text-white hover:bg-white/10"
                    )}
                    title="Shuffle"
                  >
                    <Shuffle className="w-3.5 h-3.5" />
                  </button>

                  <button
                    onClick={previousTrack}
                    className="p-1.5 rounded-full text-white/75 hover:text-white hover:bg-white/10 transition-all active:scale-90 hidden sm:flex"
                    title="Previous"
                  >
                    <SkipBack className="w-4 h-4 fill-current" />
                  </button>

                  <button
                    onClick={togglePlay}
                    className="w-9 h-9 sm:w-10 sm:h-10 rounded-full bg-white text-black flex items-center justify-center shadow-[0_4px_18px_rgba(255,255,255,0.28)] hover:scale-105 active:scale-95 transition-all"
                    title={isPlaying ? "Pause" : "Play"}
                  >
                    {isPlaying ? (
                      <Pause className="w-4 h-4 fill-current" />
                    ) : (
                      <Play className="w-4 h-4 fill-current ml-0.5" />
                    )}
                  </button>

                  <button
                    onClick={nextTrack}
                    className="p-1.5 rounded-full text-white/75 hover:text-white hover:bg-white/10 transition-all active:scale-90"
                    title="Next"
                  >
                    <SkipForward className="w-4 h-4 fill-current" />
                  </button>

                  <button
                    onClick={toggleRepeat}
                    className={cn(
                      "relative p-1.5 rounded-full transition-colors hidden md:flex items-center justify-center",
                      repeatMode !== "none"
                        ? "text-white bg-white/15"
                        : "text-white/45 hover:text-white hover:bg-white/10"
                    )}
                    title="Repeat"
                  >
                    {repeatMode === "one" ? <Repeat1 className="w-3.5 h-3.5" /> : <Repeat className="w-3.5 h-3.5" />}
                  </button>
                </div>

                {/* Desktop Seek Scrubber */}
                <div className="hidden md:flex items-center gap-2.5 w-full">
                  <span className="text-[10px] text-white/45 w-8 text-right font-mono tabular-nums">
                    {formatTime(progress)}
                  </span>
                  <div className="flex-1 min-w-0">
                    <SeekBar
                      value={progress}
                      duration={totalDuration}
                      isPlaying={isPlaying}
                      onSeek={seekTo}
                      variant="white"
                    />
                  </div>
                  <span className="text-[10px] text-white/45 w-8 font-mono tabular-nums">
                    {formatTime(totalDuration)}
                  </span>
                </div>
              </div>

              {/* RIGHT: Quick Apple Utilities + Volume */}
              <div className="hidden md:flex items-center justify-end gap-1">
                <Tooltip>
                  <TooltipTrigger asChild>
                    <button
                      onClick={() => setShowLyrics(true)}
                      className={cn(
                        "p-2 rounded-full transition-colors",
                        currentLyrics
                          ? "text-white/85 hover:bg-white/10"
                          : "text-white/40 hover:text-white hover:bg-white/10"
                      )}
                    >
                      <Music2 className="w-4 h-4" />
                    </button>
                  </TooltipTrigger>
                  <TooltipContent>Lyrics</TooltipContent>
                </Tooltip>

                <Tooltip>
                  <TooltipTrigger asChild>
                    <button
                      onClick={() => setShowQueue(true)}
                      className="p-2 rounded-full text-white/60 hover:text-white hover:bg-white/10 transition-colors"
                    >
                      <ListMusic className="w-4 h-4" />
                    </button>
                  </TooltipTrigger>
                  <TooltipContent>Up Next Queue</TooltipContent>
                </Tooltip>

                <Tooltip>
                  <TooltipTrigger asChild>
                    <button
                      onClick={() => setShowEqualizer(true)}
                      className={cn(
                        "relative p-2 rounded-full transition-colors",
                        hasEqActive
                          ? "text-white bg-white/12"
                          : "text-white/60 hover:text-white hover:bg-white/10"
                      )}
                    >
                      <SlidersHorizontal className="w-4 h-4" />
                      {hasEqActive && (
                        <span className="absolute top-1.5 right-1.5 w-1.5 h-1.5 rounded-full bg-emerald-400" />
                      )}
                    </button>
                  </TooltipTrigger>
                  <TooltipContent>Equalizer & Automix</TooltipContent>
                </Tooltip>

                <Tooltip>
                  <TooltipTrigger asChild>
                    <button
                      onClick={() => setShowYouTube(true)}
                      className="p-2 rounded-full text-white/60 hover:text-red-400 hover:bg-red-500/15 transition-colors"
                    >
                      <Youtube className="w-4 h-4" />
                    </button>
                  </TooltipTrigger>
                  <TooltipContent>Watch Music Video</TooltipContent>
                </Tooltip>

                {/* Apple Volume Pill */}
                <div className="hidden lg:flex items-center gap-2 bg-white/[0.07] border border-white/10 rounded-full px-2.5 py-1.5 ml-1">
                  <button
                    onClick={() => setVolume(volume === 0 ? 0.7 : 0)}
                    className="text-white/70 hover:text-white transition-colors"
                    title={volume === 0 ? "Unmute" : "Mute"}
                  >
                    {volume === 0 ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
                  </button>
                  <VolumeBar value={volume} onChange={setVolume} variant="white" className="w-16" />
                </div>

                <Tooltip>
                  <TooltipTrigger asChild>
                    <button
                      onClick={() => setShowFullscreen(true)}
                      className="p-2 rounded-full text-white/75 hover:text-white bg-white/[0.08] hover:bg-white/15 border border-white/10 transition-all ml-1"
                    >
                      <Maximize2 className="w-3.5 h-3.5" />
                    </button>
                  </TooltipTrigger>
                  <TooltipContent>Fullscreen Mode</TooltipContent>
                </Tooltip>

                <button
                  onClick={() => setIsExpanded(!isExpanded)}
                  className={cn(
                    "p-2 rounded-full text-white/50 hover:text-white hover:bg-white/10 transition-all",
                    isExpanded && "bg-white/12 text-white rotate-180"
                  )}
                  title="More Controls"
                >
                  <ChevronUp className="w-4 h-4 transition-transform duration-300" />
                </button>
              </div>
            </div>

            {/* Mobile Mini Seek Strip */}
            <div className="flex md:hidden items-center gap-2 mt-2">
              <span className="text-[10px] text-white/45 font-mono">{formatTime(progress)}</span>
              <div className="flex-1 min-w-0">
                <SeekBar
                  value={progress}
                  duration={totalDuration}
                  isPlaying={isPlaying}
                  onSeek={seekTo}
                  variant="white"
                />
              </div>
              <span className="text-[10px] text-white/45 font-mono">{formatTime(totalDuration)}</span>
              <button
                onClick={() => setIsExpanded(!isExpanded)}
                className={cn(
                  "p-1 rounded-full text-white/60 hover:text-white transition-transform",
                  isExpanded && "rotate-180 text-white"
                )}
              >
                <ChevronUp className="w-4 h-4" />
              </button>
            </div>

            {/* Expanded Frosted Utility Drawer */}
            {isExpanded && (
              <div className="pt-2.5 pb-1 border-t border-white/10 mt-2.5 animate-fade-in">
                <div className="flex items-center justify-center gap-2 flex-wrap">
                  <div className="relative">
                    <button
                      onClick={() => setShowReactionPicker(!showReactionPicker)}
                      className={cn(
                        "flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs text-white/75 hover:text-white bg-white/[0.06] hover:bg-white/12 border border-white/10 transition-all",
                        activeReaction && "border-white/30 bg-white/15 text-white"
                      )}
                    >
                      {activeReaction ? <span>{activeReaction}</span> : <Flame className="w-3.5 h-3.5" />}
                      <span>React</span>
                    </button>

                    {showReactionPicker && (
                      <div className="absolute bottom-full left-1/2 -translate-x-1/2 mb-2 p-2 rounded-2xl bg-[#14151e]/95 backdrop-blur-2xl border border-white/15 flex gap-1 shadow-2xl animate-scale-in">
                        {["🔥", "❤️", "🎵", "💯", "✨", "🎶"].map((emoji) => (
                          <button
                            key={emoji}
                            onClick={() => handleReaction(emoji)}
                            className={cn(
                              "w-8 h-8 rounded-xl hover:bg-white/15 flex items-center justify-center text-lg transition-all hover:scale-110",
                              activeReaction === emoji && "bg-white/20"
                            )}
                          >
                            {emoji}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>

                  <button
                    onClick={() => setShowEqualizer(true)}
                    className={cn(
                      "flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs text-white/75 hover:text-white bg-white/[0.06] hover:bg-white/12 border border-white/10 transition-colors",
                      hasEqActive && "border-white/30 text-white"
                    )}
                  >
                    <SlidersHorizontal className="w-3.5 h-3.5" />
                    <span>Equalizer</span>
                  </button>

                  <button
                    onClick={() => setShowLyrics(true)}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs text-white/75 hover:text-white bg-white/[0.06] hover:bg-white/12 border border-white/10 transition-colors"
                  >
                    <Music2 className="w-3.5 h-3.5" />
                    <span>Lyrics</span>
                  </button>

                  <button
                    onClick={() => setShowQueue(true)}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs text-white/75 hover:text-white bg-white/[0.06] hover:bg-white/12 border border-white/10 transition-colors"
                  >
                    <ListMusic className="w-3.5 h-3.5" />
                    <span>Queue</span>
                  </button>

                  <button
                    onClick={() => setShowSleepTimer(true)}
                    className={cn(
                      "flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs text-white/75 hover:text-white bg-white/[0.06] hover:bg-white/12 border border-white/10 transition-colors",
                      sleepTimer && "border-white/30 text-white"
                    )}
                  >
                    <Moon className="w-3.5 h-3.5" />
                    <span>{sleepTimer ? `${sleepTimer}m` : "Timer"}</span>
                  </button>

                  <button
                    onClick={() => setShowFullscreen(true)}
                    className="md:hidden flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs text-white/85 bg-white/12 border border-white/15"
                  >
                    <Maximize2 className="w-3.5 h-3.5" />
                    <span>Fullscreen</span>
                  </button>

                  <div className="lg:hidden flex items-center gap-2 px-3 py-1.5 rounded-full bg-white/[0.06] border border-white/10">
                    <button onClick={() => setVolume(volume === 0 ? 0.7 : 0)}>
                      {volume === 0 ? <VolumeX className="w-3.5 h-3.5 text-white/70" /> : <Volume2 className="w-3.5 h-3.5 text-white/70" />}
                    </button>
                    <VolumeBar value={volume} onChange={setVolume} variant="white" className="w-20" />
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Modals */}
      <LyricsModal
        isOpen={showLyrics}
        onClose={() => setShowLyrics(false)}
        title={currentTrack.title}
        artist={currentTrack.artist}
        lyrics={currentLyrics}
        mood={currentTrack.mood}
        onRefresh={refreshLyrics}
        isRefreshing={isRefreshingLyrics}
      />
      <QueueModal isOpen={showQueue} onClose={() => setShowQueue(false)} />
      <SleepTimerModal
        isOpen={showSleepTimer}
        onClose={() => setShowSleepTimer(false)}
        onSetTimer={setSleepTimer}
        activeTimer={sleepTimer}
      />
      <EqualizerModal
        isOpen={showEqualizer}
        onClose={() => setShowEqualizer(false)}
        onApplyPreset={handleApplyPreset}
        onBandChange={setEqBands}
        currentBands={eqBands}
        bassBoost={bassBoost}
        onBassBoostChange={setBassBoost}
        automixEnabled={automixEnabled}
        onAutomixToggle={setAutomixEnabled}
        crossfadeSeconds={crossfadeSeconds}
        onCrossfadeChange={setCrossfadeSeconds}
        isCrossfading={isCrossfading}
      />
      <FullscreenPlayer
        isOpen={showFullscreen}
        onClose={() => setShowFullscreen(false)}
      />
      {currentTrack && (
        <YouTubeVideoModal
          isOpen={showYouTube}
          onClose={() => setShowYouTube(false)}
          title={currentTrack.title}
          artist={currentTrack.artist}
          coverUrl={currentTrack.coverUrl}
        />
      )}
    </>
  );
}
