import { Octokit } from '@octokit/rest';

let octokit: Octokit | null = null;

export function getOctokit(): Octokit {
  if (!octokit) {
    const token = process.env.GITHUB_TOKEN;
    if (!token) {
      throw new Error('GITHUB_TOKEN environment variable is required');
    }
    octokit = new Octokit({ auth: token });
  }
  return octokit;
}

export interface PRStatus {
  merged: boolean;
  closed: boolean;
  mergedAt: string | null;
}

export async function getPRStatus(
  repo: string,
  prNumber: number
): Promise<PRStatus> {
  const octokit = getOctokit();
  const [owner, repoName] = repo.split('/');

  if (!owner || !repoName) {
    throw new Error(`Invalid repo format: ${repo}. Expected owner/repo`);
  }

  const { data: pr } = await octokit.pulls.get({
    owner,
    repo: repoName,
    pull_number: prNumber,
  });

  return {
    merged: pr.merged,
    closed: pr.state === 'closed',
    mergedAt: pr.merged_at,
  };
}
