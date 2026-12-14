// Direct JioSaavn API client - no Supabase edge function proxy
import { deduplicateSongs, isDevotionalContent } from "./musicUtils";

export interface JioSaavnTrack {
  id: string;
  title: string;
  artist: string;
  artistId: string;
  coverUrl: string;
  audioUrl: string;
  duration: number;
  album?: string;
  year?: string;
  language?: string;
  playCount?: string;
  hasLyrics?: boolean;
  tags?: string[];
  isExternal: true;
  source: "jiosaavn";
}

export interface JioSaavnArtist {
  id: string;
  name: string;
  avatarUrl: string;
  followerCount?: string;
  isVerified?: boolean;
  bio?: string;
  isExternal: true;
  source: "jiosaavn";
  topSongs?: JioSaavnTrack[];
}

const API_BASE = "https://jiosaavn-api-two-rust.vercel.app";

interface SongImage {
  quality: string;
  url: string;
}

interface SongDownload {
  quality: string;
  url: string;
}

async function fetchApi<T>(path: string): Promise<T> {
  const response = await fetch(`${API_BASE}${path}`, {
    headers: {
      "Accept": "application/json",
      "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
    },
  });

  if (!response.ok) {
    throw new Error(`API request failed: ${response.status}`);
  }

  return response.json();
}

export function cleanCollectionSongs(songs: JioSaavnTrack[], maxCount = 40): JioSaavnTrack[] {
  const deduped = deduplicateSongs<JioSaavnTrack>(songs);
  const seenTitles = new Set<string>();
  const unique = deduped.filter((song) => {
    const key = song.title
      .toLowerCase()
      .replace(/remix|cover|karaoke|tribute|version|reprise|lofi|acoustic|instrumental|remastered/gi, "")
      .replace(/[^a-z0-9\s]/gi, "")
      .replace(/\s+/g, " ")
      .trim();
    if (!key || seenTitles.has(key)) return false;
    seenTitles.add(key);
    return true;
  });
  return unique.slice(0, maxCount);
}

const summarizeCollectionArtists = (songs: JioSaavnTrack[]): string => {
  const counts = new Map<string, number>();
  for (const s of songs) {
    const name = s.artist?.trim();
    if (!name || name === "Unknown Artist" || name === "Various Artists") continue;
    counts.set(name, (counts.get(name) || 0) + 1);
  }
  const top = Array.from(counts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 2)
    .map(([n]) => n);
  return top.length > 0 ? `${top.join(", ")} & more` : "Various Artists";
};

function decodeHtmlEntities(text?: string): string {
  if (!text) return "";
  return text
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, "&")
    .replace(/&#039;|&#39;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .trim();
}

function getBestImageUrl(images?: SongImage[] | string): string {
  if (!images) return "";
  if (typeof images === "string") {
    return images.replace("150x150", "500x500").replace("50x50", "500x500");
  }
  const url =
    images.find((img) => img.quality === "500x500")?.url ||
    images[images.length - 1]?.url ||
    images[0]?.url ||
    "";
  return url.replace("150x150", "500x500").replace("50x50", "500x500");
}

