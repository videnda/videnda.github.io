// Everything that depends on GitHub is in this file: one file in one private repository.

const API = 'https://api.github.com/repos/';
const FILE = 'videnda.json';

export class GitHubError extends Error {
  constructor(message, reason) {
    super(message);
    this.reason = reason;
  }
}

/** Only tokens limited to chosen repositories are accepted. The older kind (ghp_…) opens far too much. */
export const isToken = (text) => /^github_pat_\w{20,}$/.test(text);

/** Reads "owner/name" or a repository's address. Returns null if it is neither. */
export function parseRepository(text) {
  const match = /^(?:https:\/\/github\.com\/)?([\w-]+)\/([\w.-]+?)(?:\.git)?\/?$/.exec(text.trim());
  return match ? `${match[1]}/${match[2]}` : null;
}

export function createRemote({ repository, token }) {
  return { check, read, write };

  async function call(path, options = {}) {
    let response;
    try {
      response = await fetch(API + repository + path, {
        ...options,
        cache: 'no-store', // an old copy from the browser's memory would cause needless conflicts
        headers: { Accept: 'application/vnd.github+json', Authorization: `Bearer ${token}`, 'X-GitHub-Api-Version': '2022-11-28' },
      });
    } catch {
      throw new GitHubError('GitHub could not be reached. Changes are kept on this device and sent later.', 'network');
    }
    const body = await response.json().catch(() => ({}));
    return { status: response.status, body, limited: response.headers.get('x-ratelimit-remaining') === '0' };
  }

  /** Refuses a public repository: the file shows what the owner watches. */
  async function check() {
    const answer = await call('');
    if (answer.status !== 200) throw explain(answer);
    if (answer.body.private !== true) throw new GitHubError('This repository is public. Use a private one, or anyone could see what you watch.', 'public');
  }

  /** Returns { text, version }. Both are null if the file does not exist yet. */
  async function read() {
    const answer = await call(`/contents/${FILE}`);
    if (answer.status === 404) {
      await check(); // tells "no file yet" apart from "no access"
      return { text: null, version: null, size: 0 };
    }
    if (answer.status !== 200) throw explain(answer);
    const { content, encoding, sha, size } = answer.body;
    if (encoding !== 'base64' || (!content && size > 0)) {
      throw new GitHubError('The sync file has become too large to read (over 1 MB). Nothing was changed.', 'tooLarge');
    }
    const bytes = Uint8Array.from(atob(content.replace(/\s/g, '')), (c) => c.charCodeAt(0));
    return { text: new TextDecoder().decode(bytes), version: sha, size };
  }

  /** Returns false if the file changed in the meantime: read it again, combine, and retry. */
  async function write(text, version) {
    let binary = '';
    for (const byte of new TextEncoder().encode(text)) binary += String.fromCharCode(byte);
    const answer = await call(`/contents/${FILE}`, {
      method: 'PUT',
      body: JSON.stringify({ message: 'Update', content: btoa(binary), ...(version ? { sha: version } : {}) }),
    });
    if (answer.status === 200 || answer.status === 201) return true;
    // 422 without a version: another device created the file a moment ago.
    if (answer.status === 409 || (answer.status === 422 && !version)) return false;
    throw explain(answer);
  }
}

function explain({ status, limited }) {
  if (status === 401) return new GitHubError('GitHub no longer accepts the token. It may have expired or been removed. Create a new one and enter it in Settings.', 'token');
  if (status === 429 || (status === 403 && limited)) return new GitHubError('GitHub received too many requests. Sync continues later by itself.', 'busy');
  if (status === 403) return new GitHubError('The token may not change this repository. It needs "Contents: Read and write".', 'rights');
  if (status === 404) return new GitHubError('GitHub cannot find this repository with this token. Check the name, and that the token includes it.', 'notFound');
  if (status >= 500) return new GitHubError('GitHub has a problem at the moment. Changes are kept on this device and sent later.', 'server');
  return new GitHubError(`GitHub refused the request (${status}).`, `HTTP ${status}`);
}
