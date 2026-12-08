import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const ASSETS_DIR = path.join(ROOT_DIR, 'assets');

const USERNAME = process.env.GITHUB_USERNAME || 'Fernius07';
const TOKEN = process.env.GITHUB_TOKEN || '';
const USER_AGENT = `${USERNAME}-profile-panels`;

const LANG_COLORS = {
  C: '#8f8f8f',
  'C++': '#f34b7d',
  'C#': '#178600',
  JavaScript: '#f1e05a',
  TypeScript: '#4b8cd2',
  Python: '#3572A5',
  Java: '#e39e3b',
  CSS: '#8f57c7',
  HTML: '#e34c26',
  SCSS: '#c6538c',
  Shell: '#89e051',
  Go: '#00ADD8',
  Rust: '#dea584',
  Kotlin: '#A97BFF',
  Swift: '#F05138',
  PHP: '#777BB4',
  Ruby: '#cc342d',
  Dart: '#00B4AB',
  Vue: '#41b883',
  Svelte: '#ff3e00',
  Astro: '#ff5a03',
  TeX: '#3D6117',
  Makefile: '#427819',
  Dockerfile: '#384d54',
  SQL: '#e38c00',
  'Jupyter Notebook': '#DA5B0B',
};

function getLangColor(name, apiColor) {
  return LANG_COLORS[name] || apiColor || '#38bdf8';
}

function escXml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function truncate(str, max) {
  const s = String(str ?? '').trim();
  if (s.length <= max) return s;
  return `${s.slice(0, Math.max(0, max - 1)).trimEnd()}…`;
}

function wrapLines(text, maxChars = 36, maxLines = 2) {
  const clean = String(text ?? '').replace(/\s+/g, ' ').trim();
  if (!clean) return ['No description provided.'];
  const words = clean.split(' ');
  const lines = [];
  let current = '';

  for (let i = 0; i < words.length; i += 1) {
    const word = words[i];
    const candidate = current ? `${current} ${word}` : word;
    if (candidate.length <= maxChars) {
      current = candidate;
    } else if (!current) {
      lines.push(truncate(word, maxChars));
      if (lines.length === maxLines) return lines;
    } else {
      lines.push(current);
      if (lines.length === maxLines) {
        const last = lines[maxLines - 1];
        lines[maxLines - 1] = truncate(`${last} ${word}`, maxChars);
        return lines;
      }
      current = word;
    }
  }
  if (current) lines.push(current);
  if (lines.length > maxLines) {
    const trimmed = lines.slice(0, maxLines);
    trimmed[maxLines - 1] = truncate(trimmed[maxLines - 1], maxChars);
    return trimmed;
  }
  return lines;
}

function relativeTime(isoDate) {
  if (!isoDate) return 'recently';
  const ts = new Date(isoDate).getTime();
  if (Number.isNaN(ts)) return 'recently';
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 3600) {
    const mins = Math.max(1, Math.floor(diffSec / 60));
    return diffSec < 120 ? 'just now' : `${mins}m ago`;
  }
  const hours = Math.floor(diffSec / 3600);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `${days}d ago`;
  const months = Math.floor(days / 30);
  if (months < 12) return `${months}mo ago`;
  const years = Math.floor(days / 365);
  return `${years}y ago`;
}

function buildHeaders(extra = {}) {
  const headers = {
    'User-Agent': USER_AGENT,
    Accept: 'application/vnd.github+json',
    ...extra,
  };
  if (TOKEN) {
    headers.Authorization = `Bearer ${TOKEN}`;
  }
  return headers;
}

async function fetchJson(url, options = {}) {
  const res = await fetch(url, {
    ...options,
    headers: buildHeaders(options.headers),
  });
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new Error(`HTTP ${res.status} for ${url}: ${body.slice(0, 200)}`);
  }
  return res.json();
}