function formatSong(song: any): JioSaavnTrack {
  const highQualityImage = getBestImageUrl(song.image);

  const highQualityAudio = song.downloadUrl?.find((dl: SongDownload) => dl.quality === "320kbps")?.url
    || song.downloadUrl?.find((dl: SongDownload) => dl.quality === "160kbps")?.url
    || song.downloadUrl?.[song.downloadUrl.length - 1]?.url
    || "";

  // 1. Clean up Artist (Lead Singer only)
  let artistName = "Unknown Artist";
  if (song.primaryArtists) {
    artistName = song.primaryArtists.split(",")[0].trim();
  } else if (song.artists?.primary?.length) {
    artistName = song.artists.primary[0].name;
  } else if (song.artist) {
    artistName = song.artist.split(",")[0].trim();
  } else if (song.singers) {
    artistName = song.singers.split(",")[0].trim();
  }
  artistName = decodeHtmlEntities(artistName) || "Unknown Artist";

  // 2. Clean up Title
  let cleanTitle = decodeHtmlEntities(song.name || song.title || "");

  // Remove content in parentheses, e.g., "(From Movie)" or "(feat. X)" if user wants STRICTLY song name
  // The user said "only the name of the song". 
  // Strategies: 
  // 1. Remove " (From ...)" patterns specifically.
  // 2. Remove anything after " - " if it looks like metadata.

  // Cleaning " - Title Track (From ...)" pattern seen in screenshot
  // We want to keep the "Actual Name" but remove the "(From Movie)" part for a cleaner look
  cleanTitle = cleanTitle.split(" (From")[0].split(" - From")[0].split(" [From")[0];
  cleanTitle = cleanTitle.replace(/\(.*?\)/g, "").replace(/\[.*?\]/g, "").trim();

  // Extra safety: if title becomes empty after cleaning (unlikely), fallback to original
  if (!cleanTitle) cleanTitle = song.name || song.title || "Unknown Track";

  // Optional: Remove " - Title Track" if redundant, but user might want to know it's a title track.
  // Let's stick to removing the movie/album context "From X".

  // 3. Infer Tags (Mood/Genre/Era)
  const tags: string[] = [];
  const lowerTitle = cleanTitle.toLowerCase();

  // Moods (word boundaries prevent false positives like "aram" matching "ram")
  if (/\b(love|ishq|pyar|pyaar|dil|mohabbat|romantic|tum|humnava|aashiqui|sanam)\b/i.test(lowerTitle)) tags.push("Romantic");
  if (/\b(party|dance|club|remix|dj|nach|naach|sharaab|vodka|daaru|groove|beat|thumka)\b/i.test(lowerTitle)) tags.push("Party");
  if (/\b(sad|dard|bewafa|lonely|broken|tadap|judai|tears|heartbreak|khamosh)\b/i.test(lowerTitle)) tags.push("Sad");
  if (/\b(lofi|slowed|reverb|chill|sukoon|acoustic|unplugged|soft|calm)\b/i.test(lowerTitle)) tags.push("Chill");
  if (isDevotionalContent(cleanTitle, artistName)) tags.push("Devotional");

  // Eras
  const yearNum = parseInt(song.year || "0");
  if (yearNum >= 1990 && yearNum < 2000) tags.push("90s");
  if (yearNum >= 2000 && yearNum < 2010) tags.push("00s");
  if (yearNum >= 2025) tags.push("New");

  const artistId = (song.primaryArtistsId?.split(",")[0]
    || song.artists?.primary?.[0]?.id
    || "").toString().trim();

  return {
    id: `jiosaavn_${song.id}`,
    title: cleanTitle.trim(),
    artist: artistName,
    artistId: artistId ? `jiosaavn_artist_${artistId}` : "",
    coverUrl: highQualityImage,
    audioUrl: highQualityAudio,
    duration: song.duration || 0,
    album: decodeHtmlEntities(song.album?.name || (typeof song.album === "string" ? song.album : "")),
    year: song.year || "",
    language: song.language || "",
    playCount: String(song.playCount || 0),
    hasLyrics: song.hasLyrics || false,
    tags: tags, // Add tags to object
    isExternal: true,
    source: "jiosaavn",
  };
}

