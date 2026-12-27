// Collects the numbers and writes the profile card. Runs on Node with no packages.
//
//   GITHUB_TOKEN   made by GitHub Actions for each run. Reads the public contribution calendar.
//   LANGUAGE_TOKEN optional. A fine-grained token with only "Metadata: read" on all repositories.
//                  Without it the card shows the last saved languages, or none.
//
// This repository and its logs are public. Never print or save a repository name.

import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { draw, summarize } from './draw.mjs';

const LOGIN = process.env.GITHUB_REPOSITORY_OWNER;
const API = process.env.GITHUB_API_URL ?? 'https://api.github.com';
const OUT = 'assets';
const SAVED = `${OUT}/stats-languages.json`;
const NOT_COUNTED = new Set([
  'HTML', 'CSS', 'SCSS', 'Sass', 'Less', 'Dockerfile', 'Makefile', 'CMake', 'Batchfile', 'Procfile', 'TeX',
  'ShaderLab', 'HLSL', 'GLSL', 'Mathematica', 'Wolfram Language',
]);
const RENAMED = { 'Jupyter Notebook': 'Python' };

async function request(path, token, body) {
  const response = await fetch(`${API}${path}`, {
    method: body ? 'POST' : 'GET',
    headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'User-Agent': 'profile-card' },
    body: body && JSON.stringify(body),
    signal: AbortSignal.timeout(30000),
  });
  if (!response.ok) throw new Error(`GitHub answered ${response.status}`); // no path: it can hold a repository name
  return response.json();
}

async function graphql(query, variables) {
  const { data, errors } = await request('/graphql', process.env.GITHUB_TOKEN, { query, variables });
  if (errors || !data?.user) throw new Error(`GraphQL failed: ${errors?.[0]?.type ?? 'no user'}`);
  return data.user.contributionsCollection;
}

async function contributionDays() {
  const { contributionYears } = await graphql(
    'query($login:String!){user(login:$login){contributionsCollection{contributionYears}}}', { login: LOGIN });
  const days = [];
  for (const year of contributionYears) {
    const { contributionCalendar } = await graphql(
      `query($login:String!,$from:DateTime!,$to:DateTime!){user(login:$login){contributionsCollection(from:$from,to:$to){
        contributionCalendar{weeks{contributionDays{date contributionCount}}}}}}`,
      { login: LOGIN, from: `${year}-01-01T00:00:00Z`, to: `${year}-12-31T23:59:59Z` });
    for (const week of contributionCalendar.weeks) {
      for (const day of week.contributionDays) {
        if (day.date.startsWith(`${year}-`)) days.push([day.date, day.contributionCount]);
      }
    }
  }
  return days;
}

// Every repository counts the same, so one large project does not hide the others.
async function languageShares(token) {
  const sums = new Map();
  let counted = 0;
  for (let page = 1, full = true; full; page++) {
    const repos = await request(`/user/repos?affiliation=owner&per_page=100&page=${page}`, token);
    full = repos.length === 100;
    for (const repo of repos) {
      if (repo.fork || repo.name === LOGIN) continue;
      const bytes = await request(`/repos/${repo.full_name}/languages`, token);
      const used = Object.entries(bytes).filter(([name]) => !NOT_COUNTED.has(name));
      const total = used.reduce((sum, [, n]) => sum + n, 0);
      if (!total) continue;
      counted++;
      for (const [name, n] of used) {
        const key = RENAMED[name] ?? name;
        sums.set(key, (sums.get(key) ?? 0) + n / total);
      }
    }
  }
  if (!counted) throw new Error('no repositories with code');
  const top = [...sums].map(([name, sum]) => [name, Number(((sum / counted) * 100).toFixed(1))])
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 8);
  return { repos: counted, top };
}

async function languages() {
  const token = process.env.LANGUAGE_TOKEN;
  if (token) {
    try {
      const fresh = await languageShares(token);
      await writeFile(SAVED, `${JSON.stringify(fresh)}\n`);
      return fresh;
    } catch (error) {
      console.log(`::warning::Languages were not updated (${error.message}). Using the last saved ones.`);
    }
  }
  return readFile(SAVED, 'utf8').then(JSON.parse).catch(() => null);
}

const days = await contributionDays();
const { total, active } = summarize(days);
if (!total) throw new Error('The calendar came back empty. Keeping the old card.');

await mkdir(OUT, { recursive: true });
const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Tokyo' });
const card = { days, today, languages: await languages() };
await writeFile(`${OUT}/stats.svg`, draw(card, 'wide'));
await writeFile(`${OUT}/stats-phone.svg`, draw(card, 'phone'));
console.log(`Card written: ${total} contributions on ${active.length} days, languages ${card.languages ? 'shown' : 'not shown'}.`);
