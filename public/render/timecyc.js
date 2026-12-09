// Day/night cycle by bands (data/timecyc.json). Pure functions, no three.js, so node tests and the renderer share them.
// getTimecyc(hour, tc) -> { hour, band, zenith, horizon, fog (sRGB bytes), fogNear, fogFar (fraction of draw distance),
//   light (vertex tint multiplier), ambient, sun (0..1), sunInt, sunDir (unit vector, y up, -z north), lamps, windows (0..1), lampsOn, windowsOn }

const lerp = (a, b, t) => a + (b - a) * t;
const mix = (a, b, t) => Array.isArray(a) ? a.map((v, i) => lerp(v, b[i], t)) : lerp(a, b, t);

/** hour wrapped to [0, 24) */
export const wrapHour = h => ((h % 24) + 24) % 24;

/** sun direction: rises in the east (+x), noon to the south (+z), sets in the west; below the horizon it becomes a low moon opposite */
export function sunDirection(h, sunrise = 7.5, sunset = 20.5) {
  const day = h >= sunrise && h <= sunset;
  const t = day ? (h - sunrise) / (sunset - sunrise) : wrapHour(h - sunset) / (24 - (sunset - sunrise));   // 0..1 across the arc
  const a = t * Math.PI, y = Math.sin(a) * (day ? 0.85 : 0.6) + 0.08;   // +0.08: keep the light a bit above the ground at dawn/dusk
  const x = Math.cos(a) * (day ? 1 : -1), z = day ? 0.35 : -0.35, n = Math.hypot(x, y, z);
  return [x / n, y / n, z / n];
}

/** true sun of the place (tc.lat, tc.lon, degrees) on tc.date (default: today) at clock hour h, Spanish civil time: { dir (true, also below the horizon), rise, noon, set (hours) } */
export function solar(h, tc) {
  const D = tc.date || new Date(), Y = D.getUTCFullYear(), day = Math.floor((Date.UTC(Y, D.getUTCMonth(), D.getUTCDate()) - Date.UTC(Y, 0, 1)) / 864e5), g = 2 * Math.PI / 365 * day;
  const lastSunday = m => { const t = new Date(Date.UTC(Y, m + 1, 0)); return t.setUTCDate(t.getUTCDate() - t.getUTCDay()); }, tz = +D >= lastSunday(2) && +D < lastSunday(9) ? 2 : 1;   // summer time
  const eq = 229.18 * (0.000075 + 0.001868 * Math.cos(g) - 0.032077 * Math.sin(g) - 0.014615 * Math.cos(2 * g) - 0.040849 * Math.sin(2 * g));   // NOAA: equation of time (minutes), declination
  const d = 0.006918 - 0.399912 * Math.cos(g) + 0.070257 * Math.sin(g) - 0.006758 * Math.cos(2 * g) + 0.000907 * Math.sin(2 * g) - 0.002697 * Math.cos(3 * g) + 0.00148 * Math.sin(3 * g);
  const L = tc.lat * Math.PI / 180, noon = (720 - 4 * tc.lon - eq) / 60 + tz, half = Math.acos(Math.cos(90.833 * Math.PI / 180) / Math.cos(L) / Math.cos(d) - Math.tan(L) * Math.tan(d)) * 12 / Math.PI, a = (h - noon) * Math.PI / 12;
  return { dir: [-Math.cos(d) * Math.sin(a), Math.sin(L) * Math.sin(d) + Math.cos(L) * Math.cos(d) * Math.cos(a), -(Math.cos(L) * Math.sin(d) - Math.sin(L) * Math.cos(d) * Math.cos(a))], rise: noon - half, noon, set: noon + half };
}

export function getTimecyc(hour, tc) {
  const K = tc.keys, clock = wrapHour(hour), S = tc.lat != null ? solar(clock, tc) : null; let h = clock;
  if (S) {   // the bands follow the true sunrise and sunset
    const P = [[0, 0], [S.rise - 1.3, 5.5], [S.rise, 7.4], [S.noon, 13.2], [S.set, 19.9], [S.set + 1.2, 21], [24, 24]]; let j = 0; while (j < 5 && h >= P[j + 1][0]) j++;
    h = lerp(P[j][1], P[j + 1][1], (h - P[j][0]) / (P[j + 1][0] - P[j][0]));
  }
  let i = 0; while (i < K.length - 2 && h >= K[i + 1].h) i++;
  const a = K[i], b = K[i + 1], t = (h - a.h) / (b.h - a.h), out = { hour: clock, band: a.band };   // a band starts at its key
  for (const k in a) if (k !== 'h' && k !== 'band') out[k] = mix(a[k], b[k], t);
  out.lampsOn = out.lamps > 0.5; out.windowsOn = out.windows > 0.5;
  out.moon = S ? S.dir[1] <= 0 : clock < tc.sunrise || clock > tc.sunset;   // the light is the moon, always full: opposite the sun
  out.sunDir = S ? S.dir.map(v => out.moon ? -v : v) : sunDirection(clock, tc.sunrise, tc.sunset);
  return out;
}

/** CSS colour from sRGB bytes (sky gradients in the UI / loading screen) */
export const css = c => `rgb(${c.map(v => Math.round(v)).join(',')})`;