function formatArtist(artist: any): JioSaavnArtist {
  const highQualityImage = getBestImageUrl(artist.image);

  // Helper to extract bio text safely
  let bioText = "";
  if (Array.isArray(artist.bio)) {
    bioText = artist.bio.map(b => (typeof b === 'string' ? b : (b.text || b.title || ""))).join(" ");
  } else if (typeof artist.bio === 'object' && artist.bio !== null) {
    bioText = artist.bio.text || artist.bio.bio || artist.bio.summary || "";
  } else {
    bioText = artist.bio || "";
  }

  // Clean HTML tags & entities if any
  bioText = decodeHtmlEntities(bioText.replace(/<[^>]*>?/gm, ""));

  // Truncate to short info (e.g., 2 sentences or 150 chars)
  if (bioText.length > 200) {
    bioText = bioText.substring(0, 200) + "...";
  }

  // Fallback if empty or just whitespace
  if (!bioText.trim()) {
    bioText = "One of the most celebrated artists in Indian music.";
  }

  return {
    id: `jiosaavn_artist_${String(artist.id).trim()}`,
    name: decodeHtmlEntities(artist.name || artist.title || "Artist"),
    avatarUrl: highQualityImage,
    followerCount: String(artist.followerCount || artist.fanCount || 0),
    isVerified: artist.isVerified || false,
    bio: bioText,
    isExternal: true,
    source: "jiosaavn",
    topSongs: (artist.topSongs || []).map(formatSong),
  };
}