async function fetchText(url) {
  const res = await fetch(url, {
    headers: {
      'User-Agent': USER_AGENT,
      Accept: 'text/html,application/xhtml+xml',
    },
  });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} for ${url}`);
  }
  return res.text();
}

async function fetchAvatarDataUri(avatarUrl) {
  const urlObj = new URL(avatarUrl);
  urlObj.searchParams.set('s', '180');
  const res = await fetch(urlObj.toString(), {
    headers: { 'User-Agent': USER_AGENT },
  });
  if (!res.ok) {
    throw new Error(`Failed to fetch avatar: HTTP ${res.status}`);
  }
  const contentType = res.headers.get('content-type') || 'image/png';
  const buf = Buffer.from(await res.arrayBuffer());
  return `data:${contentType};base64,${buf.toString('base64')}`;
}

function mapGraphQLLevel(levelStr) {
  switch (levelStr) {
    case 'FIRST_QUARTILE':
      return 1;
    case 'SECOND_QUARTILE':
      return 2;
    case 'THIRD_QUARTILE':
      return 3;
    case 'FOURTH_QUARTILE':
      return 4;
    default:
      return 0;
  }
}

async function fetchViaGraphQL(username) {
  const query = `
    query($login: String!) {
      user(login: $login) {
        login
        name
        bio
        avatarUrl(size: 180)
        websiteUrl
        twitterUsername
        socialAccounts(first: 8) {
          nodes {
            provider
            displayName
            url
          }
        }
        followers {
          totalCount
        }
        allPublicRepos: repositories(ownerAffiliations: OWNER, privacy: PUBLIC) {
          totalCount
        }
        allStarsRepos: repositories(first: 100, ownerAffiliations: OWNER, privacy: PUBLIC) {
          nodes {
            stargazerCount
          }
        }
        repositories(
          first: 100
          ownerAffiliations: OWNER
          privacy: PUBLIC
          isFork: false
          orderBy: { field: PUSHED_AT, direction: DESC }
        ) {
          nodes {
            name
            description
            url
            stargazerCount
            pushedAt
            updatedAt
            primaryLanguage {
              name
              color
            }
            languages(first: 10, orderBy: { field: SIZE, direction: DESC }) {
              edges {
                size
                node {
                  name
                  color
                }
              }
            }
          }
        }
        pinnedItems(first: 6, types: REPOSITORY) {
          nodes {
            ... on Repository {
              name
              description
              url
              stargazerCount
              pushedAt
              updatedAt
              primaryLanguage {
                name
                color
              }
              languages(first: 10, orderBy: { field: SIZE, direction: DESC }) {
                edges {
                  size
                  node {
                    name
                    color
                  }
                }
              }
            }
          }
        }
        contributionsCollection {
          contributionCalendar {
            totalContributions
            weeks {
              contributionDays {
                date
                contributionCount
                contributionLevel
              }
            }
          }
        }
      }
    }
  `;

  const payload = await fetchJson('https://api.github.com/graphql', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ query, variables: { login: username } }),
  });

  if (payload.errors?.length) {
    throw new Error(`GraphQL errors: ${JSON.stringify(payload.errors)}`);
  }
  const u = payload.data?.user;
  if (!u) {
    throw new Error(`GraphQL user "${username}" not found`);
  }

  const normalizeRepo = (node) => ({
    name: node.name,
    description: node.description || '',
    url: node.url,
    stars: node.stargazerCount || 0,
    pushedAt: node.pushedAt || node.updatedAt,
    updatedAt: node.updatedAt,
    primaryLanguage: node.primaryLanguage?.name || null,
    primaryColor: node.primaryLanguage?.color || null,
    languages: (node.languages?.edges || []).map((e) => ({
      name: e.node.name,
      color: e.node.color,
      bytes: e.size,
    })),
  });

  const nonForkRepos = (u.repositories?.nodes || [])
    .filter((r) => r.name.toLowerCase() !== username.toLowerCase())
    .map(normalizeRepo);

  const pinned = (u.pinnedItems?.nodes || [])
    .filter((n) => n && n.name)
    .map(normalizeRepo);

  const totalStars = (u.allStarsRepos?.nodes || []).reduce(
    (sum, r) => sum + (r.stargazerCount || 0),
    0,
  );

  const calendar = u.contributionsCollection?.contributionCalendar;
  const weeks = (calendar?.weeks || []).slice(-53).map((w) =>
    (w.contributionDays || []).map((d) => ({
      date: d.date,
      level: mapGraphQLLevel(d.contributionLevel),
    })),
  );

  return {
    login: u.login,
    name: u.name || u.login,
    bio: u.bio || '',
    avatarUrl: u.avatarUrl,
    websiteUrl: u.websiteUrl || '',
    twitterUsername: u.twitterUsername || '',
    socialAccounts: u.socialAccounts?.nodes || [],
    followers: u.followers?.totalCount || 0,
    publicRepos: u.allPublicRepos?.totalCount ?? nonForkRepos.length,
    totalStars,
    totalContributions: calendar?.totalContributions || 0,
    weeks,
    nonForkRepos,
    pinned,
  };
}

function groupDaysIntoWeeks(days) {
  const sorted = [...days].sort((a, b) => a.date.localeCompare(b.date));
  const weeks = [];
  let currentWeek = [];

  for (const day of sorted) {
    const dow = new Date(`${day.date}T00:00:00Z`).getUTCDay();
    if (dow === 0 && currentWeek.length > 0) {
      weeks.push(currentWeek);
      currentWeek = [];
    }
    currentWeek.push(day);
  }
  if (currentWeek.length > 0) {
    weeks.push(currentWeek);
  }
  return weeks.slice(-53);
}

async function fetchViaRestFallback(username) {
  const [user, socialAccounts, repos] = await Promise.all([
    fetchJson(`https://api.github.com/users/${username}`),
    fetchJson(`https://api.github.com/users/${username}/social_accounts`).catch(() => []),
    fetchJson(`https://api.github.com/users/${username}/repos?per_page=100&type=owner&sort=pushed`),
  ]);

  let pinnedNames = [];
  try {
    const profileHtml = await fetchText(`https://github.com/${username}`);
    pinnedNames = [...profileHtml.matchAll(/class="repo"[^>]*>\s*([^<]+?)\s*</g)]
      .map((m) => m[1].trim())
      .filter(Boolean)
      .slice(0, 6);
  } catch (err) {
    console.warn(`Warning: failed to fetch pinned HTML: ${err.message}`);
  }

  let totalContributions = 0;
  let weeks = [];
  try {
    const contribHtml = await fetchText(`https://github.com/users/${username}/contributions`);
    const totalMatch = contribHtml.match(/([\d,]+)\s+contributions?\s+in the last year/i);
    if (totalMatch) {
      totalContributions = Number(totalMatch[1].replace(/,/g, '')) || 0;
    }

    const dayMap = new Map();
    for (const m of contribHtml.matchAll(/data-date="(\d{4}-\d{2}-\d{2})"[^>]*data-level="(\d)"/g)) {
      dayMap.set(m[1], Number(m[2]));
    }
    for (const m of contribHtml.matchAll(/data-level="(\d)"[^>]*data-date="(\d{4}-\d{2}-\d{2})"/g)) {
      if (!dayMap.has(m[2])) dayMap.set(m[2], Number(m[1]));
    }
    const days = [...dayMap.entries()].map(([date, level]) => ({ date, level }));
    weeks = groupDaysIntoWeeks(days);
  } catch (err) {
    console.warn(`Warning: failed to fetch contributions HTML: ${err.message}`);
  }

  const totalStars = repos.reduce((sum, r) => sum + (r.stargazers_count || 0), 0);
  const ownedNonFork = repos.filter(
    (r) => !r.fork && r.name.toLowerCase() !== username.toLowerCase(),
  );

  // Prioritize pinned repos first when fetching per-repo languages
  const pinnedSet = new Set(pinnedNames.map((n) => n.toLowerCase()));
  const prioritized = [
    ...ownedNonFork.filter((r) => pinnedSet.has(r.name.toLowerCase())),
    ...ownedNonFork.filter((r) => !pinnedSet.has(r.name.toLowerCase())),
  ].slice(0, 24);

  const langCache = new Map();
  let rateLimited = false;
  for (const repo of prioritized) {
    if (rateLimited) break;
    try {
      const langObj = await fetchJson(
        `https://api.github.com/repos/${username}/${encodeURIComponent(repo.name)}/languages`,
      );
      langCache.set(repo.name.toLowerCase(), langObj);
    } catch (err) {
      if (err.message.includes('HTTP 403') || err.message.includes('HTTP 429')) {
        rateLimited = true;
        console.warn(`Rate limited while fetching repo languages; using fallback for remaining repos.`);
      }
    }
  }

  const normalizeRestRepo = (r) => {
    const langObj = langCache.get(r.name.toLowerCase());
    let languages = [];
    if (langObj && Object.keys(langObj).length > 0) {
      languages = Object.entries(langObj)
        .map(([name, bytes]) => ({ name, color: null, bytes }))
        .sort((a, b) => b.bytes - a.bytes);
    } else if (r.language) {
      languages = [{ name: r.language, color: null, bytes: Math.max(1000, (r.size || 10) * 100) }];
    }

    return {
      name: r.name,
      description: r.description || '',
      url: r.html_url,
      stars: r.stargazers_count || 0,
      pushedAt: r.pushed_at || r.updated_at,
      updatedAt: r.updated_at,
      primaryLanguage: r.language || (languages[0]?.name ?? null),
      primaryColor: null,
      languages,
    };
  };

  const nonForkRepos = ownedNonFork.map(normalizeRestRepo);
  const byName = new Map(nonForkRepos.map((r) => [r.name.toLowerCase(), r]));
  const pinned = pinnedNames
    .map((n) => byName.get(n.toLowerCase()))
    .filter(Boolean);

  return {
    login: user.login,
    name: user.name || user.login,
    bio: user.bio || '',
    avatarUrl: user.avatar_url,
    websiteUrl: user.blog || '',
    twitterUsername: user.twitter_username || '',
    socialAccounts: Array.isArray(socialAccounts) ? socialAccounts : [],
    followers: user.followers || 0,
    publicRepos: user.public_repos ?? nonForkRepos.length,
    totalStars,
    totalContributions,
    weeks,
    nonForkRepos,
    pinned,
  };
}

