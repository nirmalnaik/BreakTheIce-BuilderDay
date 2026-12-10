import type { GitHubData } from "./types";

// Treat form JSON as untrusted; keep only bounded public GitHub fields.
export function parseGitHubData(raw: string): GitHubData | null {
  if (raw.length > 16000) throw new Error("GitHub import is too large");
  const data = JSON.parse(raw);
  if (data === null) return null;
  if (
    typeof data !== "object" ||
    !/^[a-z\d][a-z\d-]{0,38}$/i.test(data.username) ||
    !Array.isArray(data.repositories) ||
    data.repositories.length > 8 ||
    !Array.isArray(data.languages) ||
    data.languages.length > 12
  )
    throw new Error("Invalid GitHub import");
  const text = (value: unknown, max: number) => {
    if (typeof value !== "string" || value.length > max)
      throw new Error("Invalid GitHub field");
    return value;
  };
  return {
    username: data.username,
    name: text(data.name, 80),
    bio: text(data.bio, 1000),
    company: text(data.company, 100),
    url: `https://github.com/${data.username}`,
    languages: data.languages.map((language: unknown) => text(language, 40)),
    repositories: data.repositories.map((repo: Record<string, unknown>) => {
      const name = text(repo.name, 100);
      if (!/^[\w.-]+$/.test(name)) throw new Error("Invalid repository");
      return {
        name,
        description: text(repo.description, 300),
        language: repo.language === null ? null : text(repo.language, 40),
        url: `https://github.com/${data.username}/${encodeURIComponent(name)}`,
      };
    }),
  };
}

export function safeGitHubData(data: unknown): GitHubData | null {
  try {
    return data ? parseGitHubData(JSON.stringify(data)) : null;
  } catch {
    return null;
  }
}
