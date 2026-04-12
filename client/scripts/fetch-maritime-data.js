import { writeFile, mkdir } from 'fs/promises';
import fetch from 'node-fetch';

const MR = 'https://geo.vliz.be/geoserver/MarineRegions/ows';

// 🎯 Your bounds
const BOUNDS = {
    west: 22.077,
    south: -14.429,
    east: 130.429,
    north: 51.093,
};

// 🔧 Control chunk size (smaller = safer)
const STEP_LNG = 0.5;   // degrees
const STEP_LAT = 0.5;

const layers = [
    { name: 'eez', type: 'MarineRegions:eez' },
    { name: 'tw', type: 'MarineRegions:eez_12nm' },
    { name: 'cz', type: 'MarineRegions:eez_24nm' },
    { name: 'imbl', type: 'MarineRegions:worldmaritimeboundaries' },
];

// ─────────────────────────────────────────────
// Generate grid tiles
// ─────────────────────────────────────────────
function generateTiles() {
    const tiles = [];

    for (let lng = BOUNDS.west; lng < BOUNDS.east; lng += STEP_LNG) {
        for (let lat = BOUNDS.south; lat < BOUNDS.north; lat += STEP_LAT) {
            tiles.push({
                west: lng,
                south: lat,
                east: Math.min(lng + STEP_LNG, BOUNDS.east),
                north: Math.min(lat + STEP_LAT, BOUNDS.north),
            });
        }
    }

    return tiles;
}

// ─────────────────────────────────────────────
// Fetch single tile
// ─────────────────────────────────────────────
async function fetchTile(typeName, tile) {
    const bbox = `${tile.west},${tile.south},${tile.east},${tile.north},EPSG:4326`;

    const qs = new URLSearchParams({
        service: 'WFS',
        version: '1.0.0',
        request: 'GetFeature',
        typeName,
        outputFormat: 'application/json',
        BBOX: bbox,
        maxFeatures: '2000',
    });

    const res = await fetch(`${MR}?${qs}`);

    if (!res.ok) throw new Error(`HTTP ${res.status}`);

    return res.json();
}

// ─────────────────────────────────────────────
// Fetch entire layer via tiles
// ─────────────────────────────────────────────
async function fetchLayerChunked(typeName) {
    const tiles = generateTiles();
    let allFeatures = [];

    for (let i = 0; i < tiles.length; i++) {
        const tile = tiles[i];

        console.log(
            `📦 Tile ${i + 1}/${tiles.length}`,
            `[${tile.west.toFixed(1)}, ${tile.south.toFixed(1)}]`
        );

        try {
            const data = await fetchTile(typeName, tile);

            if (data.features?.length) {
                allFeatures.push(...data.features);
            }
        } catch (err) {
            console.log('⚠️ Skipped tile');
        }

        // 🧠 Prevent rate limiting
        await new Promise(res => setTimeout(res, 500));
    }

    return {
        type: 'FeatureCollection',
        features: allFeatures,
    };
}

// ─────────────────────────────────────────────
// MAIN
// ─────────────────────────────────────────────
async function main() {
    const outDir = './public/data';
    await mkdir(outDir, { recursive: true });

    for (const layer of layers) {
        console.log(`\n🌊 Fetching ${layer.name.toUpperCase()}...\n`);

        const data = await fetchLayerChunked(layer.type);

        await writeFile(
            `${outDir}/${layer.name}.json`,
            JSON.stringify(data)
        );

        console.log(`✅ Saved ${layer.name}.json (${data.features.length} features)\n`);
    }

    console.log('🚀 DONE');
}

main().catch(console.error);
