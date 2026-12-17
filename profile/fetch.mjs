import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const PROFILE = path.join(ROOT, "profile");
const DATA_DIR = path.join(PROFILE, "data");
const DATA_FILE = path.join(DATA_DIR, "github.json");

const config = JSON.parse(readFileSync(path.join(PROFILE, "config.json"), "utf8"));

/* ------------------------------------------------------------------ */
/* Token                                                              */
/* ------------------------------------------------------------------ */

function readToken() {
  if (process.env.GITHUB_TOKEN && process.env.GITHUB_TOKEN.trim()) {
    return process.env.GITHUB_TOKEN.trim();
  }
  try {
    const raw = readFileSync(path.join(ROOT, ".env"), "utf8").trim();
    const match = raw.match(/^GITHUB_TOKEN\s*=\s*(.+)$/m);
    return (match ? match[1] : raw).replace(/^["']|["']$/g, "").trim();
  } catch {
    return "";
  }
}

/* ------------------------------------------------------------------ */
/* Sample data (deterministic, clearly flagged)                       */
/* ------------------------------------------------------------------ */

function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function isoDay(date) {
  return date.toISOString().slice(0, 10);
}

function sampleCalendar() {
  const rand = mulberry32(0x1a17a3);
  const today = new Date();
  today.setHours(12, 0, 0, 0);

  // Start on the Sunday of the week 52 weeks ago, like GitHub's calendar.
  const start = new Date(today);
  start.setDate(start.getDate() - 364);
  start.setDate(start.getDate() - start.getDay());

  const weeks = [];
  let prev = 0;

  for (let w = 0; w < 53; w++) {
    const days = [];
    for (let d = 0; d < 7; d++) {
      const date = new Date(start);
      date.setDate(start.getDate() + w * 7 + d);

      const future = date > today;
      const weekend = d === 0 || d === 6;
      const r = rand();
      let count = 0;

      if (!future) {
        const chance = weekend ? 0.3 : 0.58;
        if (r < chance) {
          count = 1 + Math.floor(rand() * (weekend ? 4 : 9));
          if (prev > 0 && rand() < 0.35) count = Math.min(14, prev + 1 + Math.floor(rand() * 4));
        }
      }

      prev = count;
      days.push({ date: isoDay(date), contributionCount: count });
    }
    weeks.push({ firstDay: days[0].date, contributionDays: days });
  }

  // Keep the sample interesting: a short active streak ending today.
  const todayIso = isoDay(today);
  const pastDays = weeks.flatMap((week) => week.contributionDays).filter((day) => day.date <= todayIso);
  pastDays.slice(-6).forEach((day, index) => {
    if (day.contributionCount === 0) day.contributionCount = 1 + (index % 3);
  });

  const total = weeks
    .flatMap((week) => week.contributionDays)
    .reduce((sum, day) => sum + day.contributionCount, 0);

  return {
    totalContributions: total,
    weeks,
  };
}

function makeSampleData() {
  const contributionCalendar = sampleCalendar();
  const total = contributionCalendar.totalContributions;

  return {
    sample: true,
    fetchedAt: new Date().toISOString(),
    profile: {
      name: "Haitam Najim",
      bio: "Full-Stack Developer & AI Workflow Automation Builder",
      location: "Casablanca, Morocco",
      createdAt: "2023-12-30T20:45:29Z",
      followers: 5,
      following: 12,
    },
    totalCommits: Math.round(total * 0.62),
    totalPullRequests: Math.round(total * 0.08),
    totalIssues: Math.round(total * 0.05),
    totalStars: 14,
    totalRepos: 18,
    contributionCalendar,
    languageTotals: [
      { name: "TypeScript", size: 348000 },
      { name: "JavaScript", size: 241000 },
      { name: "Python", size: 163000 },
      { name: "HTML", size: 142000 },
      { name: "CSS", size: 121000 },
    ],
    repositories: [
      {
        name: "Email-Tacker",
        description: "Track email opens and engagement with analytics",
        url: "https://github.com/haytamnajim/Email_tracker",
        primaryLanguage: { name: "TypeScript", color: "#3178c6" },
        stargazerCount: 6,
        languages: [
          { name: "TypeScript", size: 184000, color: "#3178c6" },
          { name: "JavaScript", size: 42000, color: "#f1e05a" },
          { name: "HTML", size: 18000, color: "#e34c26" },
          { name: "CSS", size: 11000, color: "#663399" },
        ],
      },
      {
        name: "haytamnajim",
        description: "Animated contribution-square profile generator",
        url: "https://github.com/haytamnajim/haytamnajim",
        primaryLanguage: { name: "JavaScript", color: "#f1e05a" },
        stargazerCount: 4,
        languages: [
          { name: "JavaScript", size: 96000, color: "#f1e05a" },
          { name: "CSS", size: 24000, color: "#663399" },
          { name: "HTML", size: 8000, color: "#e34c26" },
        ],
      },
      {
        name: "AI_Radar_tools-",
        description: "Tools for AI workflow automation and LLM integration",
        url: "https://github.com/haytamnajim/AI_Radar_tools-",
        primaryLanguage: { name: "JavaScript", color: "#f1e05a" },
        stargazerCount: 3,
        languages: [
          { name: "JavaScript", size: 71000, color: "#f1e05a" },
          { name: "Python", size: 38000, color: "#3572A5" },
          { name: "CSS", size: 9000, color: "#663399" },
        ],
      },
      {
        name: "matlou7ch-app",
        description: "React give-away marketplace with listings, favorites, chat and admin",
        url: "https://github.com/haytamnajim/matlou7ch-app",
        primaryLanguage: { name: "JavaScript", color: "#f1e05a" },
        stargazerCount: 5,
        languages: [
          { name: "JavaScript", size: 98000, color: "#f1e05a" },
          { name: "CSS", size: 41000, color: "#663399" },
          { name: "HTML", size: 12000, color: "#e34c26" },
        ],
      },
      {
        name: "OumniRoute",
        description: "AI gateway unifying LLM providers behind one endpoint with routing and fallback",
        url: "https://github.com/haytamnajim/OumniRoute",
        primaryLanguage: { name: "TypeScript", color: "#3178c6" },
        stargazerCount: 2,
        languages: [
          { name: "TypeScript", size: 412000, color: "#3178c6" },
          { name: "JavaScript", size: 64000, color: "#f1e05a" },
          { name: "CSS", size: 21000, color: "#663399" },
          { name: "Shell", size: 12000, color: "#89e051" },
          { name: "Python", size: 9000, color: "#3572A5" },
          { name: "Dockerfile", size: 4000, color: "#384d54" },
        ],
      },
    ],
  };
}

/* ------------------------------------------------------------------ */
/* GraphQL                                                            */
/* ------------------------------------------------------------------ */

const QUERY = `
  query ProfileData($login: String!, $from: DateTime!, $to: DateTime!) {
    user(login: $login) {
      name
      bio
      location
      createdAt
      followers { totalCount }
      following { totalCount }
      repositories(
        first: 100
        ownerAffiliations: OWNER
        isFork: false
        orderBy: { field: PUSHED_AT, direction: DESC }
      ) {
        totalCount
        nodes {
          name
          description
          url
          stargazerCount
          forkCount
          primaryLanguage { name color }
          languages(first: 20, orderBy: { field: SIZE, direction: DESC }) {
            edges {
              size
              node { name color }
            }
          }
        }
      }
      contributionsCollection(from: $from, to: $to) {
        totalCommitContributions
        totalPullRequestContributions
        totalIssueContributions
        totalPullRequestReviewContributions
        contributionCalendar {
          totalContributions
          weeks {
            firstDay
            contributionDays {
              date
              contributionCount
            }
          }
        }
      }
    }
  }
`;

function normaliseUser(user) {
  const repos = (user.repositories?.nodes ?? []).filter(Boolean);
  const languageSizes = new Map();

  for (const repo of repos) {
    for (const edge of repo.languages?.edges ?? []) {
      if (!edge?.node?.name || !edge.size) continue;
      languageSizes.set(edge.node.name, (languageSizes.get(edge.node.name) ?? 0) + edge.size);
    }
  }

  const languageTotals = [...languageSizes.entries()]
    .map(([name, size]) => ({ name, size }))
    .sort((a, b) => b.size - a.size);

  const collection = user.contributionsCollection ?? {};

  return {
    sample: false,
    fetchedAt: new Date().toISOString(),
    profile: {
      name: user.name ?? config.shortName,
      bio: user.bio ?? "",
      location: user.location ?? config.location,
      createdAt: user.createdAt ?? null,
      followers: user.followers?.totalCount ?? 0,
      following: user.following?.totalCount ?? 0,
    },
    totalCommits: collection.totalCommitContributions ?? 0,
    totalPullRequests: collection.totalPullRequestContributions ?? 0,
    totalIssues: collection.totalIssueContributions ?? 0,
    totalStars: repos.reduce((sum, repo) => sum + (repo.stargazerCount ?? 0), 0),
    totalRepos: user.repositories?.totalCount ?? repos.length,
    contributionCalendar: collection.contributionCalendar ?? { totalContributions: 0, weeks: [] },
    languageTotals,
    repositories: repos.map((repo) => ({
      name: repo.name,
      description: repo.description ?? "",
      url: repo.url,
      primaryLanguage: repo.primaryLanguage ?? null,
      stargazerCount: repo.stargazerCount ?? 0,
      languages: (repo.languages?.edges ?? [])
        .filter((edge) => edge?.node?.name && edge.size > 0)
        .map((edge) => ({
          name: edge.node.name,
          size: edge.size,
          color: edge.node.color ?? null,
        })),
    })),
  };
}

async function fetchLive(token) {
  const to = new Date();
  const from = new Date(to.getTime() - 364 * 24 * 60 * 60 * 1000);

  const response = await fetch("https://api.github.com/graphql", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `bearer ${token}`,
      "User-Agent": "haytamnajim-profile-cards",
    },
    body: JSON.stringify({
      query: QUERY,
      variables: {
        login: config.username,
        from: from.toISOString(),
        to: to.toISOString(),
      },
    }),
  });

  if (!response.ok) {
    throw new Error(`GitHub API returned ${response.status}: ${(await response.text()).slice(0, 300)}`);
  }

  const payload = await response.json();
  if (payload.errors?.length) {
    throw new Error(`GraphQL error: ${payload.errors.map((e) => e.message).join("; ")}`);
  }
  if (!payload.data?.user) {
    throw new Error(`No GraphQL user found for "${config.username}"`);
  }

  return normaliseUser(payload.data.user);
}

/* ------------------------------------------------------------------ */
/* Main                                                               */
/* ------------------------------------------------------------------ */

mkdirSync(DATA_DIR, { recursive: true });

const token = readToken();

if (!token) {
  console.log("No GITHUB_TOKEN found. Writing deterministic sample data (labelled in the cards).");
  writeFileSync(DATA_FILE, JSON.stringify(makeSampleData(), null, 2) + "\n", "utf8");
  process.exit(0);
}

try {
  const data = await fetchLive(token);
  writeFileSync(DATA_FILE, JSON.stringify(data, null, 2) + "\n", "utf8");
  console.log(
    `GitHub data fetched: ${data.totalCommits} commits, ${data.totalPullRequests} PRs, ` +
      `${data.totalStars} stars, ${data.languageTotals.length} languages.`
  );
} catch (error) {
  console.warn(`Live fetch failed (${error.message}). Falling back to sample data.`);
  writeFileSync(DATA_FILE, JSON.stringify(makeSampleData(), null, 2) + "\n", "utf8");
}

process.exit(0);
