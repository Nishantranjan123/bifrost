// ══════════════════════════════════════════════════════════════════════════════
//  §10  HOVER TOOLTIP
// ══════════════════════════════════════════════════════════════════════════════

import { LAYER_SPECS } from "../constants";
import { allQueryLayerIds } from "./PoiIcons";

export function attachHoverTooltip(map: maplibregl.Map, tooltipEl: HTMLDivElement): () => void {
    let lastHovered = false;
    const onMove = (e: maplibregl.MapMouseEvent) => {
        const px = e.point;
        const queryIds = allQueryLayerIds().filter(id => map.getLayer(id));
        const features = map.queryRenderedFeatures(
            [[px.x - 12, px.y - 12], [px.x + 12, px.y + 12]],
            { layers: queryIds }
        );
        if (!features.length) {
            tooltipEl.style.display = 'none';
            if (lastHovered) { map.getCanvas().style.cursor = ''; lastHovered = false; }
            return;
        }
        // Set pointer cursor when over clickable element
        if (!lastHovered) { map.getCanvas().style.cursor = 'pointer'; lastHovered = true; }
        const f = features[0];
        const srcId = f.source as string;
        const sp = LAYER_SPECS.find(s => s.srcId === srcId);
        const p = (f.properties || {}) as Record<string, string>;
        const name = p['name'] || p['GEONAME'] || p['icao'] || sp?.label || 'Unknown';
        const sub = p['TERRITORY1'] || p['country'] || p['sovereign'] || p['zone'] || '';
        const indiaTag = sub.toLowerCase().includes('india')
            ? `<span style="color:#ff9933;font-size:7px;margin-left:4px">▲ IND</span>` : '';
        tooltipEl.innerHTML = `
            <div style="font-size:7px;letter-spacing:.15em;color:#22ff88;text-transform:uppercase;margin-bottom:1px">
                ${sp?.label || 'Zone'}${indiaTag}
            </div>
            <div style="color:#fff;font-size:10px;font-weight:700">${name}</div>
            ${sub ? `<div style="color:#666;font-size:8.5px">${sub}</div>` : ''}
            <div style="color:#22ff88;font-size:8px;margin-top:3px">
                ${Math.abs(e.lngLat.lat).toFixed(4)}°${e.lngLat.lat >= 0 ? 'N' : 'S'}
                &nbsp;·&nbsp;
                ${Math.abs(e.lngLat.lng).toFixed(4)}°${e.lngLat.lng >= 0 ? 'E' : 'W'}
            </div>`;
        const container = map.getContainer();
        const W = container.clientWidth;
        const left = px.x + 18 > W - 180 ? px.x - 175 : px.x + 18;
        tooltipEl.style.left = `${left}px`;
        tooltipEl.style.top = `${px.y - 10}px`;
        tooltipEl.style.display = 'block';
    };
    const onLeave = () => { tooltipEl.style.display = 'none'; map.getCanvas().style.cursor = ''; lastHovered = false; };
    map.on('mousemove', onMove);
    map.on('mouseout', onLeave);
    return () => { map.off('mousemove', onMove); map.off('mouseout', onLeave); };
}