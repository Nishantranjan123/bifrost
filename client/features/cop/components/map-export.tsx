// ══════════════════════════════════════════════════════════════════════════════
//  §25  MAP EXPORT  (v6 NEW)
//  Triggers MapLibre canvas.toBlob() and downloads a PNG screenshot.
// ══════════════════════════════════════════════════════════════════════════════

export function exportMapPNG(map: maplibregl.Map) {
    map.once('render', () => {
        const canvas = map.getCanvas();
        canvas.toBlob(blob => {
            if (!blob) return;
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = `COP_${new Date().toISOString().slice(0, 19).replace(/:/g, '-')}.png`;
            a.click();
            URL.revokeObjectURL(url);
        });
    });
    map.triggerRepaint();
}