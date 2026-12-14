import { useState, useEffect, useCallback, useMemo } from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { Input } from "@/components/ui/input";
import {
  Search, Play, Pause, SkipForward, SkipBack, Shuffle,
  User, Music, X, Globe, Loader2, Heart, ListPlus, Disc,
  Home, Library, Users, Youtube, Maximize2, SlidersHorizontal,
  Sparkles, CornerDownLeft, Clock, Trash2,
} from "lucide-react";
import { usePlayer, Track } from "@/contexts/PlayerContext";
import { Link, useNavigate } from "react-router-dom";
import { cn } from "@/lib/utils";
import { jiosaavnApi, JioSaavnTrack, JioSaavnArtist } from "@/lib/jiosaavn";
import { songsApi, artistsApi } from "@/lib/mongodb";
import { useMongoFavorites } from "@/hooks/useMongoFavorites";
import { useMongoRecentlyPlayed } from "@/hooks/useMongoRecentlyPlayed";
import { AddToPlaylistModal } from "@/components/playlist/AddToPlaylistModal";

interface LocalArtist {
  id: string;
  name: string;
  avatar_url: string | null;
}

interface SearchModalProps {
  isOpen: boolean;
  onClose: () => void;
}

interface CommandItem {
  id: string;
  label: string;
  subtitle: string;
  keywords: string;
  icon: typeof Home;
  badge?: string;
  action: () => void;
}

const RECENT_SEARCHES_KEY = "raangbeat_recent_searches";

function decodeEntities(str: string): string {
  return (str || "")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#0?39;|&apos;/gi, "'");
}

const jiosaavnToTrack = (song: JioSaavnTrack): Track => ({
  id: song.id,
  title: decodeEntities(song.title),
  artist: decodeEntities(song.artist),
  artistId: song.artistId,
  coverUrl: song.coverUrl,
  audioUrl: song.audioUrl || "",
  duration: song.duration,
  mood: undefined,
});

