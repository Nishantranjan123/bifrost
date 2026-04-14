// ══════════════════════════════════════════════════════════════════════════════
//  §24  COORDINATE CONVERTER HUD  (v6 NEW)
//  Click on the cursor coordinate to switch between DD / DMS / MGRS approx.
// ══════════════════════════════════════════════════════════════════════════════

'use client'

import { useState } from "react";
import { toDMS } from "./geo-desy";

type CoordFmt = 'DD' | 'DMS';

export function CoordDisplay({ lat, lng }: { lat: number; lng: number }) {
    const [fmt, setFmt] = useState<CoordFmt>('DD');

    const dd = `${Math.abs(lat).toFixed(5)}°${lat >= 0 ? 'N' : 'S'}  ${Math.abs(lng).toFixed(5)}°${lng >= 0 ? 'E' : 'W'}`;
    const dms = `${toDMS(lat, 'lat')}  ${toDMS(lng, 'lng')}`;
    const display = fmt === 'DD' ? dd : dms;

    return (
        <button
            onClick={() => setFmt(f => f === 'DD' ? 'DMS' : 'DD')}
            title={`Switch to ${fmt === 'DD' ? 'DMS' : 'DD'} format`}
            style={{ cursor: 'pointer', background: 'none', border: 'none', padding: 0, textAlign: 'left', fontFamily: 'inherit' }}>
            <div className="text-zinc-300 tabular-nums" style={{ fontSize: 8.5 }}>{display}</div>
            <div style={{ fontSize: 6.5, color: '#333', marginTop: 1 }}>{fmt} · click to toggle</div>
        </button>
    );
}