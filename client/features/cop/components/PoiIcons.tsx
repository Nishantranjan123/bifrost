import { LAYER_SPECS, POI_ICON_DRAWS } from "../constants";
import { DrawFn, LayerSpec } from "../types";

function mkIcon(map: maplibregl.Map, name: string, sz: number, col: string, draw: DrawFn) {
    if (map.hasImage(name)) return;
    const canvas = document.createElement('canvas');
    canvas.width = sz; canvas.height = sz;
    const ctx = canvas.getContext('2d')!;
    draw(ctx, sz, col);
    const img = ctx.getImageData(0, 0, sz, sz);
    map.addImage(name, { width: sz, height: sz, data: new Uint8Array(img.data.buffer) });
}

/** Register all POI custom images into MapLibre */
export function registerPOIImages(map: maplibregl.Map) {
    LAYER_SPECS.filter(sp => sp.kind === 'poi').forEach(sp => {
        const drawFn = POI_ICON_DRAWS[sp.srcId];
        if (drawFn) mkIcon(map, `poi-img-${sp.srcId}`, 28, sp.color, drawFn);
    });
    // Drop-pin teardrop image
    if (!map.hasImage('poi-pin')) {
        const SZ = 32;
        const canvas = document.createElement('canvas');
        canvas.width = SZ; canvas.height = SZ;
        const ctx = canvas.getContext('2d')!;
        // Teardrop shape
        ctx.fillStyle = '#ff44cc';
        ctx.beginPath();
        ctx.arc(SZ / 2, SZ * 0.36, SZ * 0.30, Math.PI, 0);
        ctx.bezierCurveTo(SZ * 0.80, SZ * 0.72, SZ * 0.58, SZ * 0.88, SZ / 2, SZ * 0.96);
        ctx.bezierCurveTo(SZ * 0.42, SZ * 0.88, SZ * 0.20, SZ * 0.72, SZ * 0.20, SZ * 0.36);
        ctx.closePath(); ctx.fill();
        // Border
        ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.5; ctx.stroke();
        // Inner white circle
        ctx.fillStyle = '#fff';
        ctx.beginPath(); ctx.arc(SZ / 2, SZ * 0.36, SZ * 0.13, 0, Math.PI * 2); ctx.fill();
        const img = ctx.getImageData(0, 0, SZ, SZ);
        map.addImage('poi-pin', { width: SZ, height: SZ, data: new Uint8Array(img.data.buffer) });
    }
}

export function applyPoiLayer(map: maplibregl.Map, sp: LayerSpec) {
    const layerId = `lyr-${sp.srcId}`;
    const iconId = `lyr-${sp.srcId}-icon`;
    if (map.getLayer(layerId)) return;

    const imgName = `poi-img-${sp.srcId}`;
    const hasCustomIcon = POI_ICON_DRAWS[sp.srcId] && map.hasImage(imgName);

    if (hasCustomIcon) {
        // Custom canvas icon as symbol layer
        map.addLayer({
            id: layerId, type: 'symbol', source: sp.srcId,
            layout: {
                'icon-image': imgName,
                'icon-size': 0.85,
                'icon-allow-overlap': true,
                'icon-anchor': 'center',
            },
        });
    } else {
        // Fallback circle if image not ready
        map.addLayer({
            id: layerId, type: 'circle', source: sp.srcId, paint: {
                'circle-color': sp.color,
                'circle-opacity': 0.90,
                'circle-radius': sp.radius ?? 5,
                'circle-stroke-color': sp.strokeColor ?? '#000',
                'circle-stroke-width': 1.2,
            }
        });
        // Glyph overlay
        if (!map.getLayer(iconId)) {
            map.addLayer({
                id: iconId, type: 'symbol', source: sp.srcId,
                layout: {
                    'text-field': ({ 'src-ports': '⚓', 'src-anch': '⚑', 'src-radar': '◉', 'src-spm': '◎', 'src-plat': '▲', 'src-oiltm': '◆' } as Record<string, string>)[sp.srcId] || '●',
                    'text-font': ['Noto Sans Regular'],
                    'text-size': 10,
                    'text-anchor': 'center',
                    'text-allow-overlap': true,
                },
                paint: { 'text-color': '#000', 'text-opacity': 0.75 }
            });
        }
    }
}

export function allQueryLayerIds(): string[] {
    const ids: string[] = [];
    LAYER_SPECS.forEach(sp => {
        if (sp.kind === 'poi') {
            ids.push(`lyr-${sp.srcId}`);
            // Also include icon sub-layer if it exists (fallback circle+icon path)
            ids.push(`lyr-${sp.srcId}-icon`);
        } else {
            ids.push(`lyr-${sp.srcId}-hit`);
            ids.push(`lyr-${sp.srcId}-line`);
        }
    });
    return ids;
}