async function fetchGitHubData(username) {
  let raw;
  if (TOKEN) {
    try {
      raw = await fetchViaGraphQL(username);
    } catch (err) {
      console.warn(`GraphQL fetch failed, falling back to REST/HTML: ${err.message}`);
      raw = await fetchViaRestFallback(username);
    }
  } else {
    raw = await fetchViaRestFallback(username);
  }

  // Aggregate language bytes across all owned non-fork repos (excluding profile repo)
  const totalsByLang = new Map();
  for (const repo of raw.nonForkRepos) {
    for (const lang of repo.languages) {
      if (!lang.bytes) continue;
      const existing = totalsByLang.get(lang.name) || {
        name: lang.name,
        color: getLangColor(lang.name, lang.color),
        bytes: 0,
      };
      existing.bytes += lang.bytes;
      totalsByLang.set(lang.name, existing);
    }
  }

  const totalBytes = [...totalsByLang.values()].reduce((s, l) => s + l.bytes, 0);
  const topLanguages = [...totalsByLang.values()]
    .sort((a, b) => b.bytes - a.bytes)
    .slice(0, 5)
    .map((l) => ({
      name: l.name,
      color: l.color,
      bytes: l.bytes,
      pct: totalBytes > 0 ? Math.max(1, Math.round((l.bytes / totalBytes) * 100)) : 0,
    }));

  // Use pinned repos, or fall back to top 4 by stars then recent push
  let projects = raw.pinned.slice(0, 6);
  if (projects.length === 0) {
    projects = [...raw.nonForkRepos]
      .sort((a, b) => b.stars - a.stars || String(b.pushedAt).localeCompare(String(a.pushedAt)))
      .slice(0, 4);
  }

  const avatarDataUri = await fetchAvatarDataUri(raw.avatarUrl);

  return {
    ...raw,
    avatarDataUri,
    topLanguages,
    projects,
  };
}

