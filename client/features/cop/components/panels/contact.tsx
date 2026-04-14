// ══════════════════════════════════════════════════════════════════════════════
//  §17  CONTACT TRACKER PANEL
// ══════════════════════════════════════════════════════════════════════════════

import { useCallback, useEffect, useRef, useState } from "react";
import { Contact, ContactType } from "../../types";
import { EMPTY_FC, HUDBOX, RINGS_SRC } from "../../constants";

const CONTACT_COLOR: Record<ContactType, string> = { FRIEND: '#00aaff', NEUTRAL: '#22ff88', UNKNOWN: '#ffd700', HOSTILE: '#ff2244' };
const CONTACT_SYMBOL: Record<ContactType, string> = { FRIEND: '◆', NEUTRAL: '●', UNKNOWN: '▲', HOSTILE: '✖' };
const CONTACT_SRC = 'src-contacts';

export function useContacts(map: maplibregl.Map | null) {
    const [contacts, setContacts] = useState<Contact[]>([
        { id: '1', type: 'UNKNOWN', lat: 15.2, lng: 72.8, name: 'BRAVO-01', mmsi: '419012345', heading: 45, speed: 12, timestamp: Date.now() - 3600000 },
        { id: '2', type: 'HOSTILE', lat: 12.5, lng: 80.2, name: 'TANGO-01', heading: 270, speed: 18, timestamp: Date.now() - 1800000 },
        { id: '3', type: 'FRIEND', lat: 18.0, lng: 83.5, name: 'FOXTROT-02 / INS DELHI', heading: 90, speed: 14, timestamp: Date.now() - 900000 },
        { id: '4', type: 'NEUTRAL', lat: 9.5, lng: 76.2, name: 'KOCHI MV MERCHANT', mmsi: '356789012', heading: 135, speed: 8, timestamp: Date.now() - 7200000 },
    ]);
    const srcReady = useRef(false);

    useEffect(() => {
        if (!map) return;
        const syncToMap = () => {
            if (!map.isStyleLoaded()) return;
            if (srcReady.current && (!map.getSource(RINGS_SRC) || !map.getLayer('lyr-rings-line') || !map.getLayer('lyr-rings-fill') || !map.getLayer('lyr-rings-label'))) {
                srcReady.current = false;
            }
            if (!srcReady.current) {
                map.addSource(CONTACT_SRC, { type: 'geojson', data: EMPTY_FC });
                map.addLayer({ id: 'lyr-contacts-circle', type: 'circle', source: CONTACT_SRC, paint: { 'circle-color': ['match', ['get', 'type'], 'FRIEND', '#00aaff', 'NEUTRAL', '#22ff88', 'UNKNOWN', '#ffd700', 'HOSTILE', '#ff2244', '#888'], 'circle-radius': 8, 'circle-stroke-width': 2, 'circle-stroke-color': ['match', ['get', 'type'], 'FRIEND', '#004488', 'NEUTRAL', '#008844', 'UNKNOWN', '#886600', 'HOSTILE', '#880011', '#000'], 'circle-opacity': 0.92 } });
                map.addLayer({ id: 'lyr-contacts-label', type: 'symbol', source: CONTACT_SRC, layout: { 'text-field': ['get', 'name'], 'text-font': ['Noto Sans Regular'], 'text-size': 9, 'text-anchor': 'left', 'text-offset': [1.2, 0], 'text-optional': true }, paint: { 'text-color': '#ddd', 'text-halo-color': '#000', 'text-halo-width': 1.5 } });
                // Heading indicator (directional triangle)
                map.addLayer({ id: 'lyr-contacts-head', type: 'symbol', source: CONTACT_SRC, layout: { 'icon-image': '', 'text-field': '▲', 'text-font': ['Noto Sans Regular'], 'text-size': 10, 'text-rotate': ['get', 'heading'], 'text-rotation-alignment': 'map', 'text-allow-overlap': true, 'text-anchor': 'center' }, paint: { 'text-color': ['match', ['get', 'type'], 'FRIEND', '#00aaff', 'NEUTRAL', '#22ff88', 'UNKNOWN', '#ffd700', 'HOSTILE', '#ff2244', '#888'], 'text-opacity': 0.7 } });
                srcReady.current = true;
            }
            const fc: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: contacts.map(c => ({ type: 'Feature' as const, geometry: { type: 'Point' as const, coordinates: [c.lng, c.lat] }, properties: { ...c } })) };
            (map.getSource(CONTACT_SRC) as maplibregl.GeoJSONSource)?.setData(fc);
        };
        if (map.isStyleLoaded()) syncToMap(); else map.once('styledata', syncToMap);
    }, [map, contacts]);

    const addContact = useCallback((c: Omit<Contact, 'id' | 'timestamp'>) => { setContacts(prev => [...prev, { ...c, id: crypto.randomUUID(), timestamp: Date.now() }]); }, []);
    const removeContact = useCallback((id: string) => { setContacts(prev => prev.filter(c => c.id !== id)); }, []);
    return { contacts, addContact, removeContact };
}

