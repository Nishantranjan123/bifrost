// ══════════════════════════════════════════════════════════════════════════════
//  §11  WGS-84 GEODESY
// ══════════════════════════════════════════════════════════════════════════════

const R_KM = 6371.0088;
const toRad = (d: number) => d * Math.PI / 180;
const toDeg = (r: number) => r * 180 / Math.PI;

export function distKm([a, b]: number[], [c, d]: number[]) {
    const dLat = toRad(d - b), dLng = toRad(c - a);
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(b)) * Math.cos(toRad(d)) * Math.sin(dLng / 2) ** 2;
    return 2 * R_KM * Math.asin(Math.sqrt(h));
}
export function bearing([lng1, lat1]: number[], [lng2, lat2]: number[]) {
    const dL = toRad(lng2 - lng1);
    return (toDeg(Math.atan2(
        Math.sin(dL) * Math.cos(toRad(lat2)),
        Math.cos(toRad(lat1)) * Math.sin(toRad(lat2)) - Math.sin(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.cos(dL),
    )) + 360) % 360;
}
export function destPt([lng1, lat1]: number[], brng: number, dkm: number): [number, number] {
    const d = dkm / R_KM, br = toRad(brng);
    const lat2 = Math.asin(Math.sin(toRad(lat1)) * Math.cos(d) + Math.cos(toRad(lat1)) * Math.sin(d) * Math.cos(br));
    const lng2 = toRad(lng1) + Math.atan2(Math.sin(br) * Math.sin(d) * Math.cos(toRad(lat1)), Math.cos(d) - Math.sin(toRad(lat1)) * Math.sin(lat2));
    return [toDeg(lng2), toDeg(lat2)];
}
export function circlePoly(c: [number, number], rKm: number, n = 64): GeoJSON.Feature {
    const coords: [number, number][] = [];
    for (let i = 0; i <= n; i++) coords.push(destPt(c, i * 360 / n, rKm));
    return {
        type: 'Feature', geometry: { type: 'Polygon', coordinates: [coords] },
        properties: { rKm: rKm.toFixed(2), rNm: (rKm * 0.5399568).toFixed(2) }
    };
}

export function toDMS(val: number, axis: 'lat' | 'lng'): string {
    const dir = axis === 'lat' ? (val >= 0 ? 'N' : 'S') : (val >= 0 ? 'E' : 'W');
    const abs = Math.abs(val);
    const d = Math.floor(abs);
    const mf = (abs - d) * 60;
    const m = Math.floor(mf);
    const s = ((mf - m) * 60).toFixed(2);
    return `${d}° ${m}' ${s}" ${dir}`;
}