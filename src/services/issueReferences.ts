/**
 * A read-only, URL-derived navigation aid; never fetches, authenticates, or
 * treats local completion as the owning GitHub issue's authoritative state.
 */
export interface CanonicalIssueReference {
  owner: string;
  repository: string;
  issue: number;
  url: string;
}

const ISSUE_URL = /https:\/\/github\.com\/([A-Za-z0-9][A-Za-z0-9-]{0,38})\/([A-Za-z0-9_.-]{1,100})\/issues\/([1-9][0-9]{0,9})(?=$|[\s)\]}>.,!;:])/g;

export function issueReferencesFromDescription(description: string): CanonicalIssueReference[] {
  const seen = new Set<string>();
  const references: CanonicalIssueReference[] = [];
  for (const match of description.matchAll(ISSUE_URL)) {
    const [, owner, repository, number] = match;
    const issue = Number(number);
    if (!Number.isSafeInteger(issue) || issue <= 0) continue;
    // The destination is only the exact URL the user already saved. Never
    // create a remote endpoint or issue-state authority inside this app.
    const url = match[0];
    const identity = url.toLowerCase();
    if (seen.has(identity)) continue;
    seen.add(identity);
    references.push({ owner, repository, issue, url });
    if (references.length === 5) break;
  }
  return references;
}