function wrapNeonSvg(id, height, innerContent, ariaLabel, extraDefs = '') {
  const orb0Cy = Math.round(height * 0.18);
  const orb0Ry = Math.round(height * 0.46);
  const orb1Cy = Math.round(height * 0.22);
  const orb1Ry = Math.round(height * 0.42);
  const orb2Cy = Math.round(height * 0.88);
  const orb2Ry = Math.round(height * 0.34);
  const orb3Cy = Math.round(height * 0.78);
  const orb3Ry = Math.round(height * 0.42);

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="860" height="${height}" viewBox="0 0 860 ${height}" role="img" aria-label="${escXml(ariaLabel)}">
  <defs>
    <linearGradient id="${id}-bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#0a0e1a"/>
      <stop offset="54%" stop-color="#0f1629"/>
      <stop offset="100%" stop-color="#0a0e1a"/>
    </linearGradient>
    <radialGradient id="${id}-orb-0" cx="50%" cy="50%" r="50%">
      <stop offset="0%" stop-color="#22d3ee" stop-opacity="0.72"/>
      <stop offset="58%" stop-color="#22d3ee" stop-opacity="0.18"/>
      <stop offset="100%" stop-color="#22d3ee" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="${id}-orb-1" cx="50%" cy="50%" r="50%">
      <stop offset="0%" stop-color="#0ea5e9" stop-opacity="0.5"/>
      <stop offset="58%" stop-color="#0ea5e9" stop-opacity="0.18"/>
      <stop offset="100%" stop-color="#0ea5e9" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="${id}-orb-2" cx="50%" cy="50%" r="50%">
      <stop offset="0%" stop-color="#3b82f6" stop-opacity="0.72"/>
      <stop offset="58%" stop-color="#3b82f6" stop-opacity="0.18"/>
      <stop offset="100%" stop-color="#3b82f6" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="${id}-orb-3" cx="50%" cy="50%" r="50%">
      <stop offset="0%" stop-color="#a855f7" stop-opacity="0.5"/>
      <stop offset="58%" stop-color="#a855f7" stop-opacity="0.18"/>
      <stop offset="100%" stop-color="#a855f7" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="${id}-shine" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0%" stop-color="#38bdf8" stop-opacity="0.2"/>
      <stop offset="44%" stop-color="#0ea5e9" stop-opacity="0.82"/>
      <stop offset="100%" stop-color="#7dd3fc" stop-opacity="0.22"/>
    </linearGradient>
    <linearGradient id="${id}-holo" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#38bdf8"/>
      <stop offset="18%" stop-color="#0a0e1a"/>
      <stop offset="38%" stop-color="#0ea5e9"/>
      <stop offset="58%" stop-color="#7dd3fc"/>
      <stop offset="78%" stop-color="#0a0e1a"/>
      <stop offset="100%" stop-color="#38bdf8"/>
      <animateTransform attributeName="gradientTransform" type="rotate" from="0 0.5 0.5" to="360 0.5 0.5" dur="8s" repeatCount="indefinite"/>
    </linearGradient>${extraDefs}
  </defs>
  <style>
    #${id} .aura-orb-a { animation: ${id}-float-a 9s ease-in-out infinite; }
    #${id} .aura-orb-b { animation: ${id}-float-b 11s ease-in-out infinite 1.1s; }
    #${id} .aura-orb-c { animation: ${id}-float-c 13s ease-in-out infinite 0.6s; }
    #${id} .aura-ring { animation: ${id}-ring 8s ease-in-out infinite; }
    #${id} .aura-ring-b { animation: ${id}-ring 10s ease-in-out infinite 1.6s; }
    #${id} .aura-chip { animation: ${id}-chip 650ms ease-out both; }
    #${id} .aura-cursor { animation: ${id}-cursor 1.1s step-end infinite; }
    #${id} .aura-bar { animation: ${id}-bar 1.15s ease-out both; transform-box: fill-box; transform-origin: left; }
    @keyframes ${id}-float-a { 0%,100% { transform: translate(0,0); opacity: .58; } 50% { transform: translate(28px,-20px); opacity: .86; } }
    @keyframes ${id}-float-b { 0%,100% { transform: translate(0,0); opacity: .42; } 50% { transform: translate(-24px,18px); opacity: .72; } }
    @keyframes ${id}-float-c { 0%,100% { transform: translate(0,0) scale(1); opacity: .34; } 50% { transform: translate(18px,-12px) scale(1.18); opacity: .62; } }
    @keyframes ${id}-ring { 0%,100% { opacity: .06; } 50% { opacity: .22; } }
    @keyframes ${id}-chip { from { opacity: 0; transform: translateY(8px); } to { opacity: 1; transform: translateY(0); } }
    @keyframes ${id}-cursor { 0%,49% { opacity: 1; } 50%,100% { opacity: 0; } }
    @keyframes ${id}-bar { from { transform: scaleX(0); } to { transform: scaleX(1); } }
  </style>
  <g id="${id}">
    <rect width="860" height="${height}" rx="20" fill="url(#${id}-bg)"/>
    <ellipse class="aura-orb-a" cx="138" cy="${orb0Cy}" rx="206" ry="${orb0Ry}" fill="url(#${id}-orb-0)"/>
    <ellipse class="aura-orb-b" cx="654" cy="${orb1Cy}" rx="241" ry="${orb1Ry}" fill="url(#${id}-orb-1)"/>
    <ellipse class="aura-orb-c" cx="499" cy="${orb2Cy}" rx="310" ry="${orb2Ry}" fill="url(#${id}-orb-2)"/>
    <ellipse class="aura-orb-b" cx="826" cy="${orb3Cy}" rx="172" ry="${orb3Ry}" fill="url(#${id}-orb-3)"/>
${innerContent}
    <rect x="0.5" y="0.5" width="859" height="${height - 1}" rx="19.5" fill="none" stroke="#38bdf8" stroke-opacity="0.62"/>
  </g>
</svg>
`;
}

const FONT_SANS = "-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif";
const FONT_MONO = "ui-monospace,'SF Mono',SFMono-Regular,Menlo,Consolas,monospace";

function renderHero(data) {
  const id = 'fp-hero';
  const topLang = data.topLanguages[0]?.name || 'Code';
  const subtitle = truncate(data.bio || `Building with ${topLang} on GitHub.`, 58);
  const nameText = truncate(data.name || data.login, 32);
  const nameSize = nameText.length > 24 ? 38 : 46;
  const chips = data.topLanguages.slice(0, 4);

  const chipsSvg = chips
    .map((lang, i) => {
      const x = 46 + i * 126;
      const delay = i * 90;
      return `    <g class="aura-chip" style="animation-delay:${delay}ms">
      <rect x="${x}" y="166" width="110" height="28" rx="14" fill="rgba(255,255,255,0.055)" stroke="#38bdf8" stroke-opacity="0.68"/>
      <text x="${x + 15}" y="185" font-family="${FONT_SANS}" font-size="12" font-weight="750" fill="#38bdf8">${escXml(truncate(lang.name, 12))}</text>
    </g>`;
    })
    .join('\n');

  const extraDefs = `\n    <clipPath id="${id}-av"><circle cx="96" cy="94" r="45"/></clipPath>`;

  const body = `    <circle class="aura-ring" cx="735" cy="118" r="30.96" fill="none" stroke="#38bdf8" stroke-opacity="0.36"/>
    <circle class="aura-ring-b" cx="735" cy="118" r="53.32" fill="none" stroke="#38bdf8" stroke-opacity="0.22"/>
    <circle class="aura-ring" cx="735" cy="118" r="86" fill="none" stroke="#38bdf8" stroke-opacity="0.14"/>
    <g transform="rotate(-32 735 118)">
      <g transform="translate(788.32,118)">
        <circle cx="0" cy="0" r="4" fill="#0ea5e9">
          <animateTransform attributeName="transform" type="scale" values="0.85;1.2;0.85" dur="1.6s" repeatCount="indefinite"/>
        </circle>
      </g>
    </g>
    <rect x="26" y="26" width="808" height="188" rx="20" fill="rgba(8,8,12,0.5)" stroke="#38bdf8" stroke-opacity="0.55"/>
    <text x="735" y="112" text-anchor="middle" font-family="${FONT_SANS}" font-size="34" font-weight="900" letter-spacing="-1" fill="#2ad5ef">${data.totalStars}</text>
    <text x="735" y="134" text-anchor="middle" font-family="${FONT_SANS}" font-size="10" font-weight="800" letter-spacing="2.6" fill="#7dd3fc">TOTAL STARS</text>
    <circle cx="96" cy="94" r="48" fill="rgba(255,255,255,0.06)" stroke="#0ea5e9" stroke-opacity="0.85" stroke-width="2"/>
    <image href="${data.avatarDataUri}" xlink:href="${data.avatarDataUri}" x="51" y="49" width="90" height="90" clip-path="url(#${id}-av)" preserveAspectRatio="xMidYMid slice"/>
    <text x="166" y="69" font-family="${FONT_SANS}" font-size="13" font-weight="800" letter-spacing="2.6" fill="#7dd3fc">@${escXml(data.login.toLowerCase())}</text>
    <text x="166" y="122" font-family="${FONT_SANS}" font-size="${nameSize}" font-weight="850" letter-spacing="-1.5" fill="#38bdf8">${escXml(nameText)}</text>
    <text x="168" y="150" font-family="${FONT_SANS}" font-size="15" fill="#7dd3fc">${escXml(subtitle)}</text>
${chipsSvg}
    <path d="M166 76 C246 50 330 50 410 77" fill="none" stroke="url(#${id}-shine)" stroke-width="2" stroke-linecap="round" opacity="0.6"/>`;

  return wrapNeonSvg(id, 240, body, `${data.login} hero panel`, extraDefs);
}

function renderProjects(data) {
  const id = 'fp-projects';
  const projects = data.projects;
  const rows = Math.max(1, Math.ceil(projects.length / 2));
  const height = 88 + rows * 162 + (rows - 1) * 16 + 24;
  const C = 2 * Math.PI * 25; // ~157.0796

  const cardsSvg = projects
    .map((p, i) => {
      const col = i % 2;
      const row = Math.floor(i / 2);
      const isOddLast = i === projects.length - 1 && projects.length % 2 === 1;
      const x = isOddLast ? 233 : col === 0 ? 28 : 438;
      const y = 88 + row * 178;
      const delay = (0.25 + i * 0.15).toFixed(2);
      const pulseBegin = (0.25 + i * 0.85).toFixed(2);
      const cursorBegin = (0.65 + i * 0.15).toFixed(2);

      const descLines = wrapLines(p.description, 36, 2);
      const descSvg = descLines
        .map(
          (line, li) =>
            `      <text x="18" y="${79 + li * 16}" font-family="${FONT_MONO}" font-size="11.5" fill="#7dd3fc">${escXml(line)}</text>`,
        )
        .join('\n');

      const primaryLang = p.primaryLanguage || p.languages[0]?.name || 'Code';
      const starColor = getLangColor(primaryLang, p.primaryColor);
      const pillW = Math.round(Math.max(76, Math.min(130, primaryLang.length * 7.2 + 20)));
      const pillCx = (18 + pillW / 2).toFixed(1);

      // Build animated donut segments (top 4 languages)
      const segs = p.languages.slice(0, 4).filter((s) => s.bytes > 0);
      const totalSegBytes = segs.reduce((sum, s) => sum + s.bytes, 0);
      let donutSvg = `<circle cx="348" cy="92" r="25" fill="none" stroke="#7dd3fc" stroke-opacity="0.18" stroke-width="8"/>`;
      let centerPct = '—';

      if (totalSegBytes > 0) {
        let accLen = 0;
        const topPct = Math.round((segs[0].bytes / totalSegBytes) * 100);
        centerPct = `${topPct}%`;

        segs.forEach((seg, segIdx) => {
          const segLen = (seg.bytes / totalSegBytes) * C;
          const gapLen = Math.max(0, C - segLen);
          const offset = -accLen;
          accLen += segLen;
          const segBegin = (0.55 + i * 0.15 + segIdx * 0.18).toFixed(2);
          const color = getLangColor(seg.name, seg.color);
          donutSvg += `<circle cx="348" cy="92" r="25" fill="none" stroke="${color}" stroke-width="8" stroke-dasharray="${segLen.toFixed(2)} ${gapLen.toFixed(2)}" stroke-dashoffset="${offset.toFixed(2)}" transform="rotate(-90 348 92)" opacity="0"><animate attributeName="opacity" from="0" to="1" dur="0.01s" begin="${segBegin}s" fill="freeze"/><animate attributeName="stroke-dasharray" from="0 ${C.toFixed(2)}" to="${segLen.toFixed(2)} ${gapLen.toFixed(2)}" dur="0.6s" begin="${segBegin}s" fill="freeze" calcMode="spline" keyTimes="0;1" keySplines="0.3 0 0.2 1"/></circle>`;
        });
      }

      return `    <a href="${escXml(p.url)}" target="_blank">
      <g opacity="0" transform="translate(${x},${y})">
        <animate attributeName="opacity" from="0" to="1" dur="0.5s" begin="${delay}s" fill="freeze"/>
        <rect width="394" height="162" rx="13" fill="rgba(8,8,12,0.5)" stroke="#38bdf8">
          <animate attributeName="stroke-opacity" values="0.45;0.85;0.45" dur="4.5s" begin="${pulseBegin}s" repeatCount="indefinite"/>
        </rect>
        <path d="M0 13 a13 13 0 0 1 13 -13 h368 a13 13 0 0 1 13 13 v17 h-394 z" fill="#0ea5e9" fill-opacity="0.06"/>
        <line x1="0" y1="30" x2="394" y2="30" stroke="#38bdf8" stroke-opacity="0.5"/>
        <text x="16" y="19.5" font-family="${FONT_MONO}" font-size="10.5" fill="#7dd3fc"><tspan fill="#0ea5e9">&#8226;</tspan> ${escXml(truncate(p.name, 34))}</text>
        <circle cx="378" cy="15" r="4" fill="#3fb950"><animate attributeName="opacity" values="1;0.25;1" dur="1.8s" repeatCount="indefinite"/></circle>
        <text x="18" y="58" font-family="${FONT_MONO}" font-size="16.5" font-weight="700" fill="#38bdf8">${escXml(truncate(p.name, 22))}<tspan fill="#0ea5e9"> _<animate attributeName="opacity" values="1;0;1" dur="1.2s" begin="${cursorBegin}s" repeatCount="indefinite"/></tspan></text>
${descSvg}
        <rect x="18" y="112" width="${pillW}" height="18" rx="9" fill="#0ea5e9" fill-opacity="0.14" stroke="#0ea5e9" stroke-opacity="0.4"/>
        <text x="${pillCx}" y="124.5" text-anchor="middle" font-family="${FONT_MONO}" font-size="9.5" fill="#0ea5e9">${escXml(truncate(primaryLang, 15))}</text>
        <text x="18" y="150" font-family="${FONT_MONO}" font-size="11" fill="#7dd3fc"><tspan fill="${starColor}">&#9733;</tspan> ${p.stars}<tspan fill="#7dd3fc" fill-opacity="0.7" dx="12">updated ${escXml(relativeTime(p.pushedAt || p.updatedAt))}</tspan></text>
        ${donutSvg}
        <text x="348" y="96" text-anchor="middle" font-family="${FONT_MONO}" font-size="11" font-weight="700" fill="#38bdf8">${centerPct}</text>
      </g>
    </a>`;
    })
    .join('\n');

  const countLabel = `${projects.length} project${projects.length === 1 ? '' : 's'}`;
  const body = `    <text x="30" y="40" font-family="${FONT_MONO}" font-size="12" letter-spacing="2" fill="#0ea5e9">PROJECTS.LIST</text>
    <text x="180" y="40" font-family="${FONT_MONO}" font-size="11" fill="#7dd3fc" fill-opacity="0.8">./projects.sh --all</text>
    <text x="830" y="40" text-anchor="end" font-family="${FONT_MONO}" font-size="11" fill="#7dd3fc" fill-opacity="0.7">${countLabel}</text>
    <line x1="28" y1="52" x2="832" y2="52" stroke="#0ea5e9" stroke-opacity="0.5" stroke-width="1.5"/>
${cardsSvg}`;

  return wrapNeonSvg(id, height, body, `${data.login} top projects panel`);
}

function renderStack(data) {
  const id = 'fp-stack';
  const langs = data.topLanguages.slice(0, 5);

  const rowsSvg = langs
    .map((lang, i) => {
      const cy = 107 + i * 32;
      const ty = 112 + i * 32;
      const by = 98 + i * 32;
      const delay = i * 95;
      const barW = Math.max(14, Math.round((466 * lang.pct) / 100));
      return `    <g class="aura-chip" style="animation-delay:${delay}ms">
      <circle cx="54" cy="${cy}" r="5" fill="${lang.color}"/>
      <text x="72" y="${ty}" font-family="${FONT_SANS}" font-size="14" font-weight="800" fill="#38bdf8">${escXml(lang.name)}</text>
      <text x="306" y="${ty}" font-family="${FONT_SANS}" font-size="13" font-weight="850" fill="${lang.color}" text-anchor="end">${lang.pct}%</text>
      <rect x="330" y="${by}" width="466" height="9" rx="4.5" fill="rgba(255,255,255,0.12)"/>
      <rect class="aura-bar" x="330" y="${by}" width="${barW}" height="9" rx="4.5" fill="${lang.color}" opacity="0.95"/>
    </g>`;
    })
    .join('\n');

  const body = `    <rect x="28" y="26" width="804" height="226" rx="20" fill="rgba(8,8,12,0.5)" stroke="#38bdf8" stroke-opacity="0.5"/>
    <text x="46" y="61" font-family="${FONT_SANS}" font-size="27" font-weight="850" letter-spacing="-0.4" fill="#38bdf8">Language Stack</text>
    <text x="48" y="84" font-family="${FONT_SANS}" font-size="13" font-weight="650" letter-spacing="1.1" fill="#7dd3fc">Repository-weighted technologies</text>
    <text x="685" y="62" font-family="${FONT_SANS}" font-size="14" font-weight="750" fill="#0ea5e9">&gt; stack.scan</text>
    <text class="aura-cursor" x="786" y="62" font-family="${FONT_SANS}" font-size="14" font-weight="850" fill="#0ea5e9">_</text>
${rowsSvg}`;

  return wrapNeonSvg(id, 280, body, `${data.login} language stack panel`);
}

function renderStats(data) {
  const id = 'fp-stats';
  const metrics = [
    { label: 'Stars', value: data.totalStars, color: '#2ad5ef' },
    { label: 'Contributions', value: data.totalContributions, color: '#a855f7' },
    { label: 'Repos', value: data.publicRepos, color: '#3b82f6' },
    { label: 'Followers', value: data.followers, color: '#27b3f2' },
  ];
  const maxVal = Math.max(1, ...metrics.map((m) => m.value));

  const cardsSvg = metrics
    .map((m, i) => {
      const x = 34 + i * 204;
      const delay = i * 100;
      const barW = Math.max(11, Math.round((m.value / maxVal) * 136));
      return `    <g class="aura-chip" style="animation-delay:${delay}ms">
      <rect x="${x}" y="92" width="180" height="122" rx="18" fill="rgba(8,8,12,0.5)" stroke="#38bdf8" stroke-opacity="0.72"/>
      <text x="${x + 22}" y="126" font-family="${FONT_SANS}" font-size="12" font-weight="800" letter-spacing="1.4" fill="#7dd3fc">${m.label}</text>
      <text x="${x + 22}" y="166" font-family="${FONT_SANS}" font-size="35" font-weight="900" letter-spacing="-0.8" fill="${m.color}">${m.value.toLocaleString('en-US')}</text>
      <rect x="${x + 22}" y="186" width="136" height="7" rx="3.5" fill="rgba(255,255,255,0.1)"/>
      <rect class="aura-bar" x="${x + 22}" y="186" width="${barW}" height="7" rx="3.5" fill="${m.color}" opacity="0.9"/>
    </g>`;
    })
    .join('\n');

  const body = `    <circle class="aura-ring" cx="735" cy="82" r="20.88" fill="none" stroke="#38bdf8" stroke-opacity="0.36"/>
    <circle class="aura-ring-b" cx="735" cy="82" r="35.96" fill="none" stroke="#38bdf8" stroke-opacity="0.22"/>
    <circle class="aura-ring" cx="735" cy="82" r="58" fill="none" stroke="#38bdf8" stroke-opacity="0.14"/>
    <g transform="rotate(-32 735 82)">
      <g transform="translate(770.96,82)">
        <circle cx="0" cy="0" r="4" fill="#0ea5e9">
          <animateTransform attributeName="transform" type="scale" values="0.85;1.2;0.85" dur="1.6s" repeatCount="indefinite"/>
        </circle>
      </g>
    </g>
    <rect x="28" y="26" width="804" height="206" rx="20" fill="rgba(8,8,12,0.5)" stroke="#38bdf8" stroke-opacity="0.48"/>
    <text x="46" y="61" font-family="${FONT_SANS}" font-size="28" font-weight="850" letter-spacing="-0.5" fill="#38bdf8">Profile Signal</text>
    <text x="48" y="84" font-family="${FONT_SANS}" font-size="13" font-weight="650" letter-spacing="1.2" fill="#7dd3fc">Live GitHub profile metrics</text>
${cardsSvg}`;

  return wrapNeonSvg(id, 260, body, `${data.login} profile stats panel`);
}

function renderHeatmap(data) {
  const id = 'fp-heatmap';
  const levelStyles = [
    { fill: '#38bdf8', peak: '0.07', end: '0.07' },
    { fill: '#27b3f2', peak: '0.52', end: '0.34' },
    { fill: '#27b3f2', peak: '0.77', end: '0.55' },
    { fill: '#27b3f2', peak: '0.95', end: '0.78' },
    { fill: '#27b3f2', peak: '1', end: '1' },
  ];

  const weeks = data.weeks.slice(-53);
  const totalCols = Math.max(1, weeks.length - 1);
  const cells = [];

  weeks.forEach((week, col) => {
    week.forEach((day) => {
      const row = new Date(`${day.date}T00:00:00Z`).getUTCDay();
      const cx = (51.5 + col * 14).toFixed(1);
      const cy = (105.5 + row * 14).toFixed(1);
      const style = levelStyles[day.level] || levelStyles[0];
      const begin = (0.2 + (col / totalCols) * 2.1 + row * 0.01).toFixed(3);
      cells.push(
        `<g transform="translate(${cx},${cy})"><rect x="-5.5" y="-5.5" width="11" height="11" rx="2.5" fill="${style.fill}" fill-opacity="0" transform="scale(0.15)"><animate attributeName="fill-opacity" values="0;${style.peak};${style.end}" keyTimes="0;0.55;1" begin="${begin}s" dur="0.55s" fill="freeze" calcMode="spline" keySplines="0.2 0.8 0.2 1;0.4 0 0.2 1"/><animateTransform attributeName="transform" type="scale" values="0.15;1.12;1" keyTimes="0;0.55;1" begin="${begin}s" dur="0.55s" fill="freeze" calcMode="spline" keySplines="0.2 0.8 0.2 1;0.4 0 0.2 1"/></rect></g>`,
      );
    });
  });

  const body = `    <rect x="28" y="26" width="804" height="178" rx="20" fill="rgba(8,8,12,0.5)" stroke="#38bdf8" stroke-opacity="0.48"/>
    <text x="46" y="60" font-family="${FONT_SANS}" font-size="24" font-weight="850" letter-spacing="-0.4" fill="#38bdf8">Contribution Activity</text>
    <text x="48" y="84" font-family="${FONT_SANS}" font-size="13" font-weight="650" letter-spacing="0.6" fill="#7dd3fc">${data.totalContributions.toLocaleString('en-US')} contributions in the last year</text>
    <text x="648" y="72" font-family="${FONT_SANS}" font-size="11" fill="#7dd3fc" text-anchor="end">Less</text>
    <rect x="656" y="63" width="11" height="11" rx="2.5" fill="#38bdf8" fill-opacity="0.07"/>
    <rect x="671" y="63" width="11" height="11" rx="2.5" fill="#27b3f2" fill-opacity="0.34"/>
    <rect x="686" y="63" width="11" height="11" rx="2.5" fill="#27b3f2" fill-opacity="0.55"/>
    <rect x="701" y="63" width="11" height="11" rx="2.5" fill="#27b3f2" fill-opacity="0.78"/>
    <rect x="716" y="63" width="11" height="11" rx="2.5" fill="#27b3f2" fill-opacity="1"/>
    <text x="737" y="72" font-family="${FONT_SANS}" font-size="11" fill="#7dd3fc">More</text>
    ${cells.join('')}
    <rect x="46" y="98" width="2.5" height="99" fill="#27b3f2" opacity="0">
      <animate attributeName="x" from="46" to="785" begin="0.2s" dur="2.2s" fill="freeze"/>
      <set attributeName="opacity" to="0.55" begin="0.2s"/>
      <set attributeName="opacity" to="0" begin="2.4s" fill="freeze"/>
    </rect>`;

  return wrapNeonSvg(id, 230, body, `${data.login} contribution activity panel`);
}

function extractSocialItems(data) {
  const items = [
    {
      badge: 'G',
      label: 'GitHub',
      handle: `@${data.login.toLowerCase()}`,
    },
  ];

  if (data.websiteUrl) {
    const cleanHost = data.websiteUrl.replace(/^https?:\/\/(www\.)?/i, '').replace(/\/.*$/, '');
    if (cleanHost) {
      items.push({ badge: 'W', label: 'Website', handle: truncate(cleanHost, 16) });
    }
  }

  if (data.twitterUsername) {
    items.push({ badge: 'X', label: 'X / Twitter', handle: `@${truncate(data.twitterUsername, 15)}` });
  }

  for (const acc of data.socialAccounts || []) {
    if (items.length >= 4) break;
    const url = acc.url || '';
    const provider = String(acc.provider || 'GENERIC').toUpperCase();
    let label = 'Link';
    let badge = 'L';
    if (provider === 'LINKEDIN' || url.includes('linkedin.com')) {
      label = 'LinkedIn';
      badge = 'in';
    } else if (provider === 'TWITTER' || url.includes('twitter.com') || url.includes('x.com')) {
      label = 'X';
      badge = 'X';
    } else if (provider === 'YOUTUBE' || url.includes('youtube.com')) {
      label = 'YouTube';
      badge = 'YT';
    } else if (provider === 'INSTAGRAM' || url.includes('instagram.com')) {
      label = 'Instagram';
      badge = 'IG';
    }
    const handle = acc.displayName || url.replace(/^https?:\/\/(www\.)?/i, '').replace(/\/$/, '');
    if (handle && !items.some((i) => i.label === label && i.handle === handle)) {
      items.push({ badge, label, handle: truncate(handle, 16) });
    }
  }

  return items.slice(0, 4);
}

function renderSocial(data) {
  const id = 'fp-social';
  const items = extractSocialItems(data);
  const pillW = 178;
  const gap = 16;
  const totalW = items.length * pillW + (items.length - 1) * gap;
  const startX = Math.round((860 - totalW) / 2);

  const pillsSvg = items
    .map((item, i) => {
      const x = startX + i * (pillW + gap);
      const delay = i * 90;
      return `    <g class="aura-chip" style="animation-delay:${delay}ms">
      <rect x="${x}" y="40" width="${pillW}" height="46" rx="23" fill="rgba(8,8,12,0.5)" stroke="url(#${id}-holo)" stroke-width="2"/>
      <rect x="${x + 1}" y="41" width="${pillW - 2}" height="44" rx="22" fill="none" stroke="#ffffff" stroke-opacity="0.22"/>
      <circle cx="${x + 27}" cy="63" r="12" fill="#ffffff" fill-opacity="0.16"/>
      <text x="${x + 27}" y="68" font-family="${FONT_SANS}" font-size="12" font-weight="900" fill="#ffffff" text-anchor="middle">${escXml(item.badge)}</text>
      <text x="${x + 48}" y="59" font-family="${FONT_SANS}" font-size="10" font-weight="850" letter-spacing="1.2" fill="#7dd3fc">${escXml(item.label)}</text>
      <text x="${x + 48}" y="75" font-family="${FONT_SANS}" font-size="13" font-weight="800" fill="#38bdf8">${escXml(item.handle)}</text>
    </g>`;
    })
    .join('\n');

  const body = `    <rect x="26" y="22" width="808" height="82" rx="22" fill="rgba(8,8,12,0.5)" stroke="#38bdf8" stroke-opacity="0.48"/>
${pillsSvg}`;

  return wrapNeonSvg(id, 126, body, `${data.login} social panel`);
}

async function main() {
  const data = await fetchGitHubData(USERNAME);
  await fs.mkdir(ASSETS_DIR, { recursive: true });

  const outputs = {
    'hero.svg': renderHero(data),
    'projects.svg': renderProjects(data),
    'stack.svg': renderStack(data),
    'stats.svg': renderStats(data),
    'heatmap.svg': renderHeatmap(data),
    'social.svg': renderSocial(data),
  };

  for (const [filename, svg] of Object.entries(outputs)) {
    await fs.writeFile(path.join(ASSETS_DIR, filename), svg, 'utf8');
  }

  console.log(
    `Generated ${Object.keys(outputs).length} panels for ${data.login}: ` +
      `${data.publicRepos} repos, ${data.totalStars} stars, ${data.totalContributions} contributions, ` +
      `${data.followers} followers, ${data.projects.length} featured projects.`,
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
