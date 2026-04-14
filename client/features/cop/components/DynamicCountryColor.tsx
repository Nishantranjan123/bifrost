// ══════════════════════════════════════════════════════════════════════════════
//  §5b  DYNAMIC COUNTRY COLOR SYSTEM  (v6 NEW)
// ══════════════════════════════════════════════════════════════════════════════

/**
 * Hue slots that do NOT conflict with pre-booked legend/UI colors:
 *   Avoided: ~33° orange, ~51° yellow, ~141° TW-green, ~145° UI-green,
 *            ~185-205° cyan/blue cluster, ~277° purple, ~312° pink, ~349° red
 * Safe zones: lime/chartreuse (65-125°) and cool-blue/indigo (220-265°) and
 *             crimson-rose (325-342°)
 */
const SAFE_COUNTRY_HUES = [
    68, 76, 85, 95, 105, 115, 125,   // lime → yellow-green
    222, 230, 238, 246, 256, 264,     // steel-blue → indigo
    327, 335, 342,                    // rose-crimson (distinct from ODA pink at 312°)
];

/** DJB2 string hash → deterministic bucket */
function djb2Hash(s: string): number {
    let h = 5381;
    for (let i = 0; i < s.length; i++) h = (((h << 5) + h) ^ s.charCodeAt(i)) >>> 0;
    return h;
}

/** HSL → hex color */
function hslHex(hDeg: number, sPct: number, lPct: number): string {
    const s = sPct / 100, l = lPct / 100;
    const k = (n: number) => (n + hDeg / 30) % 12;
    const a = s * Math.min(l, 1 - l);
    const f = (n: number) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
    const hex = (x: number) => Math.round(x * 255).toString(16).padStart(2, '0');
    return `#${hex(f(0))}${hex(f(8))}${hex(f(4))}`;
}

/** Assign a muted but unique hex color to a country string */
function assignCountryColor(territory: string): string {
    if (!territory) return '#1e1208';
    const hue = SAFE_COUNTRY_HUES[djb2Hash(territory.toLowerCase()) % SAFE_COUNTRY_HUES.length];
    return hslHex(hue, 48, 38); // dark-mid saturation – background-safe
}

/**
 * v6: Build a MapLibre `match` expression that gives each foreign territory
 * its own distinct muted color while India gets the layer's vivid accent color.
 * Falls back to flat dark for territories not in the FC.
 */
export function buildForeignColorExpr(
    fc: GeoJSON.FeatureCollection,
    isIndia: maplibregl.ExpressionSpecification,
    indiaColor: string,
): maplibregl.ExpressionSpecification {
    const seen = new Map<string, string>();
    for (const f of fc.features) {
        const p = (f.properties ?? {}) as Record<string, string>;
        const key = (p['TERRITORY1'] ?? p['country'] ?? p['sovereign'] ?? p['ISO_Ter1'] ?? '').toString().trim();
        if (key && !seen.has(key)) seen.set(key, assignCountryColor(key));
    }

    const matchParts: unknown[] = [
        'match',
        ['coalesce', ['get', 'TERRITORY1'], ['get', 'country'], ['get', 'sovereign'], ['get', 'ISO_Ter1'], ''],
    ];
    seen.forEach((color, key) => { matchParts.push(key, color); });
    matchParts.push('#1e1208'); // fallback for unrecognised territories

    if (seen.size === 0) {
        return ['case', isIndia, indiaColor, '#1e1208'] as maplibregl.ExpressionSpecification;
    }

    return ['case', isIndia, indiaColor, matchParts] as unknown as maplibregl.ExpressionSpecification;
}