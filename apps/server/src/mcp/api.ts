/**
 * The MCP tools call the app's own REST API, in-process, as the token's user: every role check, validation
 * and player projection is the one the web app gets. Only the calls the tools need are allowed; tokens never
 * reach accounts, invites, members, imports or exports.
 */
import type { Hono } from 'hono';
import { internalAuth, type AppEnv, type InternalAuth } from '../auth/session';

const ID = '[^/?#]+';
// Only the reads of the trash (`GET /campaigns/:cid/trash`, `GET /campaigns/:cid/properties/trash`) are allowed. The page and
// property purges (`DELETE .../pages/:pid/purge`, `DELETE .../properties/:id/purge`) are deliberately absent: a purge is
// irreversible, so it never becomes available to assistants.
const ROUTES: [string, RegExp][] = [
  ['GET', new RegExp(`^/api/campaigns(/${ID}(/(pages|properties|search|members|encounters|inventory)(/${ID})?)?)?$`)],
  ['GET', new RegExp(`^/api/campaigns/${ID}/trash$`)],
  // Page history (task N1.5): exactly the list, one revision and the restore of one page. The revision is a strict integer, so
  // `history/1/../x` or `history/1x` never match. The REST layer lets only game masters through (players get 403) and a read token
  // cannot POST; there is no route to prune or delete revisions, and none is added here.
  ['GET', new RegExp(`^/api/campaigns/${ID}/pages/${ID}/history(/-?\\d{1,15})?$`)],
  // Characters (task C6.1): exactly the sheet read and the level-up apply the two tools need. The PDF export
  // (sheet.pdf), the sheet writes (PATCH/PUT .../sheet), the level-up preview and undo and the rest route
  // (C3.4) stay off — characters.test.ts proves none of them match, so an assistant never exports a PDF or
  // writes around the validator. The `$` anchor is what keeps `sheet.pdf`, `level-up/preview` and
  // `level-up/undo` out.
  ['GET', new RegExp(`^/api/campaigns/${ID}/pages/${ID}/sheet$`)],
  ['POST', new RegExp(`^/api/campaigns/${ID}/pages/${ID}/level-up$`)],
  // Characters (1.6.3, D41/OD3): the standalone re-prepare — exactly the one route the reprepare_character
  // tool needs (wholesale per-class lists under the server-enforced per-class gate, no rest taken). The
  // sheet writes (PATCH/PUT .../sheet) and the rest route stay off: an assistant never writes a whole
  // build or takes a rest through the back door. The `$` anchor keeps `reprepare/x` out.
  ['POST', new RegExp(`^/api/campaigns/${ID}/pages/${ID}/reprepare$`)],
  ['GET', /^\/api\/reference\/(search|autocomplete\/[a-z]+)$/],
  ['GET', new RegExp(`^/api/homebrew/(sources(/${ID}(/entities)?)?|entities/${ID})$`)],
  // `trash` (the trash list) and `export` (a file download) are fixed routes, not template ids. The id here may hold no
  // whitespace or control character, so `trash\n` cannot slip past the lookahead; `/:id/purge` never matches (ids have no slash).
  ['GET', new RegExp(`^/api/templates(/(?!(?:trash|export)$)[^/?#\\s\\x00-\\x1f]+)?$`)],
  ['POST', new RegExp(`^/api/campaigns/${ID}/(pages(/from-template|/${ID}/(move|restore))?|properties(/${ID}/restore)?|encounters|inventory/(items|coins))$`)],
  ['POST', new RegExp(`^/api/homebrew/(sources(/${ID}/entities)?|entities/${ID}/restore)$`)],
  ['POST', new RegExp(`^/api/campaigns/${ID}/pages/${ID}/history/-?\\d{1,15}/restore$`)],
  ['POST', /^\/api\/templates$/],
  ['PATCH', new RegExp(`^/api/campaigns/${ID}/(pages|properties|encounters|inventory/items)/${ID}$`)],
  ['PATCH', new RegExp(`^/api/homebrew/sources/${ID}$`)],
  ['PUT', new RegExp(`^/api/(homebrew/entities|templates)/${ID}$`)],
  ['PUT', new RegExp(`^/api/homebrew/sources/${ID}/shares$`)],
  ['DELETE', new RegExp(`^/api/campaigns/${ID}/(pages|properties|encounters|inventory/items)/${ID}$`)],
  ['DELETE', new RegExp(`^/api/(homebrew/entities|templates)/${ID}$`)],
];