export function SearchModal({ isOpen, onClose }: SearchModalProps) {
  const navigate = useNavigate();
  const [query, setQuery] = useState("");
  const [localSongs, setLocalSongs] = useState<Track[]>([]);
  const [localArtists, setLocalArtists] = useState<LocalArtist[]>([]);
  const [discoverSongs, setDiscoverSongs] = useState<JioSaavnTrack[]>([]);
  const [discoverArtists, setDiscoverArtists] = useState<JioSaavnArtist[]>([]);
  const [discoverAlbums, setDiscoverAlbums] = useState<any[]>([]);
  const [isSearchingLocal, setIsSearchingLocal] = useState(false);
  const [isSearchingDiscover, setIsSearchingDiscover] = useState(false);
  const [activeTab, setActiveTab] = useState<"all" | "library" | "discover">("all");
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [recentSearches, setRecentSearches] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem(RECENT_SEARCHES_KEY);
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  const {
    currentTrack,
    isPlaying,
    isShuffled,
    automixEnabled,
    playTrack,
    togglePlay,
    nextTrack,
    previousTrack,
    toggleShuffle,
    setAutomixEnabled,
  } = usePlayer();
  const { isFavorite, toggleFavorite } = useMongoFavorites();
  const { history } = useMongoRecentlyPlayed();
  const [playlistSong, setPlaylistSong] = useState<{ id: string; title: string; trackData?: any } | null>(null);

  const recentPlayedTracks = useMemo<Track[]>(() => {
    return history
      .filter((h) => h.metadata?.title && h.metadata?.audioUrl)
      .slice(0, 6)
      .map((h) => ({
        id: h.songId,
        title: decodeEntities(h.metadata!.title),
        artist: decodeEntities(h.metadata!.artist),
        artistId: h.metadata!.artistId || "",
        coverUrl: h.metadata!.coverUrl,
        audioUrl: h.metadata!.audioUrl,
        duration: h.metadata!.duration || 0,
      }));
  }, [history]);

  const saveRecentSearch = useCallback((term: string) => {
    const clean = term.trim();
    if (!clean) return;
    setRecentSearches((prev) => {
      const next = [clean, ...prev.filter((t) => t.toLowerCase() !== clean.toLowerCase())].slice(0, 5);
      try {
        localStorage.setItem(RECENT_SEARCHES_KEY, JSON.stringify(next));
      } catch {
        // Ignore storage errors
      }
      return next;
    });
  }, []);

  const clearRecentSearches = () => {
    setRecentSearches([]);
    try {
      localStorage.removeItem(RECENT_SEARCHES_KEY);
    } catch {
      // Ignore
    }
  };

  // Global Quick Commands (Navigation & Live Audio Actions)
  const allCommands = useMemo<CommandItem[]>(() => {
    const go = (path: string) => {
      navigate(path);
      onClose();
    };

    const cmds: CommandItem[] = [
      { id: "cmd-home", label: "Go to Home", subtitle: "Trending & Personalized Feed", keywords: "home feed trending", icon: Home, badge: "Page", action: () => go("/home") },
      { id: "cmd-discover", label: "Go to Discover", subtitle: "Browse Genres & Moods", keywords: "discover moods browse", icon: Globe, badge: "Page", action: () => go("/discover") },
      { id: "cmd-library", label: "Go to Your Library", subtitle: "Favorites, Playlists & History", keywords: "library favorites playlists recent", icon: Library, badge: "Page", action: () => go("/library") },
      { id: "cmd-artists", label: "Go to Artists", subtitle: "Explore Creators", keywords: "artists singers", icon: Users, badge: "Page", action: () => go("/artists") },
      { id: "cmd-youtube", label: "Music Videos", subtitle: "Watch on YouTube", keywords: "youtube video watch", icon: Youtube, badge: "Page", action: () => go("/youtube") },
      { id: "cmd-profile", label: "Profile & Settings", subtitle: "Account & Stats", keywords: "profile account settings", icon: User, badge: "Page", action: () => go("/profile") },
      {
        id: "cmd-eq",
        label: "Equalizer & Automix",
        subtitle: "8-Band Web Audio EQ, Bass Boost & Crossfade",
        keywords: "equalizer eq bass boost automix crossfade audio",
        icon: SlidersHorizontal,
        badge: "Audio",
        action: () => {
          onClose();
          window.dispatchEvent(new CustomEvent("open-equalizer"));
        },
      },
      {
        id: "cmd-automix",
        label: automixEnabled ? "Turn Off Automix Crossfade" : "Turn On Automix Crossfade",
        subtitle: automixEnabled ? "Currently blending tracks automatically" : "Currently off",
        keywords: "automix crossfade blend mix",
        icon: Sparkles,
        badge: automixEnabled ? "ON" : "OFF",
        action: () => {
          setAutomixEnabled(!automixEnabled);
          onClose();
        },
      },
    ];

    if (currentTrack) {
      cmds.unshift(
        {
          id: "cmd-play",
          label: isPlaying ? "Pause Current Track" : "Resume Playback",
          subtitle: `${decodeEntities(currentTrack.title)} — ${decodeEntities(currentTrack.artist)}`,
          keywords: "play pause toggle music",
          icon: isPlaying ? Pause : Play,
          badge: "Player",
          action: () => {
            togglePlay();
            onClose();
          },
        },
        {
          id: "cmd-next",
          label: "Next Track",
          subtitle: "Skip to next song in queue",
          keywords: "next skip forward",
          icon: SkipForward,
          badge: "Player",
          action: () => {
            nextTrack();
            onClose();
          },
        },
        {
          id: "cmd-prev",
          label: "Previous Track",
          subtitle: "Go back to previous song",
          keywords: "previous back rewind",
          icon: SkipBack,
          badge: "Player",
          action: () => {
            previousTrack();
            onClose();
          },
        },
        {
          id: "cmd-shuffle",
          label: isShuffled ? "Disable Shuffle" : "Enable Shuffle",
          subtitle: isShuffled ? "Shuffle is ON" : "Shuffle is OFF",
          keywords: "shuffle random",
          icon: Shuffle,
          badge: isShuffled ? "ON" : "OFF",
          action: () => {
            toggleShuffle();
            onClose();
          },
        },
        {
          id: "cmd-fullscreen",
          label: "Open Fullscreen Player",
          subtitle: "Lyrics, Vinyl & Siri Wave",
          keywords: "fullscreen lyrics cinema focus",
          icon: Maximize2,
          badge: "View",
          action: () => {
            onClose();
            window.dispatchEvent(new CustomEvent("open-fullscreen"));
          },
        }
      );
    }

    return cmds;
  }, [
    navigate,
    onClose,
    currentTrack,
    isPlaying,
    isShuffled,
    automixEnabled,
    togglePlay,
    nextTrack,
    previousTrack,
    toggleShuffle,
    setAutomixEnabled,
  ]);

  const matchingCommands = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return allCommands.slice(0, currentTrack ? 7 : 6);
    return allCommands.filter(
      (c) =>
        c.label.toLowerCase().includes(q) ||
        c.subtitle.toLowerCase().includes(q) ||
        c.keywords.toLowerCase().includes(q)
    );
  }, [query, allCommands, currentTrack]);

  const searchLocal = useCallback(async (searchQuery: string) => {
    if (!searchQuery.trim()) {
      setLocalSongs([]);
      setLocalArtists([]);
      return;
    }

    setIsSearchingLocal(true);
    try {
      const { songs } = await songsApi.search(searchQuery, 5);
      const tracks: Track[] = (songs || []).map((song: any) => ({
        id: song._id,
        title: song.title,
        artist: song.artistName,
        artistId: song.artistId,
        coverUrl: song.coverUrl || "",
        audioUrl: song.audioUrl,
        duration: song.duration || 0,
        mood: song.mood,
      }));
      setLocalSongs(tracks);

      const { artists } = await artistsApi.search(searchQuery, 5);
      setLocalArtists(
        artists?.map((a: any) => ({
          id: a._id,
          name: a.name,
          avatar_url: a.avatarUrl,
        })) || []
      );
    } catch (error) {
      console.error("Local search error:", error);
    } finally {
      setIsSearchingLocal(false);
    }
  }, []);

  const searchDiscover = useCallback(async (searchQuery: string) => {
    if (!searchQuery.trim()) {
      setDiscoverSongs([]);
      setDiscoverArtists([]);
      setDiscoverAlbums([]);
      return;
    }

    setIsSearchingDiscover(true);
    try {
      const result = await jiosaavnApi.searchAll(searchQuery);
      setDiscoverSongs(result.songs?.slice(0, 8) || []);
      setDiscoverArtists(result.artists?.slice(0, 4) || []);
      setDiscoverAlbums(
        (result.albums || []).slice(0, 6).map((a: any) => ({
          id: `jiosaavn_album_${a.id}`,
          title: decodeEntities(a.title || a.name),
          artist: decodeEntities(a.primaryArtists || a.artist || "Various Artists"),
          coverUrl: a.image?.[a.image?.length - 1]?.url || a.image?.[1]?.url || "",
          year: a.year,
          songCount: a.songCount,
        }))
      );
    } catch (error) {
      console.error("Discover search error:", error);
    } finally {
      setIsSearchingDiscover(false);
    }
  }, []);

  useEffect(() => {
    setSelectedIndex(0);
    const debounce = setTimeout(() => {
      searchLocal(query);
      searchDiscover(query);
    }, 280);
    return () => clearTimeout(debounce);
  }, [query, searchLocal, searchDiscover]);

  useEffect(() => {
    if (!isOpen) {
      setQuery("");
      setLocalSongs([]);
      setLocalArtists([]);
      setDiscoverSongs([]);
      setDiscoverArtists([]);
      setDiscoverAlbums([]);
      setActiveTab("all");
      setSelectedIndex(0);
    }
  }, [isOpen]);

  const handlePlayLocalSong = (track: Track) => {
    if (query.trim()) saveRecentSearch(query);
    playTrack(track);
    onClose();
  };

  const handlePlayDiscoverSong = (song: JioSaavnTrack) => {
    if (query.trim()) saveRecentSearch(query);
    playTrack(jiosaavnToTrack(song));
    onClose();
  };

  // Flat list of quick keyboard-navigable items (Commands + Songs)
  const keyboardItems = useMemo(() => {
    const items: Array<{ key: string; run: () => void }> = [];
    matchingCommands.forEach((cmd) => items.push({ key: cmd.id, run: cmd.action }));
    if (query.trim()) {
      if (activeTab !== "discover") {
        localSongs.forEach((s) => items.push({ key: `local-${s.id}`, run: () => handlePlayLocalSong(s) }));
      }
      if (activeTab !== "library") {
        discoverSongs.forEach((s) => items.push({ key: `disc-${s.id}`, run: () => handlePlayDiscoverSong(s) }));
      }
    }
    return items;
  }, [matchingCommands, query, activeTab, localSongs, discoverSongs]);

  const handleInputKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (keyboardItems.length === 0) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setSelectedIndex((prev) => (prev + 1) % keyboardItems.length);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setSelectedIndex((prev) => (prev - 1 + keyboardItems.length) % keyboardItems.length);
    } else if (e.key === "Enter") {
      e.preventDefault();
      const target = keyboardItems[selectedIndex];
      if (target) target.run();
    }
  };

  const isSearching = isSearchingLocal || isSearchingDiscover;
  const hasLocalResults = localSongs.length > 0 || localArtists.length > 0;
  const hasDiscoverResults = discoverSongs.length > 0 || discoverArtists.length > 0 || discoverAlbums.length > 0;
  const hasAnyResults = hasLocalResults || hasDiscoverResults;

  const showLibrary = activeTab === "all" || activeTab === "library";
  const showDiscover = activeTab === "all" || activeTab === "discover";

  return (
    <>
      <DialogPrimitive.Root open={isOpen} onOpenChange={(open) => !open && onClose()}>
        <DialogPrimitive.Portal>
          <DialogPrimitive.Overlay className="fixed inset-0 z-[10050] bg-black/75 backdrop-blur-sm data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0" />
          <DialogPrimitive.Content
            className={cn(
              "fixed left-[50%] top-[10%] z-[10050] w-[94vw] max-w-2xl translate-x-[-50%] rounded-2xl",
              "glass-card border border-white/15 bg-background/90 backdrop-blur-2xl shadow-2xl shadow-black/70",
              "overflow-hidden flex flex-col max-h-[80vh] focus:outline-none",
              "data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95"
            )}
          >
            <DialogPrimitive.Title className="sr-only">
              Global Command Search
            </DialogPrimitive.Title>

            {/* Spotlight Command Input */}
            <div className="p-4 border-b border-border/40">
              <div className="relative flex items-center">
                <Search className="absolute left-3.5 w-5 h-5 text-primary/80 pointer-events-none" />
                <Input
                  placeholder="Search songs, artists, albums or type a command (e.g. equalizer, focus, home)..."
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  onKeyDown={handleInputKeyDown}
                  className="pl-11 pr-20 h-12 text-base bg-muted/40 border-border/50 focus:border-primary rounded-xl"
                  autoFocus
                />
                <div className="absolute right-3 flex items-center gap-1.5">
                  {isSearching && <Loader2 className="w-4 h-4 animate-spin text-primary" />}
                  {query ? (
                    <button
                      onClick={() => setQuery("")}
                      className="p-1 rounded-md text-muted-foreground hover:text-foreground hover:bg-muted/60"
                      title="Clear search"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  ) : (
                    <kbd className="hidden sm:inline-flex h-6 px-2 items-center rounded-md border border-border/60 bg-muted/40 text-[11px] font-mono text-muted-foreground">
                      ESC
                    </kbd>
                  )}
                </div>
              </div>

              {/* Filter Tabs */}
              {query.trim() && (
                <div className="flex gap-2 mt-3">
                  {["all", "library", "discover"].map((tab) => (
                    <button
                      key={tab}
                      onClick={() => setActiveTab(tab as typeof activeTab)}
                      className={cn(
                        "px-3 py-1 rounded-full text-xs font-medium transition-all",
                        activeTab === tab
                          ? "bg-primary text-primary-foreground"
                          : "bg-muted/50 text-muted-foreground hover:text-foreground"
                      )}
                    >
                      {tab === "all" ? "All" : tab === "library" ? "Your Library" : "Discover"}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Scrollable Body */}
            <div className="overflow-y-auto px-4 py-3 flex-1 space-y-5">
              {/* Jump Back In (Recently Played inside Search Modal when empty) */}
              {!query.trim() && recentPlayedTracks.length > 0 && (
                <div>
                  <div className="flex items-center justify-between px-1 mb-2">
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                      <Play className="w-3 h-3 text-primary" /> Jump Back In
                    </span>
                    <button
                      onClick={() => {
                        navigate("/library?tab=recent");
                        onClose();
                      }}
                      className="text-[11px] text-muted-foreground hover:text-primary transition-colors"
                    >
                      All History →
                    </button>
                  </div>
                  <div className="flex gap-2.5 overflow-x-auto pb-1 no-scrollbar">
                    {recentPlayedTracks.map((rt) => (
                      <button
                        key={rt.id}
                        onClick={() => {
                          playTrack(rt);
                          onClose();
                        }}
                        className="group flex items-center gap-2.5 p-2 rounded-xl bg-muted/40 hover:bg-muted/80 border border-border/50 hover:border-primary/40 transition-all min-w-[185px] max-w-[185px] text-left flex-shrink-0"
                      >
                        <div className="relative w-10 h-10 rounded-lg overflow-hidden flex-shrink-0">
                          <img src={rt.coverUrl} alt={rt.title} className="w-full h-full object-cover" />
                          <div className="absolute inset-0 bg-black/45 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity">
                            <Play className="w-4 h-4 text-white fill-white ml-0.5" />
                          </div>
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="text-xs font-semibold truncate group-hover:text-primary transition-colors">
                            {rt.title}
                          </p>
                          <p className="text-[11px] text-muted-foreground truncate">{rt.artist}</p>
                        </div>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Recent Searches (when empty) */}
              {!query.trim() && recentSearches.length > 0 && (
                <div>
                  <div className="flex items-center justify-between px-1 mb-2">
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                      <Clock className="w-3.5 h-3.5" /> Recent Searches
                    </span>
                    <button
                      onClick={clearRecentSearches}
                      className="text-[11px] text-muted-foreground hover:text-foreground flex items-center gap-1 transition-colors"
                    >
                      <Trash2 className="w-3 h-3" /> Clear
                    </button>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {recentSearches.map((term) => (
                      <button
                        key={term}
                        onClick={() => setQuery(term)}
                        className="px-3 py-1 rounded-full text-xs bg-muted/50 hover:bg-primary/15 border border-border/50 hover:border-primary/40 text-foreground/85 transition-all"
                      >
                        {term}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Quick Commands */}
              {matchingCommands.length > 0 && (
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground px-1 mb-2">
                    {query.trim() ? "Matching Commands" : "Quick Actions & Navigation"}
                  </p>
                  <div className="space-y-1">
                    {matchingCommands.map((cmd, idx) => {
                      const Icon = cmd.icon;
                      const isSelected = keyboardItems[selectedIndex]?.key === cmd.id;
                      return (
                        <button
                          key={cmd.id}
                          onClick={cmd.action}
                          onMouseEnter={() => setSelectedIndex(idx)}
                          className={cn(
                            "w-full flex items-center justify-between gap-3 px-3 py-2 rounded-xl transition-all text-left",
                            isSelected
                              ? "bg-primary/15 border border-primary/40 text-foreground"
                              : "hover:bg-muted/50 border border-transparent text-foreground/90"
                          )}
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <div className={cn(
                              "w-8 h-8 rounded-lg flex items-center justify-center flex-shrink-0",
                              isSelected ? "bg-primary text-primary-foreground" : "bg-muted/60 text-muted-foreground"
                            )}>
                              <Icon className="w-4 h-4" />
                            </div>
                            <div className="min-w-0">
                              <p className="text-sm font-medium truncate">{cmd.label}</p>
                              <p className="text-xs text-muted-foreground truncate">{cmd.subtitle}</p>
                            </div>
                          </div>
                          {cmd.badge && (
                            <span className="text-[10px] font-semibold uppercase tracking-wider px-2 py-0.5 rounded-full bg-muted/70 text-muted-foreground flex-shrink-0">
                              {cmd.badge}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Search Results */}
              {query.trim() && (
                <>
                  {isSearching && !hasAnyResults ? (
                    <div className="flex items-center justify-center py-8">
                      <Loader2 className="w-7 h-7 animate-spin text-primary" />
                    </div>
                  ) : (
                    <>
                      {/* Library Section */}
                      {showLibrary && hasLocalResults && (
                        <div>
                          <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-2.5 flex items-center gap-1.5 px-1">
                            <Music className="w-3.5 h-3.5 text-primary" /> Your Library
                          </h3>

                          {localArtists.length > 0 && (
                            <div className="mb-3 space-y-1">
                              {localArtists.map((artist) => (
                                <Link
                                  key={artist.id}
                                  to={`/artist/${artist.id}`}
                                  onClick={onClose}
                                  className="flex items-center gap-3 p-2 rounded-xl hover:bg-muted/50 transition-colors group"
                                >
                                  <div className="w-9 h-9 rounded-full bg-gradient-to-br from-primary to-accent flex items-center justify-center overflow-hidden">
                                    {artist.avatar_url ? (
                                      <img src={artist.avatar_url} alt={artist.name} className="w-full h-full object-cover" />
                                    ) : (
                                      <User className="w-4 h-4 text-primary-foreground" />
                                    )}
                                  </div>
                                  <div>
                                    <p className="text-sm font-medium group-hover:text-primary transition-colors">{artist.name}</p>
                                    <p className="text-xs text-muted-foreground">Artist</p>
                                  </div>
                                </Link>
                              ))}
                            </div>
                          )}

                          {localSongs.length > 0 && (
                            <div className="space-y-1">
                              {localSongs.map((song) => {
                                const isSelected = keyboardItems[selectedIndex]?.key === `local-${song.id}`;
                                return (
                                  <div
                                    key={song.id}
                                    className={cn(
                                      "flex items-center gap-3 p-2 rounded-xl transition-colors w-full text-left group",
                                      isSelected ? "bg-primary/15 border border-primary/40" : "hover:bg-muted/50 border border-transparent"
                                    )}
                                  >
                                    <button
                                      onClick={() => handlePlayLocalSong(song)}
                                      className="relative w-10 h-10 rounded-lg overflow-hidden flex-shrink-0"
                                    >
                                      <img src={song.coverUrl} alt={song.title} className="w-full h-full object-cover" />
                                      <div className="absolute inset-0 bg-black/40 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity">
                                        <Play className="w-4 h-4 text-white" />
                                      </div>
                                    </button>
                                    <button
                                      onClick={() => handlePlayLocalSong(song)}
                                      className="flex-1 min-w-0 text-left"
                                    >
                                      <p className="text-sm font-medium truncate group-hover:text-primary transition-colors">{song.title}</p>
                                      <p className="text-xs text-muted-foreground truncate">{song.artist}</p>
                                    </button>
                                    <button
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        toggleFavorite(song.id, song);
                                      }}
                                      className="p-1.5 rounded-full hover:bg-muted transition-colors flex-shrink-0"
                                      title={isFavorite(song.id) ? "Remove from favorites" : "Add to favorites"}
                                    >
                                      <Heart className={cn(
                                        "w-4 h-4 transition-colors",
                                        isFavorite(song.id) ? "fill-red-500 text-red-500" : "text-muted-foreground hover:text-red-400"
                                      )} />
                                    </button>
                                    <button
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        setPlaylistSong({
                                          id: song.id,
                                          title: song.title,
                                          trackData: {
                                            title: song.title,
                                            artist: song.artist,
                                            artistId: song.artistId,
                                            coverUrl: song.coverUrl,
                                            audioUrl: song.audioUrl,
                                            duration: song.duration,
                                          },
                                        });
                                      }}
                                      className="p-1.5 rounded-full hover:bg-muted transition-colors flex-shrink-0"
                                      title="Add to playlist"
                                    >
                                      <ListPlus className="w-4 h-4 text-muted-foreground hover:text-primary transition-colors" />
                                    </button>
                                  </div>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      )}

                      {/* Discover Section */}
                      {showDiscover && hasDiscoverResults && (
                        <div>
                          <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-2.5 flex items-center gap-1.5 px-1">
                            <Globe className="w-3.5 h-3.5 text-accent" /> Discover
                          </h3>

                          {discoverAlbums.length > 0 && (
                            <div className="mb-3">
                              <p className="text-[11px] text-muted-foreground mb-1.5 px-1 flex items-center gap-1">
                                <Disc className="w-3 h-3" /> Albums
                              </p>
                              <div className="flex gap-2.5 overflow-x-auto pb-2 no-scrollbar">
                                {discoverAlbums.map((album) => (
                                  <Link
                                    key={album.id}
                                    to={`/album/${encodeURIComponent(album.id)}`}
                                    onClick={onClose}
                                    className="flex flex-col gap-1.5 p-2 rounded-xl hover:bg-muted/50 transition-colors group min-w-[96px] max-w-[96px]"
                                  >
                                    <div className="w-20 h-20 rounded-lg bg-muted overflow-hidden flex-shrink-0 relative">
                                      {album.coverUrl ? (
                                        <img src={album.coverUrl} alt={album.title} className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300" />
                                      ) : (
                                        <Disc className="w-8 h-8 text-muted-foreground absolute inset-0 m-auto" />
                                      )}
                                    </div>
                                    <div className="min-w-0">
                                      <p className="text-xs font-semibold truncate group-hover:text-primary transition-colors">{album.title}</p>
                                      <p className="text-[11px] text-muted-foreground truncate">{album.artist}</p>
                                    </div>
                                  </Link>
                                ))}
                              </div>
                            </div>
                          )}

                          {discoverArtists.length > 0 && (
                            <div className="mb-3">
                              <p className="text-[11px] text-muted-foreground mb-1.5 px-1">Artists</p>
                              <div className="flex gap-2.5 overflow-x-auto pb-2">
                                {discoverArtists.map((artist) => (
                                  <Link
                                    key={artist.id}
                                    to={`/artist/${artist.id}`}
                                    state={{ preloadedArtist: artist }}
                                    onClick={onClose}
                                    className="flex flex-col items-center gap-1.5 p-2 rounded-xl hover:bg-muted/50 transition-colors group min-w-[78px]"
                                  >
                                    <div className="w-12 h-12 rounded-full bg-gradient-to-br from-accent to-primary flex items-center justify-center overflow-hidden">
                                      {artist.avatarUrl ? (
                                        <img src={artist.avatarUrl} alt={artist.name} className="w-full h-full object-cover" />
                                      ) : (
                                        <User className="w-5 h-5 text-primary-foreground" />
                                      )}
                                    </div>
                                    <p className="text-xs font-medium text-center truncate max-w-[76px] group-hover:text-primary transition-colors">
                                      {decodeEntities(artist.name)}
                                    </p>
                                  </Link>
                                ))}
                              </div>
                            </div>
                          )}

                          {discoverSongs.length > 0 && (
                            <div>
                              <p className="text-[11px] text-muted-foreground mb-1.5 px-1">Songs</p>
                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                                {discoverSongs.map((song) => {
                                  const isSelected = keyboardItems[selectedIndex]?.key === `disc-${song.id}`;
                                  return (
                                    <div
                                      key={song.id}
                                      className={cn(
                                        "flex items-center gap-2.5 p-2 rounded-xl transition-colors w-full text-left group",
                                        isSelected ? "bg-primary/15 border border-primary/40" : "hover:bg-muted/50 border border-transparent"
                                      )}
                                    >
                                      <button
                                        onClick={() => handlePlayDiscoverSong(song)}
                                        className="relative w-11 h-11 rounded-lg overflow-hidden flex-shrink-0"
                                      >
                                        <img src={song.coverUrl} alt={song.title} className="w-full h-full object-cover" />
                                        <div className="absolute inset-0 bg-black/40 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity">
                                          <Play className="w-4 h-4 text-white" />
                                        </div>
                                      </button>
                                      <button
                                        onClick={() => handlePlayDiscoverSong(song)}
                                        className="flex-1 min-w-0 text-left"
                                      >
                                        <p className="font-medium truncate group-hover:text-primary transition-colors text-sm">
                                          {decodeEntities(song.title)}
                                        </p>
                                        <p className="text-xs text-muted-foreground truncate">
                                          {decodeEntities(song.artist)}
                                        </p>
                                      </button>
                                      <div className="flex items-center gap-0.5 flex-shrink-0">
                                        <button
                                          onClick={(e) => {
                                            e.stopPropagation();
                                            toggleFavorite(song.id, jiosaavnToTrack(song));
                                          }}
                                          className="p-1.5 rounded-full hover:bg-muted transition-colors"
                                          title={isFavorite(song.id) ? "Remove from favorites" : "Add to favorites"}
                                        >
                                          <Heart className={cn(
                                            "w-3.5 h-3.5 transition-colors",
                                            isFavorite(song.id) ? "fill-red-500 text-red-500" : "text-muted-foreground hover:text-red-400"
                                          )} />
                                        </button>
                                        <button
                                          onClick={(e) => {
                                            e.stopPropagation();
                                            setPlaylistSong({
                                              id: song.id,
                                              title: decodeEntities(song.title),
                                              trackData: jiosaavnToTrack(song),
                                            });
                                          }}
                                          className="p-1.5 rounded-full hover:bg-muted transition-colors"
                                          title="Add to playlist"
                                        >
                                          <ListPlus className="w-3.5 h-3.5 text-muted-foreground hover:text-primary transition-colors" />
                                        </button>
                                      </div>
                                    </div>
                                  );
                                })}
                              </div>
                            </div>
                          )}
                        </div>
                      )}

                      {!hasAnyResults && matchingCommands.length === 0 && !isSearching && (
                        <div className="text-center py-8 text-muted-foreground text-sm">
                          No songs, artists, or commands found for "{query}"
                        </div>
                      )}
                    </>
                  )}
                </>
              )}
            </div>

            {/* Spotlight Keyboard Shortcut Footer */}
            <div className="px-4 py-2.5 border-t border-border/40 bg-muted/20 flex items-center justify-between text-[11px] text-muted-foreground">
              <div className="flex items-center gap-3">
                <span className="flex items-center gap-1">
                  <kbd className="px-1.5 py-0.5 rounded bg-muted/60 border border-border/50 font-mono text-[10px]">↑↓</kbd>
                  Navigate
                </span>
                <span className="flex items-center gap-1">
                  <kbd className="px-1.5 py-0.5 rounded bg-muted/60 border border-border/50 font-mono text-[10px] inline-flex items-center">
                    <CornerDownLeft className="w-2.5 h-2.5" />
                  </kbd>
                  Select / Play
                </span>
              </div>
              <span className="flex items-center gap-1">
                <kbd className="px-1.5 py-0.5 rounded bg-muted/60 border border-border/50 font-mono text-[10px]">Ctrl K</kbd>
                to toggle
              </span>
            </div>
          </DialogPrimitive.Content>
        </DialogPrimitive.Portal>
      </DialogPrimitive.Root>

      {/* Add to Playlist Modal */}
      {playlistSong && (
        <AddToPlaylistModal
          isOpen={!!playlistSong}
          onClose={() => setPlaylistSong(null)}
          songId={playlistSong.id}
          songTitle={playlistSong.title}
          trackData={playlistSong.trackData}
        />
      )}
    </>
  );
}
