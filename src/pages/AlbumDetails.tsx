
import { useState, useEffect, useMemo } from "react";
import { useParams, useNavigate, useLocation } from "react-router-dom";
import { usePlayer, Track } from "@/contexts/PlayerContext";
import { useMongoFavorites } from "@/hooks/useMongoFavorites";
import { useMongoAlbumFavorites } from "@/hooks/useMongoAlbumFavorites";
import { Navbar } from "@/components/layout/Navbar";
import { MainLayout } from "@/components/layout/MainLayout";
import { AddToPlaylistModal } from "@/components/playlist/AddToPlaylistModal";
import { AnimatedActionButton } from "@/components/ui/AnimatedActionButton";
import { jiosaavnApi, JioSaavnTrack, cleanCollectionSongs } from "@/lib/jiosaavn";
import { deduplicateSongs, shuffleArray } from "@/lib/musicUtils";
import { motion } from "framer-motion";
import {
    Play,
    Pause,
    Heart,
    Loader2,
    ListPlus,
    ArrowLeft,
    Clock,
    Shuffle,
    Search,
    Disc3,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { AudioVisualizer } from "@/components/effects/AudioVisualizer";
import { toast } from "sonner";

// Helper to convert JioSaavn track to Track
const jiosaavnToTrack = (song: JioSaavnTrack): Track => ({
    id: song.id,
    title: song.title,
    artist: song.artist,
    artistId: song.artistId,
    coverUrl: song.coverUrl,
    audioUrl: song.audioUrl,
    duration: song.duration,
    mood: undefined,
});

// Format duration from seconds to mm:ss
const formatDuration = (seconds: number): string => {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${mins}:${secs.toString().padStart(2, '0')}`;
};

const formatTotalDuration = (tracks: Track[]): string => {
    const totalSecs = tracks.reduce((sum, t) => sum + (t.duration || 0), 0);
    const hours = Math.floor(totalSecs / 3600);
    const mins = Math.floor((totalSecs % 3600) / 60);
    if (hours > 0) return `${hours} hr ${mins} min`;
    return `${mins} min`;
};

export default function AlbumDetails() {
    const { id } = useParams<{ id: string }>();
    const navigate = useNavigate();
    const location = useLocation();
    const preloadedAlbum = (location.state as { preloadedAlbum?: any } | null)?.preloadedAlbum;
    const { currentTrack, isPlaying, playTrack, togglePlay, setQueue, addToQueue } = usePlayer();
    const { isFavorite, toggleFavorite } = useMongoFavorites();
    const { isFavorite: isFavoriteAlbum, toggleFavorite: toggleFavoriteAlbum } = useMongoAlbumFavorites();

    const [album, setAlbum] = useState<any | null>(null);
    const [tracks, setTracks] = useState<Track[]>([]);
    const [trackFilter, setTrackFilter] = useState("");
    const [isLoading, setIsLoading] = useState(true);

    const [showPlaylistModal, setShowPlaylistModal] = useState(false);
    const [selectedTrack, setSelectedTrack] = useState<Track | null>(null);
    const [selectedTrackTitle, setSelectedTrackTitle] = useState<string>("");

    useEffect(() => {
        if (!id) return;
        const decodedId = decodeURIComponent(id);
        setTrackFilter("");

        // Use preloaded album state immediately if navigating from Hot Albums
        if (
            preloadedAlbum &&
            preloadedAlbum.id === decodedId &&
            (preloadedAlbum.tracks?.length > 0 || preloadedAlbum.songs?.length > 0)
        ) {
            setAlbum(preloadedAlbum);
            const readyTracks: Track[] =
                preloadedAlbum.tracks?.length > 0
                    ? preloadedAlbum.tracks
                    : preloadedAlbum.songs.map(jiosaavnToTrack);
            setTracks(readyTracks);
            setIsLoading(false);
            return;
        }

        const loadAlbum = async () => {
            setIsLoading(true);
            try {
                let albumData: any = null;
                let resolvedTracks: Track[] = [];

                if (decodedId === "dhurandhar_special_album") {
                    const dhurandharRes = await jiosaavnApi.searchSongs("Dhurandhar", 1, 25);
                    if (dhurandharRes.songs?.length) {
                        const dhSongs = cleanCollectionSongs(
                            dhurandharRes.songs.filter(
                                (s) =>
                                    s.title.toLowerCase().includes("dhurandhar") ||
                                    s.album?.toLowerCase().includes("dhurandhar")
                            ),
                            25
                        );
                        albumData = {
                            id: "dhurandhar_special_album",
                            title: "Dhurandhar",
                            artist: "Shashwat Sachdev & More",
                            coverUrl: dhSongs[0]?.coverUrl || "",
                            year: dhSongs[0]?.year || "2025",
                            songCount: dhSongs.length,
                            songs: dhSongs,
                            isFeatured: true,
                        };
                        resolvedTracks = dhSongs.map(jiosaavnToTrack);
                    }
                } else if (decodedId.startsWith("featured_")) {
                    let queryName = decodedId.replace("featured_", "");
                    let displayName = queryName.replace(/_/g, " ");

                    if (decodedId.includes(":::")) {
                        const parts = decodedId.replace("featured_", "").split(":::");
                        displayName = parts[0].replace(/_/g, " ");
                        queryName = decodeURIComponent(parts[1]);
                    } else {
                        queryName = queryName.replace(/_/g, " ");
                    }

                    const result = await jiosaavnApi.searchSongs(queryName, 1, 50);
                    if (result.songs?.length) {
                        const uniqueSongs = cleanCollectionSongs(result.songs, 40);
                        const collageCovers = Array.from(
                            new Set(uniqueSongs.map((s) => s.coverUrl).filter(Boolean))
                        ).slice(0, 4);
                        albumData = {
                            id: decodedId,
                            title: displayName,
                            artist: "Curated Hot Collection",
                            coverUrl: uniqueSongs[0]?.coverUrl || "",
                            collageCovers,
                            songCount: uniqueSongs.length,
                            songs: uniqueSongs,
                            isFeatured: true,
                        };
                        resolvedTracks = uniqueSongs.map(jiosaavnToTrack);
                    }
                } else {
                    const realAlbum = await jiosaavnApi.getAlbum(decodedId);
                    albumData = realAlbum;
                    const uniqueSongs = deduplicateSongs(realAlbum.songs || []).slice(0, 40);
                    resolvedTracks = uniqueSongs.map(jiosaavnToTrack);
                }

                if (albumData) {
                    setAlbum(albumData);
                    setTracks(resolvedTracks);
                }
            } catch (error) {
                console.error("Error loading album:", error);
            } finally {
                setIsLoading(false);
            }
        };

        loadAlbum();
    }, [id, preloadedAlbum]);

    const filteredTracks = useMemo(() => {
        const q = trackFilter.trim().toLowerCase();
        if (!q) return tracks;
        return tracks.filter(
            (t) =>
                t.title.toLowerCase().includes(q) ||
                t.artist.toLowerCase().includes(q)
        );
    }, [tracks, trackFilter]);

    const isAlbumActive = useMemo(
        () => !!currentTrack && tracks.some((t) => t.id === currentTrack.id),
        [currentTrack, tracks]
    );

    const playAll = () => {
        if (tracks.length === 0) return;
        if (isAlbumActive) {
            togglePlay();
            return;
        }
        setQueue(tracks);
        playTrack(tracks[0]);
    };

    const shufflePlayAll = () => {
        if (tracks.length === 0) return;
        const shuffled = shuffleArray(tracks);
        setQueue(shuffled);
        playTrack(shuffled[0]);
        toast.success(`Shuffling ${album?.title || "album"}`);
    };

    const queueAllTracks = () => {
        if (tracks.length === 0) return;
        tracks.forEach((t) => addToQueue(t));
        toast.success(`Added ${tracks.length} songs to queue`);
    };

    const handleGoBack = () => {
        const fromTab = (location.state as { fromTab?: string } | null)?.fromTab;
        if (fromTab === "albums") {
            navigate("/home?tab=albums", { state: { tab: "albums" } });
            return;
        }
        if (window.history.length > 1) {
            navigate(-1);
        } else {
            navigate("/home?tab=albums", { state: { tab: "albums" } });
        }
    };

    const openPlaylistModal = (track: Track, trackTitle: string) => {
        setSelectedTrack(track);
        setSelectedTrackTitle(trackTitle);
        setShowPlaylistModal(true);
    };

    if (isLoading) {
        return (
            <div className="min-h-screen flex items-center justify-center bg-background">
                <Loader2 className="w-12 h-12 text-primary animate-spin" />
            </div>
        );
    }

    if (!album) {
        return (
            <div className="min-h-screen flex flex-col items-center justify-center bg-background text-center p-4">
                <h2 className="text-2xl font-bold mb-4">Album not found</h2>
                <Button onClick={() => navigate(-1)} variant="outline">Go Back</Button>
            </div>
        );
    }

    return (
        <MainLayout>
            <div className="min-h-screen pb-32 bg-background relative overflow-hidden">
                {/* Animated background particles */}
                <div className="fixed inset-0 pointer-events-none overflow-hidden">
                    <div className="absolute top-[-10%] left-[-10%] w-[40%] h-[40%] bg-primary/20 rounded-full blur-[120px]" />
                    <div className="absolute bottom-[-10%] right-[-10%] w-[40%] h-[40%] bg-accent/20 rounded-full blur-[120px]" />
                </div>

                <Navbar />

                {/* Header / Hero */}
                <div className="relative pt-24 pb-8 md:pt-28 md:pb-12 px-4 md:px-10">
                    <div className="max-w-7xl mx-auto z-10 relative space-y-6">
                        <Button
                            variant="ghost"
                            size="sm"
                            onClick={handleGoBack}
                            className="rounded-full gap-2 text-muted-foreground hover:text-foreground hover:bg-muted/60 px-3"
                        >
                            <ArrowLeft className="w-4 h-4" />
                            Back
                        </Button>

                        <div className="flex flex-col md:flex-row items-center md:items-end gap-8">
                            {/* Cover Art or 2x2 Collage */}
                            <motion.div
                                initial={{ scale: 0.94, opacity: 0 }}
                                animate={{ scale: 1, opacity: 1 }}
                                className="relative w-52 h-52 md:w-64 md:h-64 rounded-2xl overflow-hidden shadow-2xl flex-shrink-0 border border-white/10 bg-muted"
                            >
                                {album.collageCovers?.length >= 4 ? (
                                    <div className="grid grid-cols-2 grid-rows-2 w-full h-full">
                                        {album.collageCovers.slice(0, 4).map((src: string, idx: number) => (
                                            <img key={idx} src={src} alt="" className="w-full h-full object-cover" />
                                        ))}
                                    </div>
                                ) : album.coverUrl ? (
                                    <img
                                        src={album.coverUrl}
                                        alt={album.title}
                                        className="w-full h-full object-cover"
                                    />
                                ) : (
                                    <div className="w-full h-full flex items-center justify-center">
                                        <Disc3 className="w-16 h-16 text-muted-foreground/40" />
                                    </div>
                                )}
                            </motion.div>

                            {/* Info */}
                            <div className="flex-1 text-center md:text-left space-y-4 min-w-0">
                                <motion.div
                                    initial={{ y: 16, opacity: 0 }}
                                    animate={{ y: 0, opacity: 1 }}
                                    transition={{ delay: 0.08 }}
                                >
                                    <h5 className="text-primary font-semibold tracking-wider text-xs uppercase mb-2">
                                        {album.isFeatured ? "Hot Collection" : "Album"}
                                    </h5>
                                    <h1 className="text-3xl md:text-5xl lg:text-6xl font-bold font-orbitron mb-3 leading-tight break-words">
                                        {album.title}
                                    </h1>
                                    <p className="text-muted-foreground text-sm md:text-base flex flex-wrap items-center justify-center md:justify-start gap-2">
                                        <span className="text-foreground font-medium">{album.artist}</span>
                                        {album.year && (
                                            <>
                                                <span>•</span>
                                                <span>{album.year}</span>
                                            </>
                                        )}
                                        <span>•</span>
                                        <span>{tracks.length} songs</span>
                                        {tracks.length > 0 && (
                                            <>
                                                <span>•</span>
                                                <span>{formatTotalDuration(tracks)}</span>
                                            </>
                                        )}
                                    </p>
                                </motion.div>

                                {/* Actions */}
                                <motion.div
                                    initial={{ y: 16, opacity: 0 }}
                                    animate={{ y: 0, opacity: 1 }}
                                    transition={{ delay: 0.14 }}
                                    className="flex flex-wrap items-center justify-center md:justify-start gap-3"
                                >
                                    <Button
                                        onClick={playAll}
                                        disabled={tracks.length === 0}
                                        className="rounded-full h-12 px-7 text-base bg-primary hover:bg-primary/90 text-primary-foreground shadow-lg hover:scale-105 transition-all"
                                    >
                                        {isAlbumActive && isPlaying ? (
                                            <>
                                                <Pause className="w-5 h-5 mr-2 fill-current" />
                                                Pause
                                            </>
                                        ) : (
                                            <>
                                                <Play className="w-5 h-5 mr-2 fill-current" />
                                                Play All
                                            </>
                                        )}
                                    </Button>

                                    <Button
                                        variant="outline"
                                        onClick={shufflePlayAll}
                                        disabled={tracks.length === 0}
                                        className="rounded-full h-12 px-5 border-muted-foreground/30 hover:border-primary hover:text-primary gap-2"
                                    >
                                        <Shuffle className="w-4 h-4" />
                                        Shuffle
                                    </Button>

                                    <Button
                                        variant="outline"
                                        onClick={queueAllTracks}
                                        disabled={tracks.length === 0}
                                        className="rounded-full h-12 px-5 border-muted-foreground/30 hover:border-primary hover:text-primary gap-2"
                                    >
                                        <ListPlus className="w-4 h-4" />
                                        Queue
                                    </Button>

                                    <Button
                                        variant="outline"
                                        size="icon"
                                        onClick={() => toggleFavoriteAlbum(album.id, {
                                            title: album.title,
                                            artist: album.artist,
                                            coverUrl: album.coverUrl,
                                            songCount: tracks.length
                                        })}
                                        className={`rounded-full h-12 w-12 border-muted-foreground/30 hover:border-primary hover:text-primary ${isFavoriteAlbum(album.id) ? 'text-primary border-primary' : ''}`}
                                        title={isFavoriteAlbum(album.id) ? "Remove album from favorites" : "Favorite album"}
                                    >
                                        <Heart className={`w-5 h-5 ${isFavoriteAlbum(album.id) ? 'fill-current' : ''}`} />
                                    </Button>
                                </motion.div>
                            </div>
                        </div>
                    </div>
                </div>

                {/* Songs List */}
                <div className="max-w-7xl mx-auto px-4 md:px-10 pb-10">
                    {tracks.length > 6 && (
                        <div className="mb-4 flex items-center justify-between gap-4">
                            <div className="relative w-full max-w-xs">
                                <Search className="w-4 h-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
                                <input
                                    type="text"
                                    value={trackFilter}
                                    onChange={(e) => setTrackFilter(e.target.value)}
                                    placeholder="Filter tracks in this album..."
                                    className="w-full pl-9 pr-3 py-2 text-sm rounded-xl bg-muted/40 border border-border/50 focus:outline-none focus:border-primary/60"
                                />
                            </div>
                            <span className="text-xs text-muted-foreground hidden sm:inline">
                                Showing {filteredTracks.length} of {tracks.length}
                            </span>
                        </div>
                    )}

                    {/* Header Row */}
                    <div className="hidden md:flex items-center text-sm text-muted-foreground border-b border-border/50 pb-2 mb-3 px-4 gap-4">
                        <div className="w-8 text-center">#</div>
                        <div className="flex-1">Title</div>
                        <div className="w-16 text-right flex justify-end"><Clock className="w-4 h-4" /></div>
                        <div className="w-20"></div>
                    </div>

                    {filteredTracks.length === 0 ? (
                        <div className="py-12 text-center text-muted-foreground">
                            {tracks.length === 0
                                ? "No playable songs found in this album."
                                : "No tracks match your filter."}
                        </div>
                    ) : (
                        <div className="space-y-1">
                            {filteredTracks.map((track, index) => {
                                const isActive = currentTrack?.id === track.id;

                                return (
                                    <motion.div
                                        key={`${track.id}-${index}`}
                                        initial={{ opacity: 0, y: 8 }}
                                        animate={{ opacity: 1, y: 0 }}
                                        transition={{ delay: Math.min(index * 0.025, 0.35) }}
                                        className={`group flex items-center gap-3 md:gap-4 p-2.5 md:p-3 rounded-xl transition-all cursor-pointer ${isActive
                                            ? 'bg-primary/10 border border-primary/25'
                                            : 'hover:bg-muted/40 border border-transparent'
                                            }`}
                                        onClick={() => {
                                            if (isActive) {
                                                togglePlay();
                                            } else {
                                                setQueue(tracks);
                                                playTrack(track);
                                            }
                                        }}
                                    >
                                        {/* Index / Play Icon */}
                                        <div className="w-8 flex justify-center text-sm text-muted-foreground font-medium group-hover:text-primary flex-shrink-0">
                                            {isActive && isPlaying ? (
                                                <AudioVisualizer isPlaying={true} barCount={4} className="h-4 w-4" />
                                            ) : (
                                                <span className="group-hover:hidden">{index + 1}</span>
                                            )}
                                            <Play
                                                className={`w-4 h-4 hidden ${!(isActive && isPlaying) ? 'group-hover:block' : ''} fill-current`}
                                            />
                                        </div>

                                        {/* Song Thumbnail */}
                                        <div className="w-11 h-11 rounded-lg overflow-hidden bg-muted flex-shrink-0 border border-white/10">
                                            <img
                                                src={track.coverUrl || album.coverUrl}
                                                alt={track.title}
                                                className="w-full h-full object-cover"
                                            />
                                        </div>

                                        {/* Title & Artist */}
                                        <div className="flex-1 min-w-0">
                                            <p className={`font-medium truncate ${isActive ? 'text-primary' : 'text-foreground'}`}>
                                                {track.title}
                                            </p>
                                            {track.artistId ? (
                                                <button
                                                    type="button"
                                                    onClick={(e) => {
                                                        e.stopPropagation();
                                                        navigate(`/artist/${track.artistId}`, {
                                                            state: { preloadedArtist: { id: track.artistId, name: track.artist } },
                                                        });
                                                    }}
                                                    className="text-xs md:text-sm text-muted-foreground hover:text-primary transition-colors truncate block max-w-full text-left"
                                                >
                                                    {track.artist}
                                                </button>
                                            ) : (
                                                <p className="text-xs md:text-sm text-muted-foreground truncate">
                                                    {track.artist}
                                                </p>
                                            )}
                                        </div>

                                        {/* Duration */}
                                        <div className="hidden md:block w-16 text-right text-sm text-muted-foreground font-mono">
                                            {formatDuration(track.duration || 0)}
                                        </div>

                                        {/* Actions */}
                                        <div className="flex items-center gap-1.5" onClick={(e) => e.stopPropagation()}>
                                            <AnimatedActionButton
                                                type="like"
                                                onClick={() => toggleFavorite(track.id, track)}
                                                isActive={isFavorite(track.id)}
                                                title={isFavorite(track.id) ? "Remove from favorites" : "Add to favorites"}
                                                className="hover:bg-background/80"
                                            >
                                                <Heart className={`w-4 h-4 ${isFavorite(track.id) ? 'fill-current' : ''}`} />
                                            </AnimatedActionButton>

                                            <AnimatedActionButton
                                                type="playlist"
                                                onClick={() => openPlaylistModal(track, track.title)}
                                                title="Add to playlist"
                                                className="hover:bg-background/80"
                                            >
                                                <ListPlus className="w-4 h-4" />
                                            </AnimatedActionButton>
                                        </div>
                                    </motion.div>
                                );
                            })}
                        </div>
                    )}
                </div>

                {selectedTrack && (
                    <AddToPlaylistModal
                        isOpen={showPlaylistModal}
                        onClose={() => setShowPlaylistModal(false)}
                        songId={selectedTrack.id}
                        songTitle={selectedTrackTitle}
                        trackData={{
                            title: selectedTrack.title,
                            artist: selectedTrack.artist,
                            artistId: selectedTrack.artistId,
                            coverUrl: selectedTrack.coverUrl,
                            audioUrl: selectedTrack.audioUrl,
                            duration: selectedTrack.duration,
                        }}
                    />
                )}
            </div>
        </MainLayout >
    );
}
