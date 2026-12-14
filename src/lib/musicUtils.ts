/**
 * Normalizes a song title by removing common metadata suffixes and cleaning characters.
 */
export function normalizeTitle(title: string): string {
    if (!title) return "";

    return title
        .toLowerCase()
        .replace(/&quot;/g, '"')
        .replace(/&amp;/g, '&')
        .replace(/&#039;/g, "'")
        // Remove content in parentheses like (From "Movie"), (feat. X), (LP Version), etc.
        .replace(/\(feat\..*?\)/g, "")
        .replace(/\(from.*?\)/g, "")
        .replace(/\(lp version.*?\)/g, "")
        .replace(/\(remastered.*?\)/g, "")
        .replace(/\(original.*?\)/g, "")
        .replace(/\(live.*?\)/g, "")
        .replace(/\(.*?\)/g, "") // Catch-all for other parentheses
        // Remove common search suffixes
        .replace(/ - from .*$/g, "")
        .replace(/ - title track.*$/g, "")
        .replace(/ - lp version.*$/g, "")
        .replace(/ - remastered.*$/g, "")
        .replace(/ - original.*$/g, "")
        .replace(/ - live.*$/g, "")
        // Clean up whitespace and special characters
        .replace(/[^\w\s&]/g, "")
        .replace(/\s+/g, " ")
        .trim();
}

/**
 * Normalizes an artist name by taking the first primary artist and cleaning.
 */
export function normalizeArtist(artist: string): string {
    if (!artist) return "";

    // Take first artist if comma-separated
    const firstArtist = artist.split(",")[0].split("&")[0].trim();

    return firstArtist
        .toLowerCase()
        .replace(/[^\w\s]/g, "")
        .replace(/\s+/g, " ")
        .trim();
}

/**
 * Deduplicates a list of songs based on aggressive normalization.
 * Prioritizes the first occurrence in the list.
 */
export function deduplicateSongs<T extends { title: string; artist: string }>(songs: T[]): T[] {
    const seen = new Set<string>();
    const result: T[] = [];

    for (const song of songs) {
        const nTitle = normalizeTitle(song.title);
        if (!nTitle) continue;

        // Use a composite key: Title is primary, first prominent artist is secondary
        // But for "aggressive" mode, we might even just use Title if it's very specific
        // For now, let's keep Artist in the key but use normalizeArtist which is already quite strict
        const nArtist = normalizeArtist(song.artist);
        const key = `${nTitle}|${nArtist}`;

        if (!seen.has(key)) {
            seen.add(key);
            result.push(song);
        }
    }

    return result;
}

/**
 * Detects whether a track is devotional/religious (bhajan, aarti, chalisa, mantra, etc.)
 * using strict word boundaries to avoid false positives like "aram", "vikram", or "hanumankind".
 */
export function isDevotionalContent(title = "", artist = "", album = ""): boolean {
    const text = `${title} ${artist} ${album}`.toLowerCase();
    if (!text.trim() || text.includes("hanumankind")) return false;
    return /\b(bhakti|bhajan|bhajans|aarti|chalisa|mantra|stotra|stuti|shlok|vandana|devotional|kirtan|hanuman|parvati|kailash|bhole|bajrang|shankar|krishna|mahadev|shiv|shiva|ganesh|ganesha|ganpati|bappa|durga|mata|rama|shri\s+ram|sita\s+ram|jai\s+shri|jai\s+mata|sai\s+baba|namah|namo|hare\s+krishna|radhe)\b/i.test(
        text
    );
}

/**
 * Infers a track's primary mood when explicit mood/tag metadata is absent.
 */
export function inferTrackMood(title = "", artist = "", explicitMood?: string, tags?: string[]): string | undefined {
    if (explicitMood) return explicitMood.toLowerCase();
    const matchedTag = tags?.find((t) =>
        ["romantic", "sad", "party", "chill", "devotional", "workout"].includes(t.toLowerCase())
    );
    if (matchedTag) return matchedTag.toLowerCase();

    const text = `${title} ${artist}`.toLowerCase();
    if (isDevotionalContent(title, artist)) return "devotional";
    if (/\b(lofi|slowed|reverb|chill|sukoon|acoustic|unplugged|soft|calm|peace|soothing|sufi|instrumental|rain|midnight)\b/i.test(text)) {
        return "chill";
    }
    if (/\b(sad|dard|bewafa|lonely|broken|tadap|judai|tears|heartbreak|tanha|khamosh)\b/i.test(text)) {
        return "sad";
    }
    if (/\b(party|dance|dj|club|nach|naach|bhangra|disco|thumka|groove)\b/i.test(text)) {
        return "party";
    }
    if (/\b(workout|gym|pump|beast|motivation|dhurandhar|rap)\b/i.test(text)) {
        return "workout";
    }
    if (/\b(love|ishq|pyar|pyaar|dil|mohabbat|romantic|sanam|jaan|humsafar|sajni|raanjhana)\b/i.test(text)) {
        return "romantic";
    }
    return undefined;
}

/**
 * Shuffles an array using the Fisher-Yates algorithm.
 */
export function shuffleArray<T>(array: T[]): T[] {
    const shuffled = [...array];
    for (let i = shuffled.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
    }
    return shuffled;
}
