import type { FormResult, LeagueCategory, MatchLifecycleStatus } from '../types.ts';

const TEAM_ALIASES: Record<string, string> = {
  'paris saint germain': 'psg',
  'paris sg': 'psg',
  'psg': 'psg',
  'paris fc': 'paris fc',
  'olympique de marseille': 'marseille',
  'olympique marseille': 'marseille',
  'om': 'marseille',
  'olympique lyonnais': 'lyon',
  'olympique lyon': 'lyon',
  'ol': 'lyon',
  'as monaco': 'monaco',
  'monaco': 'monaco',
  'losc lille': 'lille',
  'lille osc': 'lille',
  'lille': 'lille',
  'rc lens': 'lens',
  'racing club de lens': 'lens',
  'lens': 'lens',
  'stade rennais': 'rennes',
  'rennes': 'rennes',
  'ogc nice': 'nice',
  'nice': 'nice',
  'rc strasbourg': 'strasbourg',
  'rc strasbourg alsace': 'strasbourg',
  'strasbourg': 'strasbourg',
  'angers sco': 'angers',
  'angers': 'angers',
  'stade brestois': 'brest',
  'stade brestois 29': 'brest',
  'brest': 'brest',
  'stade de reims': 'reims',
  'reims': 'reims',
  'toulouse fc': 'toulouse',
  'toulouse': 'toulouse',
  'fc nantes': 'nantes',
  'nantes': 'nantes',
  'le havre ac': 'le havre',
  'le havre': 'le havre',
  'aj auxerre': 'auxerre',
  'auxerre': 'auxerre',
  'fc metz': 'metz',
  'metz': 'metz',
  'fc lorient': 'lorient',
  'lorient': 'lorient',
  'manchester united': 'manchester united',
  'man united': 'manchester united',
  'man utd': 'manchester united',
  'manchester city': 'manchester city',
  'man city': 'manchester city',
  'tottenham hotspur': 'tottenham',
  'tottenham': 'tottenham',
  'spurs': 'tottenham',
  'newcastle united': 'newcastle',
  'newcastle': 'newcastle',
  'west ham united': 'west ham',
  'west ham': 'west ham',
  'nottingham forest': 'nottingham forest',
  'nott m forest': 'nottingham forest',
  'wolverhampton wanderers': 'wolves',
  'wolverhampton': 'wolves',
  'wolves': 'wolves',
  'brighton hove albion': 'brighton',
  'brighton and hove albion': 'brighton',
  'brighton': 'brighton',
  'afc bournemouth': 'bournemouth',
  'bournemouth': 'bournemouth',
  'crystal palace': 'crystal palace',
  'aston villa': 'aston villa',
  'leeds united': 'leeds',
  'leeds': 'leeds',
  'bayern munich': 'bayern munich',
  'fc bayern munchen': 'bayern munich',
  'fc bayern munich': 'bayern munich',
  'bayern munchen': 'bayern munich',
  'borussia dortmund': 'dortmund',
  'bvb': 'dortmund',
  'dortmund': 'dortmund',
  'bayer leverkusen': 'leverkusen',
  'bayer 04 leverkusen': 'leverkusen',
  'leverkusen': 'leverkusen',
  'rb leipzig': 'leipzig',
  'leipzig': 'leipzig',
  'eintracht frankfurt': 'frankfurt',
  'frankfurt': 'frankfurt',
  'vfb stuttgart': 'stuttgart',
  'stuttgart': 'stuttgart',
  'sc freiburg': 'freiburg',
  'freiburg': 'freiburg',
  'vfl wolfsburg': 'wolfsburg',
  'wolfsburg': 'wolfsburg',
  'borussia monchengladbach': 'monchengladbach',
  'gladbach': 'monchengladbach',
  'werder bremen': 'werder bremen',
  'sv werder bremen': 'werder bremen',
  'fc augsburg': 'augsburg',
  'augsburg': 'augsburg',
  'union berlin': 'union berlin',
  '1 fc union berlin': 'union berlin',
  'fc union berlin': 'union berlin',
  'fc st pauli': 'st pauli',
  'st pauli': 'st pauli',
  'tsg hoffenheim': 'hoffenheim',
  'tsg 1899 hoffenheim': 'hoffenheim',
  'hoffenheim': 'hoffenheim',
  '1 fsv mainz 05': 'mainz',
  'fsv mainz 05': 'mainz',
  'mainz 05': 'mainz',
  'mainz': 'mainz',
  '1 fc koln': 'koln',
  'fc koln': 'koln',
  'koln': 'koln',
  'cologne': 'koln',
  'hamburger sv': 'hamburg',
  'hsv': 'hamburg',
  'hamburg': 'hamburg',
  'fc schalke 04': 'schalke',
  'schalke 04': 'schalke',
  'schalke': 'schalke',
  '1 fc heidenheim': 'heidenheim',
  '1 fc heidenheim 1846': 'heidenheim',
  'heidenheim': 'heidenheim',
  'fc barcelona': 'barcelona',
  'barcelona': 'barcelona',
  'real madrid': 'real madrid',
  'atletico madrid': 'atletico madrid',
  'club atletico de madrid': 'atletico madrid',
  'atletico de madrid': 'atletico madrid',
  'athletic bilbao': 'athletic club',
  'athletic club': 'athletic club',
  'real sociedad': 'real sociedad',
  'real sociedad de futbol': 'real sociedad',
  'real betis': 'real betis',
  'real betis balompie': 'real betis',
  'betis': 'real betis',
  'racing santander': 'racing santander',
  'racing de santander': 'racing santander',
  'real racing club': 'racing santander',
  'real racing club de santander': 'racing santander',
  'villarreal cf': 'villarreal',
  'villarreal': 'villarreal',
  'sevilla fc': 'sevilla',
  'sevilla': 'sevilla',
  'valencia cf': 'valencia',
  'valencia': 'valencia',
  'celta vigo': 'celta vigo',
  'celta de vigo': 'celta vigo',
  'rc celta de vigo': 'celta vigo',
  'real club celta de vigo': 'celta vigo',
  'deportivo alaves': 'alaves',
  'alaves': 'alaves',
  'rcd espanyol': 'espanyol',
  'rcd espanyol de barcelona': 'espanyol',
  'espanyol de barcelona': 'espanyol',
  'espanyol': 'espanyol',
  'rcd mallorca': 'mallorca',
  'real club deportivo mallorca': 'mallorca',
  'mallorca': 'mallorca',
  'rayo vallecano': 'rayo vallecano',
  'rayo vallecano de madrid': 'rayo vallecano',
  'getafe cf': 'getafe',
  'getafe': 'getafe',
  'ca osasuna': 'osasuna',
  'osasuna': 'osasuna',
  'girona fc': 'girona',
  'girona': 'girona',
  'levante ud': 'levante',
  'levante': 'levante',
  'estac troyes': 'troyes',
  'troyes': 'troyes',
  'le mans fc': 'le mans',
  'le mans': 'le mans',
  'montpellier hsc': 'montpellier',
  'montpellier': 'montpellier',
  'as saint etienne': 'saint etienne',
  'saint etienne': 'saint etienne',
  'st etienne': 'saint etienne',
  'sg dynamo dresden': 'dynamo dresden',
  'dynamo dresden': 'dynamo dresden',
  'fc energie cottbus': 'energie cottbus',
  'energie cottbus': 'energie cottbus',
  'inter milan': 'inter',
  'internazionale': 'inter',
  'fc internazionale milano': 'inter',
  'inter': 'inter',
  'ac milan': 'ac milan',
  'milan': 'ac milan',
  'juventus fc': 'juventus',
  'juventus': 'juventus',
  'ssc napoli': 'napoli',
  'napoli': 'napoli',
  'as roma': 'roma',
  'roma': 'roma',
  'ss lazio': 'lazio',
  'lazio': 'lazio',
  'atalanta bc': 'atalanta',
  'atalanta': 'atalanta',
  'acf fiorentina': 'fiorentina',
  'fiorentina': 'fiorentina',
  'bologna fc': 'bologna',
  'bologna': 'bologna',
  'torino fc': 'torino',
  'torino': 'torino',
  'udinese calcio': 'udinese',
  'udinese': 'udinese',
  'cagliari calcio': 'cagliari',
  'cagliari': 'cagliari',
  'genoa cfc': 'genoa',
  'genoa': 'genoa',
  'parma calcio': 'parma',
  'parma': 'parma',
  'hellas verona': 'verona',
  'verona': 'verona',
  'us lecce': 'lecce',
  'lecce': 'lecce',
  'venezia fc': 'venezia',
  'venezia': 'venezia',
  'como 1907': 'como',
  'como': 'como',
  'sv 07 elversberg': 'elversberg',
  'sv elversberg': 'elversberg',
  '07 elversberg': 'elversberg',
  'elversberg': 'elversberg',
  'sc paderborn 07': 'paderborn',
  'sc paderborn': 'paderborn',
  'paderborn 07': 'paderborn',
  'paderborn': 'paderborn',
};

