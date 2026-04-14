// ══════════════════════════════════════════════════════════════════════════════
//  §28d  RIGHT DETAIL SIDEBAR  (v7 NEW)
//  Slides in when an element is clicked, showing full details
// ══════════════════════════════════════════════════════════════════════════════

export interface SidebarFeature {
    type: 'poi' | 'zone' | 'contact' | 'waypoint' | 'geozone' | 'drawn';
    label: string; name: string; properties: Record<string, string>;
    lngLat?: { lat: number; lng: number };
}

export function DetailSidebar({ feature, onClose }: { feature: SidebarFeature | null; onClose: () => void }) {
    if (!feature) return null;
    const p = feature.properties;
    const rows = Object.entries(p).filter(([k]) => !k.startsWith('_') && k !== 'color' && k !== 'icon');
    return (
        <div className="absolute right-0 top-0 bottom-0 z-40 pointer-events-auto" style={{ width: 280, background: 'rgba(4,10,8,0.97)', borderLeft: '1px solid rgba(34,255,136,0.18)', backdropFilter: 'blur(8px)', display: 'flex', flexDirection: 'column', fontFamily: '"Courier New",monospace' }}>
            {/* Header */}
            <div style={{ padding: '12px 14px 10px', borderBottom: '1px solid rgba(255,255,255,0.06)', display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between' }}>
                <div>
                    <div style={{ fontSize: 7, letterSpacing: '.2em', color: '#22ff88', textTransform: 'uppercase', marginBottom: 3 }}>{feature.label}</div>
                    <div style={{ fontSize: 13, fontWeight: 700, color: '#fff', lineHeight: 1.3 }}>{feature.name}</div>
                </div>
                <button onClick={onClose} style={{ cursor: 'pointer', color: '#555', background: 'none', border: '1px solid rgba(255,255,255,0.1)', borderRadius: 3, padding: '2px 6px', fontFamily: '"Courier New",monospace', fontSize: 11 }}>✕</button>
            </div>
            {/* Coordinates */}
            {feature.lngLat && (
                <div style={{ padding: '8px 14px', borderBottom: '1px solid rgba(255,255,255,0.04)', background: 'rgba(34,255,136,0.04)' }}>
                    <div style={{ fontSize: 7, letterSpacing: '.15em', color: '#22ff88', marginBottom: 2, textTransform: 'uppercase' }}>Position</div>
                    <div style={{ color: '#22ff88', fontSize: 9.5, fontWeight: 700 }}>
                        {Math.abs(feature.lngLat.lat).toFixed(5)}°{feature.lngLat.lat >= 0 ? 'N' : 'S'} &nbsp;·&nbsp; {Math.abs(feature.lngLat.lng).toFixed(5)}°{feature.lngLat.lng >= 0 ? 'E' : 'W'}
                    </div>
                    <div style={{ color: '#333', fontSize: 7.5, marginTop: 1 }}>WGS-84 · Click to copy</div>
                </div>
            )}
            {/* Properties */}
            <div style={{ flex: 1, overflowY: 'auto', padding: '8px 0' }}>
                <div style={{ padding: '4px 14px 6px', fontSize: 7, letterSpacing: '.15em', color: '#444', textTransform: 'uppercase' }}>Properties</div>
                {rows.map(([k, v]) => v ? (
                    <div key={k} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', padding: '4px 14px', borderBottom: '1px solid rgba(255,255,255,0.03)' }}>
                        <span style={{ fontSize: 7.5, color: '#555', textTransform: 'uppercase', letterSpacing: '.08em', flexShrink: 0, marginRight: 10 }}>{k.replace(/_/g, ' ')}</span>
                        <span style={{ fontSize: 8.5, color: '#bbb', textAlign: 'right', wordBreak: 'break-all' }}>{v}</span>
                    </div>
                ) : null)}
            </div>
            {/* Actions */}
            <div style={{ padding: '10px 14px', borderTop: '1px solid rgba(255,255,255,0.06)', display: 'flex', flexDirection: 'column', gap: 5 }}>
                {feature.lngLat && (
                    <button onClick={() => navigator.clipboard.writeText(`${feature.lngLat!.lat.toFixed(6)},${feature.lngLat!.lng.toFixed(6)}`)} style={{ cursor: 'pointer', padding: '4px 8px', background: 'rgba(34,255,136,0.08)', border: '1px solid rgba(34,255,136,0.25)', borderRadius: 3, color: '#22ff88', fontFamily: '"Courier New",monospace', fontSize: 8, letterSpacing: '.1em' }}>
                        📋 COPY COORDINATES
                    </button>
                )}
                <button onClick={onClose} style={{ cursor: 'pointer', padding: '4px 8px', background: 'rgba(255,255,255,0.04)', border: '1px solid rgba(255,255,255,0.1)', borderRadius: 3, color: '#555', fontFamily: '"Courier New",monospace', fontSize: 8, letterSpacing: '.1em' }}>
                    CLOSE PANEL
                </button>
            </div>
        </div>
    );
}