import { Coordinates, PrayerTimes, CalculationMethod, Madhab } from 'adhan';

export interface PrayerConfig {
  location: { latitude: number; longitude: number; timezone: string; name: string };
  calculation: { method: string; asrMethod: string; highLatitudeRule: string };
  iqama: Record<string, string>;
}

const METHOD_MAP: Record<string, () => any> = {
  'ISNA': CalculationMethod.NorthAmerica,
  'MWL': CalculationMethod.MuslimWorldLeague,
  'Egyptian': CalculationMethod.Egyptian,
  'Karachi': CalculationMethod.Karachi,
  'UmmAlQura': CalculationMethod.UmmAlQura,
};

export function createEngine(config: PrayerConfig) {
  const coords = new Coordinates(config.location.latitude, config.location.longitude);
  const params = (METHOD_MAP[config.calculation.method] || CalculationMethod.NorthAmerica)();
  if (config.calculation.asrMethod === 'Hanafi') params.madhab = Madhab.Hanafi;
  const tz = config.location.timezone;

  const KEYS = ['fajr', 'dhuhr', 'asr', 'maghrib', 'isha'] as const;
  const NAMES: Record<string, string> = {
    fajr: 'Fajr', dhuhr: 'Dhuhr', asr: 'Asr', maghrib: 'Maghrib', isha: 'Isha'
  };

  function fmt(d: Date): string {
    return d.toLocaleTimeString('en-US', {
      hour: 'numeric', minute: '2-digit', hour12: true, timeZone: tz
    });
  }

  function isRelativeVal(val: string): boolean {
    const v = val.trim().toLowerCase();
    return v === 'same' || v === 'adhan' || v.startsWith('+') || /^\d{1,3}$/.test(v);
  }

  function parseIqama(key: string, adhanDate: Date): Date | null {
    const val = config.iqama[key];
    if (!val) return null;
    const trimmed = val.trim().toLowerCase();
    if (trimmed === 'same' || trimmed === 'adhan') {
      return new Date(adhanDate.getTime());
    }
    if (trimmed.startsWith('+')) {
      return new Date(adhanDate.getTime() + parseInt(trimmed.slice(1), 10) * 60000);
    }
    if (/^\d{1,3}$/.test(trimmed)) {
      return new Date(adhanDate.getTime() + parseInt(trimmed, 10) * 60000);
    }
    const m = val.match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/i);
    if (m) {
      let h = parseInt(m[1], 10);
      const min = parseInt(m[2], 10);
      const ap = m[3].toUpperCase();
      if (ap === 'PM' && h !== 12) h += 12;
      if (ap === 'AM' && h === 12) h = 0;
      const d = new Date();
      d.setHours(h, min, 0, 0);
      return d;
    }
    return null;
  }

  function getTimes(now: Date = new Date()) {
    const pt = new PrayerTimes(coords, now, params);
    return KEYS.map(key => {
      const adhan = pt[key];
      const iqama = parseIqama(key, adhan);
      return { key, name: NAMES[key], adhan, iqama: iqama || adhan, isRelative: isRelativeVal(config.iqama[key] || '') };
    });
  }

  function getSunTimes(now: Date = new Date()) {
    const pt = new PrayerTimes(coords, now, params);
    const duha = new Date(pt.sunrise.getTime() + 15 * 60000);
    return { sunrise: pt.sunrise, sunset: pt.sunset, duha };
  }

  function getNext(now: Date = new Date()) {
    const times = getTimes(now);
    return times.find(p => p.iqama > now) || times[0];
  }

  function formatCountdown(target: Date, now: Date = new Date()): string {
    const diff = target.getTime() - now.getTime();
    if (diff < 0) return '';
    const mins = Math.floor(diff / 60000);
    const hrs = Math.floor(mins / 60);
    const rem = mins % 60;
    return hrs > 0 ? `in ${hrs}h ${rem}m` : `in ${mins}m`;
  }

  // Some TV browsers (e.g. Fire TV Silk) lack Islamic month names and print
  // "July 11, 1448 BC", so format from numeric parts and name the month ourselves.
  const HIJRI_MONTHS = [
    'Muharram', 'Safar', "Rabi' al-Awwal", "Rabi' al-Thani", 'Jumada al-Awwal', 'Jumada al-Thani',
    'Rajab', "Sha'ban", 'Ramadan', 'Shawwal', "Dhu al-Qi'dah", 'Dhu al-Hijjah'
  ];

  function civilHijri(now: Date): { day: number; month: number; year: number } {
    const [y, m, d] = new Intl.DateTimeFormat('en-CA', {
      year: 'numeric', month: 'numeric', day: 'numeric', timeZone: tz
    }).format(now).split('-').map(Number);
    const jd = Math.floor((1461 * (y + 4800 + Math.floor((m - 14) / 12))) / 4)
      + Math.floor((367 * (m - 2 - 12 * Math.floor((m - 14) / 12))) / 12)
      - Math.floor((3 * Math.floor((y + 4900 + Math.floor((m - 14) / 12)) / 100)) / 4) + d - 32075;
    const l = jd - 1948440 + 10632;
    const n = Math.floor((l - 1) / 10631);
    const l2 = l - 10631 * n + 354;
    const j = Math.floor((10985 - l2) / 5316) * Math.floor((50 * l2) / 17719)
      + Math.floor(l2 / 5670) * Math.floor((43 * l2) / 15238);
    const l3 = l2 - Math.floor((30 - j) / 15) * Math.floor((17719 * j) / 50)
      - Math.floor(j / 16) * Math.floor((15238 * j) / 43) + 29;
    const month = Math.floor((24 * l3) / 709);
    return { day: l3 - Math.floor((709 * month) / 24), month, year: 30 * n + j - 30 };
  }

  function getHijriDate(now: Date = new Date()): string {
    let day = 0, month = 0, year = 0;
    try {
      const fmtr = new Intl.DateTimeFormat('en-US-u-ca-islamic-umalqura-nu-latn', {
        day: 'numeric', month: 'numeric', year: 'numeric', timeZone: tz
      });
      if (fmtr.resolvedOptions().calendar === 'islamic-umalqura') {
        for (const p of fmtr.formatToParts(now)) {
          if (p.type === 'day') day = parseInt(p.value, 10);
          if (p.type === 'month') month = parseInt(p.value, 10);
          if (p.type === 'year') year = parseInt(p.value, 10);
        }
      }
    } catch { /* fall back below */ }
    if (!(month >= 1 && month <= 12 && day >= 1 && year > 1300 && year < 1700)) {
      try { ({ day, month, year } = civilHijri(now)); } catch { return ''; }
    }
    return `${HIJRI_MONTHS[month - 1]} ${day}, ${year} AH`;
  }

  function getGregorianDate(now: Date = new Date()): string {
    return now.toLocaleDateString('en-US', {
      weekday: 'long', month: 'long', day: 'numeric', year: 'numeric', timeZone: tz
    });
  }

  function getClock(now: Date = new Date()) {
    const full = now.toLocaleTimeString('en-US', {
      hour: 'numeric', minute: '2-digit', second: '2-digit', hour12: true, timeZone: tz
    });
    const hm = now.toLocaleTimeString('en-US', {
      hour: 'numeric', minute: '2-digit', hour12: false, timeZone: tz
    });
    const seconds = String(now.getSeconds()).padStart(2, '0');
    const ampm = now.getHours() >= 12 ? 'PM' : 'AM';
    let hour = now.getHours() % 12;
    if (hour === 0) hour = 12;
    const minute = String(now.getMinutes()).padStart(2, '0');
    const timeOnly = `${hour}:${minute}`;
    return { time: `${timeOnly} ${ampm}`, seconds, full, timeOnly, ampm };
  }

  return { getTimes, getSunTimes, getNext, formatCountdown, getHijriDate, getGregorianDate, getClock, fmt, KEYS, NAMES };
}