export const jiosaavnApi = {
  searchSongs: async (query: string, page = 1, limit = 20) => {
    const data = await fetchApi<any>(
      `/api/search/songs?query=${encodeURIComponent(query)}&page=${page}&limit=${limit}`
    );
    if (!data.success) throw new Error(data.message || "Search failed");
    return {
      songs: data.data?.results?.map(formatSong) || [],
      total: data.data?.total || 0,
    };
  },

  searchArtists: async (query: string) => {
    const data = await fetchApi<any>(
      `/api/search/artists?query=${encodeURIComponent(query)}`
    );
    if (!data.success) throw new Error(data.message || "Search failed");
    return {
      artists: data.data?.results?.map((a: any) => ({
        id: `jiosaavn_artist_${String(a.id).trim()}`,
        name: decodeHtmlEntities(a.name || a.title),
        avatarUrl: getBestImageUrl(a.image),
        followerCount: a.followerCount ? String(a.followerCount) : undefined,
        isVerified: a.isVerified || false,
        isExternal: true,
        source: "jiosaavn" as const,
      })) || [],
      total: data.data?.total || 0,
    };
  },

  searchAll: async (query: string) => {
    const data = await fetchApi<any>(
      `/api/search?query=${encodeURIComponent(query)}`
    );
    if (!data.success) throw new Error(data.message || "Search failed");
    return {
      songs: data.data?.songs?.results?.map(formatSong) || [],
      artists: data.data?.artists?.results?.map((a: any) => ({
        id: `jiosaavn_artist_${a.id}`,
        name: a.title || a.name,
        avatarUrl: a.image?.[a.image?.length - 1]?.url || "",
        isExternal: true,
        source: "jiosaavn" as const,
      })) || [],
      albums: data.data?.albums?.results || [],
      playlists: data.data?.playlists?.results || [],
    };
  },

  getSong: async (songId: string) => {
    const cleanId = songId.replace("jiosaavn_", "");
    const data = await fetchApi<any>(`/api/songs/${cleanId}`);
    if (!data.success) throw new Error(data.message || "Song not found");
    const song = data.data?.[0];
    if (!song) throw new Error("Song not found");
    return formatSong(song);
  },

  getSongSuggestions: async (songId: string, limit = 15): Promise<JioSaavnTrack[]> => {
    if (!songId.startsWith("jiosaavn_")) return [];
    const cleanId = songId.replace("jiosaavn_", "").trim();
    if (!cleanId) return [];
    try {
      const data = await fetchApi<any>(`/api/songs/${cleanId}/suggestions?limit=${limit}`);
      if (!data?.success || !Array.isArray(data?.data)) return [];
      return data.data.map(formatSong);
    } catch {
      return [];
    }
  },

  getArtist: async (artistId: string) => {
    const cleanId = decodeURIComponent(artistId).replace("jiosaavn_artist_", "").trim();
    if (!cleanId) throw new Error("Missing artist ID");
    let data: any;
    try {
      data = await fetchApi<any>(`/api/artists/${cleanId}`);
    } catch {
      data = await fetchApi<any>(`/api/artists?id=${encodeURIComponent(cleanId)}`);
    }
    const raw = Array.isArray(data?.data) ? data.data[0] : data?.data;
    if (!data?.success || !raw) throw new Error(data?.message || "Artist not found");
    return formatArtist(raw);
  },

  getArtistSongs: async (artistId: string, page = 1) => {
    const cleanId = decodeURIComponent(artistId).replace("jiosaavn_artist_", "").trim();
    if (!cleanId) return { songs: [], total: 0 };
    const data = await fetchApi<any>(`/api/artists/${cleanId}/songs?page=${page}`);
    if (!data?.success) throw new Error(data?.message || "Failed to get artist songs");
    return {
      songs: data.data?.songs?.map(formatSong) || [],
      total: data.data?.total || 0,
    };
  },

  getAlbum: async (albumId: string) => {
    const cleanId = decodeURIComponent(albumId).replace("jiosaavn_album_", "");
    const data = await fetchApi<any>(`/api/albums?id=${cleanId}`);
    if (!data.success || !data.data) throw new Error(data.message || "Album not found");

    const albumRaw = data.data;
    const rawArtists =
      albumRaw.primaryArtists ||
      albumRaw.artist ||
      albumRaw.artists?.primary?.map((a: any) => a.name).filter(Boolean).join(", ") ||
      "Various Artists";
    const songs = (albumRaw.songs || []).map(formatSong);

    return {
      id: `jiosaavn_album_${albumRaw.id}`,
      title: decodeHtmlEntities(albumRaw.name || albumRaw.title || "Untitled Album"),
      artist: decodeHtmlEntities(rawArtists) || "Various Artists",
      coverUrl: getBestImageUrl(albumRaw.image) || songs[0]?.coverUrl || "",
      year: albumRaw.year ? String(albumRaw.year) : "",
      description: decodeHtmlEntities(albumRaw.description || ""),
      songs,
      songCount: Number(albumRaw.songCount) || songs.length,
    };
  },

  searchAlbums: async (query: string, page = 1, limit = 10) => {
    const data = await fetchApi<any>(
      `/api/search/albums?query=${encodeURIComponent(query)}&page=${page}&limit=${limit}`
    );
    if (!data.success) throw new Error(data.message || "Album search failed");
    const results = data.data?.results || [];
    return {
      albums: results.map((a: any) => {
        const rawArtists =
          a.primaryArtists ||
          a.artist ||
          a.artists?.primary?.map((p: any) => p.name).filter(Boolean).join(", ") ||
          "Various Artists";
        return {
          id: `jiosaavn_album_${a.id}`,
          title: decodeHtmlEntities(a.name || a.title || "Untitled Album"),
          artist: decodeHtmlEntities(rawArtists) || "Various Artists",
          coverUrl: getBestImageUrl(a.image),
          year: a.year ? String(a.year) : "",
          songCount: Number(a.songCount) || 0,
          language: a.language || "",
          isFeatured: false,
        };
      }),
      total: data.data?.total || 0,
    };
  },

  getTrending: async (pageOrLanguage: number | string = 1, limit = 40) => {
    const page = typeof pageOrLanguage === "number" ? pageOrLanguage : 1;
    let songs: JioSaavnTrack[] = [];

    // 1. Try fetching from the specific trending playlist
    try {
      if (page === 1) {
        const data = await fetchApi<any>(`/api/playlists?id=110858205`);
        if (data.success && data.data?.songs) {
          songs = data.data.songs.map(formatSong);
        }
      }
    } catch (e) {
      console.error("Trending playlist fetch failed", e);
    }

    // 2. Always fetch "Top Hindi" or similar to ensure we have volume
    // If playlist gave us < limit, fetch more
    if (songs.length < limit) {
      try {
        const searchRes = await jiosaavnApi.searchSongs("top hindi songs", page, limit);
        if (searchRes.songs) {
          songs = [...songs, ...searchRes.songs];
        }

        // Fetch a bit more variety if still low
        const searchRes2 = await jiosaavnApi.searchSongs("trending bollywood", page, limit);
        if (searchRes2.songs) {
          songs = [...songs, ...searchRes2.songs];
        }
      } catch (e) {
        console.error("Trending fallback search failed", e);
      }
    }

    return {
      songs: deduplicateSongs(songs),
      name: "Trending",
      total: songs.length
    };
  },

  getNewReleases: async (page = 1, limit = 20) => {
    return jiosaavnApi.searchSongs("new hindi songs", page, limit);
  },


  getFeaturedAlbums: async (onProgress?: (albums: any[]) => void) => {
    const albums: any[] = [];
    const seenIds = new Set<string>();
    const seenTitles = new Set<string>();

    const pushUniqueAlbum = (album: any) => {
      if (!album || !album.id || !album.coverUrl) return;
      const normTitle = (album.title || "").toLowerCase().trim();
      if (seenIds.has(album.id) || (normTitle && seenTitles.has(normTitle))) return;
      seenIds.add(album.id);
      if (normTitle) seenTitles.add(normTitle);
      albums.push(album);
    };

    // Wave 1: Real iconic & trending JioSaavn albums (soundtracks + studio albums)
    const realAlbumQueries = [
      "Saiyaara",
      "Aashiqui 2",
      "Yeh Jawaani Hai Deewani",
      "Rockstar",
      "Kabir Singh",
      "Animal",
      "Stree 2",
      "Ae Dil Hai Mushkil",
      "Sita Ramam",
      "Sanam Teri Kasam",
      "Tamasha",
      "Brahmāstra",
      "Laila Majnu",
      "Raanjhanaa",
      "Jawan",
      "Dil Bechara",
      "Rocky Aur Rani Kii Prem Kahaani",
      "Bhool Bhulaiyaa 3",
    ];

    // Curated Multi-Artist Hot Collections (fast, clean, non-redundant)
    const curatedCollections = [
      { name: "Hot Hits Hindi", query: "bollywood hot hits 2024" },
      { name: "Trending Now Hindi", query: "trending now hindi" },
      { name: "90s Evergreen Hits", query: "kumar sanu alka yagnik hits" },
      { name: "All Out Hindi 00s", query: "best of 2000s hindi" },
      { name: "All Out Hindi 10s", query: "all out hindi 2010s" },
      { name: "Punjabi Pop Hits", query: "punjabi top 50 hits" },
      { name: "Lofi Hindi", query: "lofi flip hindi" },
      { name: "Bollywood Dance Music", query: "bollywood dance music" },
      { name: "Desi Hip Hop", query: "desi hip hop divine emiway" },
      { name: "Arijit Singh Favorites", query: "arijit singh best songs" },
      { name: "KK Memorable Songs", query: "kk best songs" },
      { name: "Atif Aslam Hits", query: "atif aslam hits" },
      { name: "A.R. Rahman Magic", query: "ar rahman best songs" },
      { name: "Long Drive", query: "long drive hindi songs" },
      { name: "Gym Workout", query: "hindi workout motivational" },
      { name: "Devotional Hits", query: "best bhakti songs hindi" },
      { name: "Marathi Blockbusters", query: "marathi hit songs sanju rathod" },
      { name: "Tamil Top Hits", query: "tamil top 50 hits" },
      { name: "Telugu Chartbusters", query: "telugu top hits" },
      { name: "Retro Romance", query: "old romantic hindi songs" },
    ];

    const fetchCuratedCollection = async (item: { name: string; query: string }) => {
      try {
        const result = await jiosaavnApi.searchSongs(item.query, 1, 50);
        if (!result.songs?.length) return null;

        const uniqueSongs = cleanCollectionSongs(result.songs, 40);
        if (uniqueSongs.length < 4) return null;

        const safeName = item.name.replace(/\s/g, "_");
        const safeQuery = encodeURIComponent(item.query);
        const collageCovers = Array.from(
          new Set(uniqueSongs.map((s) => s.coverUrl).filter(Boolean))
        ).slice(0, 4);

        return {
          id: `featured_${safeName}:::${safeQuery}`,
          title: item.name,
          artist: summarizeCollectionArtists(uniqueSongs),
          coverUrl: uniqueSongs[0]?.coverUrl || "",
          collageCovers,
          songCount: uniqueSongs.length,
          songs: uniqueSongs,
          isFeatured: true,
        };
      } catch (err) {
        console.error(`Failed to load featured album ${item.name}:`, err);
        return null;
      }
    };

    const fetchRealAlbum = async (query: string) => {
      try {
        const searchRes = await jiosaavnApi.searchAlbums(query, 1, 2);
        const match = searchRes.albums?.[0];
        if (!match) return null;
        const full = await jiosaavnApi.getAlbum(match.id);
        if (!full.songs?.length) return null;
        return {
          ...full,
          isFeatured: false,
          isRealAlbum: true,
        };
      } catch {
        return null;
      }
    };

    // Wave 1: Top 6 Real Albums + Top 6 Curated Collections in parallel (renders fast!)
    const [wave1Real, wave1Curated] = await Promise.all([
      Promise.all(realAlbumQueries.slice(0, 6).map(fetchRealAlbum)),
      Promise.all(curatedCollections.slice(0, 6).map(fetchCuratedCollection)),
    ]);
    wave1Real.forEach(pushUniqueAlbum);
    wave1Curated.forEach(pushUniqueAlbum);
    if (albums.length > 0) {
      onProgress?.([...albums]);
    }

    // Wave 2+: Remaining Real Albums & Curated Collections in fast parallel batches of 6
    for (let i = 6; i < realAlbumQueries.length; i += 6) {
      const batch = await Promise.all(realAlbumQueries.slice(i, i + 6).map(fetchRealAlbum));
      batch.forEach(pushUniqueAlbum);
      if (albums.length > 0) onProgress?.([...albums]);
    }

    for (let i = 6; i < curatedCollections.length; i += 6) {
      const batch = await Promise.all(curatedCollections.slice(i, i + 6).map(fetchCuratedCollection));
      batch.forEach(pushUniqueAlbum);
      if (albums.length > 0) onProgress?.([...albums]);
    }

    return albums;
  },


  getSongsByMood: async (mood: string, page = 1, limit = 20) => {
    // Multiple queries per mood for better coverage
    const moodQueries: Record<string, string[]> = {
      romantic: [
        "romantic hindi songs",
        "love bollywood songs",
        "romantic bollywood hits",
      ],
      sad: [
        "sad hindi songs",
        "heartbreak bollywood songs",
        "dard bhare gaane hindi",
      ],
      party: [
        "party bollywood dance songs",
        "bollywood dance hits",
        "hindi party songs dj",
      ],
      chill: [
        "lofi hindi chill songs",
        "bollywood unplugged acoustic",
        "soft romantic hindi songs",
      ],
      devotional: [
        "bhakti devotional hindi songs",
        "aarti bhajan hindi",
        "devotional songs hindi",
      ],
      workout: [
        "hindi gym workout songs",
        "bollywood motivation songs",
        "high energy hindi songs",
      ],
    };

    const queries = moodQueries[mood.toLowerCase()] || [`${mood} hindi songs`];

    // For page 1, try multiple queries to gather enough songs
    if (page === 1) {
      let allSongs: any[] = [];
      const seenIds = new Set<string>();

      for (const query of queries) {
        if (allSongs.length >= limit) break;
        try {
          const result = await jiosaavnApi.searchSongs(query, 1, limit);
          for (const song of (result.songs || [])) {
            if (!seenIds.has(song.id)) {
              seenIds.add(song.id);
              allSongs.push(song);
            }
          }
        } catch (e) {
          console.error(`Mood query failed: ${query}`, e);
        }
      }

      return { songs: allSongs.slice(0, limit) };
    }

    // For subsequent pages, use the primary query
    return jiosaavnApi.searchSongs(queries[0], page, limit);
  },

  getLyrics: async (songId: string, title?: string, artist?: string) => {
    // Help decode HTML entities (like &quot;) in titles/artists
    const decodeEntities = (str: string) => {
      const entities: Record<string, string> = {
        '&quot;': '"', '&amp;': '&', '&lt;': '<', '&gt;': '>', '&apos;': "'", '&#039;': "'"
      };
      return str.replace(/&[#\w\d]+;/g, (m) => entities[m] || m);
    };

    let searchTitle = decodeEntities(title || "");
    let searchArtist = decodeEntities(artist || "");

    // If we don't have title or artist, we must fetch song details first
    if (!searchTitle || !searchArtist) {
      try {
        const songData = await jiosaavnApi.getSong(songId);
        searchTitle = decodeEntities(songData.title);
        searchArtist = decodeEntities(songData.artist);
      } catch (err) {
        console.error("Failed to fetch song details for lyrics:", err);
        return { lyrics: "", copyright: "" };
      }
    }

    // Prepare artist list for multiple attempts
    const artistList = searchArtist.split(",").map(a => a.trim()).filter(Boolean);
    const cleanTitle = searchTitle.replace(/\(.*?\)/g, "").trim();

    // 1. Try LRCLIB (Primary - for synced lyrics)
    try {
      // Use search API which is often more robust for specific metadata
      const searchRes = await fetch(
        `https://lrclib.net/api/search?artist_name=${encodeURIComponent(artistList[0])}&track_name=${encodeURIComponent(cleanTitle)}`
      );

      if (searchRes.ok) {
        const searchData = await searchRes.json();
        if (searchData && searchData.length > 0) {
          // Find the best match (e.g., preference for synced lyrics)
          const bestMatch = searchData.find((s: any) => s.syncedLyrics) || searchData[0];
          const content = bestMatch.syncedLyrics || bestMatch.plainLyrics;
          if (content) {
            return {
              lyrics: content,
              copyright: "Lyrics provided by LRCLIB",
              isSynced: !!bestMatch.syncedLyrics
            };
          }
        }
      }
    } catch (err) {
      console.error("LRCLIB search failed:", err);
    }

    // 2. Try specific LRCLIB direct get for individual artists in parallel
    const lrclibResults = await Promise.all(
      artistList.map(async (singer) => {
        try {
          const res = await fetch(
            `https://lrclib.net/api/get?artist_name=${encodeURIComponent(singer)}&track_name=${encodeURIComponent(cleanTitle)}`
          );
          if (res.ok) {
            const data = await res.json();
            return data.syncedLyrics || data.plainLyrics ? data : null;
          }
        } catch {
          return null;
        }
        return null;
      })
    );

    const firstValidLrc = lrclibResults.find(r => r !== null);
    if (firstValidLrc) {
      return {
        lyrics: firstValidLrc.syncedLyrics || firstValidLrc.plainLyrics,
        copyright: "Lyrics provided by LRCLIB",
        isSynced: !!firstValidLrc.syncedLyrics
      };
    }

    // 3. LewdHuTao — Musixmatch (best coverage for Bollywood/Hindi)
    try {
      const res = await fetch(
        `https://lyrics.lewdhutao.my.eu.org/v2/musixmatch/lyrics?title=${encodeURIComponent(cleanTitle)}&artist=${encodeURIComponent(artistList[0])}`
      );
      if (res.ok) {
        const data = await res.json();
        if (data?.data?.lyrics) {
          return { lyrics: data.data.lyrics, copyright: "Lyrics by Musixmatch" };
        }
      }
    } catch { /* continue */ }

    // 4. LewdHuTao — YouTube Music lyrics
    try {
      const res = await fetch(
        `https://lyrics.lewdhutao.my.eu.org/v2/youtube/lyrics?title=${encodeURIComponent(cleanTitle)}&artist=${encodeURIComponent(artistList[0])}`
      );
      if (res.ok) {
        const data = await res.json();
        if (data?.data?.lyrics) {
          return { lyrics: data.data.lyrics, copyright: "Lyrics via YouTube Music" };
        }
      }
    } catch { /* continue */ }

    return { lyrics: "", copyright: "" };
  },
};