export function normalizeTeamKey(rawName: string): string {
  const cleaned = rawName
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/&/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

  if (TEAM_ALIASES[cleaned]) {
    return TEAM_ALIASES[cleaned];
  }

  const stripped = cleaned
    .replace(
      /\b(fc|cf|sc|ac|as|rc|rcd|sd|ca|sg|ogc|osc|ssc|ud|cd|sv|tsg|vfl|vfb|fsv|us|ss|afc|bc|cfc|estac|hsc|1|04|05|07|09|96|98|1899|1907|1846|29)\b/g,
      ' '
    )
    .replace(/\s+/g, ' ')
    .trim();

  if (stripped && TEAM_ALIASES[stripped]) {
    return TEAM_ALIASES[stripped];
  }

  // Normalize intermediate connecting particles (e.g. "racing de santander" -> "racing santander")
  // without altering leading articles like "le havre" or "le mans".
  const withoutConnectors = (stripped || cleaned)
    .replace(/(?<=\S)\s+(?:de|del|du|des|da|di)\s+(?=\S)/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (withoutConnectors && TEAM_ALIASES[withoutConnectors]) {
    return TEAM_ALIASES[withoutConnectors];
  }

  return withoutConnectors || stripped || cleaned;
}

export function buildCanonicalMatchId(
  parisDate: string,
  homeTeam: string,
  awayTeam: string
): string {
  const h = normalizeTeamKey(homeTeam).replace(/\s+/g, '-');
  const a = normalizeTeamKey(awayTeam).replace(/\s+/g, '-');
  return `${parisDate}__${h}__vs__${a}`;
}

export function getParisIsoDate(date: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Paris',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
}

export function addDaysToParisDate(offsetDays: number, baseDate: Date = new Date()): string {
  const parisBase = getParisIsoDate(baseDate);
  const utcNoon = new Date(`${parisBase}T12:00:00Z`);
  if (Number.isNaN(utcNoon.getTime())) {
    const fallback = new Date(baseDate.getTime() + offsetDays * 24 * 60 * 60 * 1000);
    return getParisIsoDate(fallback);
  }
  utcNoon.setUTCDate(utcNoon.getUTCDate() + offsetDays);
  return utcNoon.toISOString().slice(0, 10);
}

export function isValidIsoDate(raw: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) return false;
  const parsed = new Date(`${raw}T12:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === raw;
}

export function toParisIsoDateFromUtc(utcIso: string): string {
  const parsed = new Date(utcIso);
  if (Number.isNaN(parsed.getTime())) {
    return getParisIsoDate();
  }
  return getParisIsoDate(parsed);
}

export function formatFrenchDateLabel(isoDate: string): string {
  const parsed = new Date(`${isoDate}T12:00:00Z`);
  if (Number.isNaN(parsed.getTime())) return isoDate;
  const formatted = new Intl.DateTimeFormat('fr-FR', {
    weekday: 'long',
    day: 'numeric',
    month: 'short',
    timeZone: 'Europe/Paris',
  }).format(parsed);
  return formatted.charAt(0).toUpperCase() + formatted.slice(1);
}

export function formatFrenchShortDateLabel(isoDate: string): string {
  const parsed = new Date(`${isoDate}T12:00:00Z`);
  if (Number.isNaN(parsed.getTime())) return isoDate;
  const formatted = new Intl.DateTimeFormat('fr-FR', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    timeZone: 'Europe/Paris',
  }).format(parsed);
  return formatted.charAt(0).toUpperCase() + formatted.slice(1);
}

export function formatParisKickoff(utcIso: string): string {
  const parsed = new Date(utcIso);
  if (Number.isNaN(parsed.getTime())) return '--:--';
  return new Intl.DateTimeFormat('fr-FR', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone: 'Europe/Paris',
  }).format(parsed);
}

export function mapCompetitionToCategory(
  slug: string,
  competitionName: string
): Exclude<LeagueCategory, 'Toutes'> {
  const s = `${slug} ${competitionName}`.toLowerCase();
  if (s.includes('fra.1') || s.includes('ligue 1') || s.includes('fl1')) return 'Ligue 1';
  if (s.includes('eng.1') || s.includes('premier league') || slug.toLowerCase() === 'pl' || /\bpl\b/.test(s)) {
    return 'Premier League';
  }
  if (s.includes('esp.1') || s.includes('la liga') || s.includes('laliga') || s.includes('primera division')) return 'La Liga';
  if (s.includes('ita.1') || s.includes('serie a')) return 'Serie A';
  if (s.includes('ger.1') || s.includes('ger.2') || s.includes('bl1') || s.includes('bl2') || s.includes('bundesliga')) return 'Bundesliga';
  return 'Europe';
}

export function mapCompetitionLabelFrench(slug: string, rawName: string): string {
  const map: Record<string, string> = {
    'fra.1': 'Ligue 1',
    'eng.1': 'Premier League',
    'esp.1': 'La Liga',
    'ita.1': 'Serie A',
    'ger.1': 'Bundesliga',
    'ger.2': '2. Bundesliga',
    'uefa.champions': 'Ligue des Champions UEFA',
    'uefa.europa': 'Ligue Europa UEFA',
    'uefa.europa.conf': 'Ligue Conférence UEFA',
  };
  return map[slug] ?? rawName;
}

export function parseFormString(raw: string | null | undefined): FormResult[] | null {
  if (!raw || typeof raw !== 'string') return null;
  const upper = raw.toUpperCase();
  const cleaned = upper.replace(/[^WDLVN]/g, '').split('');
  if (cleaned.length === 0) return null;
  const isFrenchNotation = (upper.includes('V') || upper.includes('N')) && !upper.includes('W') && !upper.includes('L');
  const mapped: FormResult[] = cleaned.slice(-5).map((ch) => {
    if (ch === 'W' || ch === 'V') return 'V';
    if (ch === 'N') return 'N';
    if (ch === 'L') return 'D';
    // 'D' means Défaite in French notation, Draw (Nul) in English notation
    return isFrenchNotation ? 'D' : 'N';
  });
  return mapped;
}

export function parseEnglishFormString(raw: string | null | undefined): FormResult[] | null {
  if (!raw || typeof raw !== 'string') return null;
  const chars = raw.toUpperCase().replace(/[^WDL]/g, '').split('');
  if (chars.length === 0) return null;
  return chars.slice(-5).map((ch) => {
    if (ch === 'W') return 'V';
    if (ch === 'D') return 'N';
    return 'D';
  });
}

export function statusPriority(status: MatchLifecycleStatus): number {
  switch (status) {
    case 'FINISHED':
      return 4;
    case 'LIVE':
      return 3;
    case 'POSTPONED':
      return 2;
    default:
      return 1;
  }
}

export function isSafePublicHttpsUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') {
      return false;
    }
    if (parsed.username || parsed.password) {
      return false;
    }
    const rawHost = parsed.hostname.toLowerCase();
    const host = rawHost.startsWith('[') && rawHost.endsWith(']') ? rawHost.slice(1, -1) : rawHost;
    if (
      !host ||
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '::1' ||
      host === '::' ||
      host === '0.0.0.0' ||
      host.endsWith('.local') ||
      host.endsWith('.internal') ||
      host.endsWith('.localhost') ||
      host.startsWith('127.') ||
      host.startsWith('10.') ||
      host.startsWith('192.168.') ||
      host.startsWith('169.254.') ||
      host.startsWith('0.') ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(host) ||
      /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./.test(host) ||
      host.startsWith('fc') ||
      host.startsWith('fd') ||
      host.startsWith('fe80:') ||
      host.startsWith('::ffff:') ||
      /^\d+$/.test(host)
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

export function isSafePublicHttpUrl(rawUrl: string): boolean {
  return isSafePublicHttpsUrl(rawUrl);
}