export function ContactPanel({ contacts, onRemove, onAdd }: { contacts: Contact[]; onRemove: (id: string) => void; onAdd: (c: Omit<Contact, 'id' | 'timestamp'>) => void }) {
    const [open, setOpen] = useState(false);
    const [newType, setNewType] = useState<ContactType>('UNKNOWN');
    const [newName, setNewName] = useState('');
    const [newLat, setNewLat] = useState('');
    const [newLng, setNewLng] = useState('');

    const submit = () => {
        const lat = parseFloat(newLat), lng = parseFloat(newLng);
        if (!newName || isNaN(lat) || isNaN(lng)) return;
        onAdd({ type: newType, lat, lng, name: newName });
        setNewName(''); setNewLat(''); setNewLng('');
    };

    return (
        <div className="z-30 pointer-events-auto" style={{ position: 'relative' }}>
            <button onClick={() => setOpen(o => !o)} style={{ ...HUDBOX, display: 'flex', alignItems: 'center', gap: 5, padding: '4px 10px', cursor: 'pointer', fontFamily: '"Courier New",monospace', fontSize: 8, letterSpacing: '.15em', color: '#00aaff', border: '1px solid rgba(0,170,255,0.3)' }}>
                ◆ CONTACTS ({contacts.length}) {open ? '▲' : '▼'}
            </button>
            {open && (
                <div style={{ ...HUDBOX, position: 'absolute', bottom: '100%', left: 0, marginBottom: 4, width: 300, maxHeight: 340, overflowY: 'auto' }} className="font-mono text-[8.5px]">
                    <div className="px-3 py-2 border-b text-[7px] tracking-widest text-zinc-500 uppercase" style={{ borderColor: 'rgba(255,255,255,0.06)' }}>Contact Manager</div>
                    <div className="px-3 py-2">
                        {contacts.map(c => (
                            <div key={c.id} className="flex items-center gap-2 mb-1.5 pb-1.5 border-b" style={{ borderColor: 'rgba(255,255,255,0.04)' }}>
                                <span style={{ color: CONTACT_COLOR[c.type], fontSize: 12 }}>{CONTACT_SYMBOL[c.type]}</span>
                                <div className="flex-1 min-w-0">
                                    <div className="text-white truncate" style={{ fontSize: 9 }}>{c.name}</div>
                                    <div className="text-zinc-500" style={{ fontSize: 7.5 }}>
                                        {c.lat.toFixed(3)}°N · {c.lng.toFixed(3)}°E
                                        {c.speed ? ` · ${c.speed}kn` : ''}{c.heading != null ? ` · HDG ${c.heading}°` : ''}
                                    </div>
                                </div>
                                <span style={{ color: CONTACT_COLOR[c.type], fontSize: 7, background: `${CONTACT_COLOR[c.type]}18`, border: `1px solid ${CONTACT_COLOR[c.type]}44`, borderRadius: 2, padding: '1px 3px' }}>{c.type}</span>
                                <button onClick={() => onRemove(c.id)} style={{ cursor: 'pointer', color: '#ff4444', background: 'none', border: 'none', fontSize: 10, lineHeight: 1 }}>✕</button>
                            </div>
                        ))}
                    </div>
                    <div className="px-3 pb-2 border-t" style={{ borderColor: 'rgba(255,255,255,0.06)' }}>
                        <div className="text-[7px] tracking-widest text-zinc-600 uppercase mt-2 mb-1.5">Add Contact</div>
                        <div className="flex gap-1 mb-1.5">
                            {(['FRIEND', 'NEUTRAL', 'UNKNOWN', 'HOSTILE'] as ContactType[]).map(t => (
                                <button key={t} onClick={() => setNewType(t)} style={{ cursor: 'pointer', flex: 1, padding: '2px 0', borderRadius: 2, fontFamily: '"Courier New",monospace', fontSize: 7, color: CONTACT_COLOR[t], background: newType === t ? `${CONTACT_COLOR[t]}18` : 'transparent', border: `1px solid ${newType === t ? CONTACT_COLOR[t] + '55' : 'rgba(255,255,255,0.07)'}` }}>{t[0]}</button>
                            ))}
                        </div>
                        <input value={newName} onChange={e => setNewName(e.target.value)} placeholder="Contact name / callsign" style={{ width: '100%', marginBottom: 4, padding: '3px 6px', fontFamily: '"Courier New",monospace', fontSize: 8.5, background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.12)', borderRadius: 3, color: '#fff' }} />
                        <div className="flex gap-1 mb-1.5">
                            <input value={newLat} onChange={e => setNewLat(e.target.value)} placeholder="Lat" style={{ flex: 1, padding: '3px 6px', fontFamily: '"Courier New",monospace', fontSize: 8.5, background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.12)', borderRadius: 3, color: '#fff' }} />
                            <input value={newLng} onChange={e => setNewLng(e.target.value)} placeholder="Lng" style={{ flex: 1, padding: '3px 6px', fontFamily: '"Courier New",monospace', fontSize: 8.5, background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.12)', borderRadius: 3, color: '#fff' }} />
                        </div>
                        <button onClick={submit} style={{ cursor: 'pointer', width: '100%', padding: '4px', background: 'rgba(0,170,255,0.12)', border: '1px solid rgba(0,170,255,0.35)', borderRadius: 3, color: '#00aaff', fontFamily: '"Courier New",monospace', fontSize: 8, letterSpacing: '.1em' }}>
                            + PLOT CONTACT
                        </button>
                    </div>
                </div>
            )}
        </div>
    );
}