/** Whether the MCP tools may call this method and path (tests prove accounts and admin routes never match). */
export const isAllowed = (method: string, url: string) => ROUTES.some(([m, re]) => m === method && re.test(url));

/** A refused or failed API call, with the API's own explanation. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly body: unknown,
  ) {
    super(message);
  }
}

/**
 * Test hook (set by tests only; null in production): runs before every internal request the MCP tools make,
 * so a test can stage a concurrent save between a tool's refetch and its patch — a deterministic 409
 * without a timing race (1.7.1 T3). The object stays module-private: production code gets no mutable
 * handle, only the explicitly test-named setter below (AppSec 1.7.1 review minor).
 */
const apiTestHook: { beforeRequest: ((method: string, url: string) => void | Promise<void>) | null } = { beforeRequest: null };

/** Test-only: install (or clear, with null) the hook that runs before every internal tool request. */
export function __setApiTestHook(hook: ((method: string, url: string) => void | Promise<void>) | null): void {
  apiTestHook.beforeRequest = hook;
}

/** Builds an API path, encoding every value so ids from the model can't change the path; `.` and `..` segments are rejected. */
export function path(strings: TemplateStringsArray, ...values: (string | number)[]): string {
  return strings.reduce((out, s, i) => {
    if (i >= values.length) return out + s;
    const v = String(values[i]);
    // encodeURIComponent leaves '.' and '..' alone, and a URL parser then resolves them: refuse for every tool
    if (v === '.' || v === '..') throw new Error('Invalid id');
    return out + s + encodeURIComponent(v);
  }, '');
}

type Issue = { path?: string; message?: string; field?: string | null };
const issueText = (i: Issue) => (i.path ? `${i.path}: ${i.message}` : i.field ? `${i.field}: ${i.message}` : String(i.message));

function describe(status: number, body: unknown): string {
  const b = (body ?? {}) as { error?: string; issues?: Issue[]; details?: unknown };
  const parts = [b.error ?? `Request failed (${status})`];
  if (b.issues?.length) parts.push(b.issues.map(issueText).join('; '));
  const details = b.details as { errors?: Issue[]; warnings?: Issue[]; current?: { revision?: number }; currentRevision?: number } | Issue[] | undefined;
  // Homebrew validation
  if (details && !Array.isArray(details)) {
    if (details.errors?.length) parts.push(`errors: ${details.errors.map(issueText).join('; ')}`);
    if (details.warnings?.length) parts.push(`warnings: ${details.warnings.map(issueText).join('; ')}`);
  }
  // Character build errors (C6.1): the details are the validator's error list itself
  if (Array.isArray(details) && details.length) parts.push(details.map(issueText).join('; '));
  // Edited elsewhere in the meantime
  const current = details && !Array.isArray(details) ? (details.current?.revision ?? details.currentRevision) : undefined;
  if (current !== undefined) parts.push(`it is now at revision ${current}; read it again`);
  return parts.join(' — ');
}

export class Api {
  constructor(
    private readonly app: Hono<AppEnv>,
    readonly auth: InternalAuth,
  ) {}

  async request<T>(method: string, url: string, body?: unknown, query?: Record<string, string | number | undefined>): Promise<T> {
    if (!isAllowed(method, url)) throw new ApiError(403, `Not available to AI assistants: ${method} ${url}`, null);
    await apiTestHook.beforeRequest?.(method, url);
    const params = new URLSearchParams(Object.entries(query ?? {}).flatMap(([k, v]): [string, string][] => (v === undefined || v === '' ? [] : [[k, String(v)]])));
    const target = `http://internal${url}${params.size ? `?${params}` : ''}`;
    const res = await this.app.request(
      target,
      { method, ...(body === undefined ? {} : { body: JSON.stringify(body), headers: { 'content-type': 'application/json' } }) },
      internalAuth(this.auth),
    );
    if (res.status === 204) return null as T;
    const text = await res.text();
    let json: unknown;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      json = text;
    }
    if (!res.ok) throw new ApiError(res.status, describe(res.status, json), json);
    return json as T;
  }

  get<T>(url: string, query?: Record<string, string | number | undefined>) {
    return this.request<T>('GET', url, undefined, query);
  }
  post<T>(url: string, body: unknown = {}, query?: Record<string, string | number | undefined>) {
    return this.request<T>('POST', url, body, query);
  }
  patch<T>(url: string, body: unknown) {
    return this.request<T>('PATCH', url, body);
  }
  put<T>(url: string, body: unknown) {
    return this.request<T>('PUT', url, body);
  }
  delete<T>(url: string) {
    return this.request<T>('DELETE', url);
  }
}
