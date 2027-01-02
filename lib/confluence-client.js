const axios = require('axios');
const fs = require('fs');
const https = require('https');
const path = require('path');
const { isDeepStrictEqual } = require('util');
const FormData = require('form-data');
const { htmlparser2: { Parser, DomHandler } } = require('./html-dependencies');
const { decodeHTML } = require('entities');
const MacroConverter = require('./macro-converter');
const { resolvePlantumlFormat } = require('./plantuml-format');
const { htmlToMarkdown, NAMED_ENTITIES } = require('./html-to-markdown');
const { RequestGate } = require('./request-gate');
const { storageSelectionText } = require('./storage-selection-text');
const { storageToText } = require('./storage-to-text');
const { isJsonMode } = require('./output');

const WRITE_FORMATS = ['auto', 'storage', 'html', 'markdown'];
const PAGE_LINK_LOOKUP_CONCURRENCY = 10;
const RETRY_SAFE_METHODS = new Set(['get', 'head', 'options']);
const MAX_RETRY_DELAY_MS = 60000;
// Throttled responses that are not evidence against a request (it was part of
// a burst that was already in flight, or the server kept serving others) do
// not use up its retries; this caps how many of those it may ride out, as
// many as its own retries, so a path that is always refused fails after the
// same number of attempts as before.
// New 429s without a Retry-After, beyond what one request would retry, before
// the gate gives up (see RequestGate).
const EXTRA_FRESH_THROTTLES = 4;

function buildSiteUrl(siteUrl, path) {
  if (!siteUrl) {
    return null;
  }

  try {
    const base = new URL(siteUrl);
    const normalizedPath = path && !path.startsWith('/') ? `/${path}` : (path || '');
    const basePath = base.pathname.replace(/\/+$/, '');
    const pathIncludesBase = basePath && basePath !== '/'
      && (normalizedPath === basePath || normalizedPath.startsWith(`${basePath}/`));
    base.pathname = pathIncludesBase
      ? normalizedPath
      : `${basePath}${normalizedPath}` || '/';
    return base.toString();
  } catch {
    return null;
  }
}

async function returnNullForNotFound(request) {
  try {
    return await request();
  } catch (error) {
    if (error.response?.status === 404) {
      return null;
    }
    throw error;
  }
}

const escapeXmlText = (value) => String(value)
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;');

const escapeXmlAttribute = (value) => escapeXmlText(value).replace(/"/g, '&quot;');

const findDirectChild = (node, name) => (node.children || [])
  .find(child => child.type === 'tag' && child.name === name);

const isSemanticMacroPageReference = (node) => {
  const parameter = node.parent;
  const macro = parameter?.parent;
  if (parameter?.name !== 'ac:parameter' || macro?.name !== 'ac:structured-macro') {
    return false;
  }

  const macroName = macro.attribs?.['ac:name'];
  const parameterName = parameter.attribs?.['ac:name'];
  return ((macroName === 'include' || macroName === 'excerpt-include') && parameterName === '')
    || (macroName === 'include-shared-block' && parameterName === 'page');
};

const readElementContents = (source, node) => {
  const children = node && node.children;
  if (!children || children.length === 0) {
    return '';
  }

  const first = children[0];
  const last = children[children.length - 1];
  if (!Number.isInteger(first.startIndex) || !Number.isInteger(last.endIndex)) {
    return '';
  }

  return source.slice(first.startIndex, last.endIndex + 1);
};

const parseDocumentWithExplicitClosures = (source) => {
  const options = {
    xmlMode: true,
    decodeEntities: false,
    recognizeSelfClosing: true,
    withStartIndices: true,
    withEndIndices: true
  };
  const explicitlyClosedNodes = new WeakSet();
  const handler = new DomHandler(undefined, options);
  const closeTag = handler.onclosetag.bind(handler);
  handler.onclosetag = (name, isImplied) => {
    const node = handler.tagStack[handler.tagStack.length - 1];
    if (!isImplied) {
      explicitlyClosedNodes.add(node);
    }
    closeTag(name, isImplied);
  };
  new Parser(handler, options).end(source);
  return { document: handler.root, explicitlyClosedNodes };
};

function getUrlPathname(value, baseUrl) {
  try {
    return new URL(value, baseUrl).pathname;
  } catch {
    return null;
  }
}

/**
 * Decode a Confluence tiny link code (e.g. `/x/<code>`) into a page ID.
 * Confluence builds the code by base64-encoding the page ID as an 8-byte
 * little-endian integer, swapping `/` for `-` and `+` for `_`, and stripping
 * trailing `A`s and `=` padding.
 * @param {string} code - Tiny link code
 * @returns {string|null} Page ID, or null if the code cannot be decoded
 */
function decodeTinyLinkCode(code) {
  // Page IDs are 64-bit integers.
  // When encoded to base64, they use up to 11 characters (plus trailing `=`).
  if (!/^[A-Za-z0-9_-]{1,11}$/.test(code)) {
    return null;
  }

  const base64 = code.replace(/-/g, '/').replace(/_/g, '+').padEnd(11, 'A');
  const id = Buffer.from(base64, 'base64').readBigUInt64LE();
  return id > 0n ? id.toString() : null;
}

function createSemaphore(limit) {
  let active = 0;
  const waiters = [];
  return {
    async acquire() {
      if (active < limit) {
        active++;
        return;
      }
      await new Promise(resolve => waiters.push(resolve));
    },
    release() {
      if (waiters.length > 0) {
        const next = waiters.shift();
        next();
      } else {
        active--;
      }
    }
  };
}

class ConfluenceClient {
  constructor(config) {
    this.domain = config.domain;
    this.siteUrl = typeof config.siteUrl === 'string' ? config.siteUrl.trim() : undefined;
    const rawProtocol = (config.protocol || 'https').trim().toLowerCase();
    const allowInsecureHttp = config.allowInsecureHttp === true || process.env.CONFLUENCE_ALLOW_INSECURE_HTTP === 'true';
    if (rawProtocol === 'http' && !allowInsecureHttp && !isJsonMode()) {
      console.warn('Warning: HTTP protocol disabled by default to avoid sending credentials in plaintext. Falling back to HTTPS. Set allowInsecureHttp to override.');
    }
    this.protocol = (rawProtocol === 'http' && allowInsecureHttp) ? 'http' : 'https';
    this.token = config.token;
    this.email = config.email;
    this.cookie = config.cookie;
    this.authType = (config.authType || (this.email ? 'basic' : 'bearer')).toLowerCase();
    this.forceCloud = !!config.forceCloud;
    this.pageApi = String(config.pageApi || process.env.CONFLUENCE_PAGE_API || '').trim().toLowerCase() || 'auto';
    if (!['auto', 'v1', 'v2'].includes(this.pageApi)) {
      throw new Error(`Invalid page API "${this.pageApi}" (CONFLUENCE_PAGE_API / pageApi): use auto, v1 or v2.`);
    }
    this._v1PageApiGone = false;
    this._spacesById = new Map();
    this._spacesByKey = new Map();
    this.mtls = config.mtls;
    this.apiPath = this.sanitizeApiPath(config.apiPath);
    this.webUrlPrefix = this.apiPath.includes('/wiki/') ? '/wiki' : '';
    this.baseURL = `${this.protocol}://${this.domain}${this.apiPath}`;
    this.converter = new MacroConverter({
      isCloud: this.isCloud(),
      webUrlPrefix: this.webUrlPrefix,
      buildUrl: (pathOrUrl) => this.buildWebUrl(pathOrUrl),
      linkStyle: config.linkStyle,
      plantumlFormat: config.plantumlFormat,
    });
    this.markdown = this.converter.markdown;

    const headers = {
      'Content-Type': 'application/json',
      ...this.buildAuthHeaders()
    };

    const clientOptions = {
      baseURL: this.baseURL,
      headers
    };
    const httpsAgent = this.buildHttpsAgent();
    if (httpsAgent) {
      clientOptions.httpsAgent = httpsAgent;
    }

    this.client = axios.create(clientOptions);

    this.maxRetries = 3;
    this.retryBaseDelayMs = 1000;

    // Shared across every request this client makes, so a throttled response
    // slows them all down instead of each retrying in lockstep.
    this.gate = new RequestGate();
    this.client.interceptors.request.use(async config => {
      await this.gate.acquire(config);
      return config;
    });

    this.client.interceptors.response.use(
      response => {
        this.gate.reportSuccess();
        return response;
      },
      async error => {
        const requestConfig = error.config;
        const status = error.response?.status;
        // 429 means the server rejected the request before processing, so
        // any method is safe to replay. A 503 can arrive after a proxy or
        // backend already applied a write, so only retry read methods.
        const retryable = status === 429 ||
          (status === 503 && RETRY_SAFE_METHODS.has((requestConfig?.method || '').toLowerCase()));
        if (
          requestConfig &&
          retryable &&
          // A stream body is consumed on first send and cannot be replayed
          typeof requestConfig.data?.pipe !== 'function'
        ) {
          const attempt = requestConfig.__retryCount || 0;
          const free = requestConfig.__freeRetries || 0;
          if (attempt < this.maxRetries && free < this.maxRetries) {
            if (status !== 429) {
              requestConfig.__retryCount = attempt + 1;
              await this.sleep(this.retryDelayMs(error.response, attempt));
              return this.client.request(requestConfig);
            }
            // A 429 is shared with every other request of this client: the
            // gate paces their starts and honors a positive Retry-After for
            // all of them. The backoff grows with new 429s seen by the whole
            // client but never past what one request would reach on its
            // own. A rejection from a burst this request was already part of,
            // or while the server was still serving others, waits like the
            // rest but keeps its retries, and once the gate opens its circuit
            // (a run of new 429s with no success) nothing more is retried.
            const level = this.gate.level;
            const pauseMs = this.retryAfterMs(error.response);
            const { retry, fresh, progressed, until } = this.gate.reportThrottle(requestConfig, {
              pauseMs,
              // A server that names the wait is believed after as many
              // failures as one request would have given up on. Without one
              // the spacing needs a few doublings to find the server's pace.
              maxFresh: this.maxRetries + (pauseMs > 0 ? 1 : EXTRA_FRESH_THROTTLES)
            });
            if (retry) {
              if (fresh && !progressed) {
                requestConfig.__retryCount = attempt + 1;
              } else {
                requestConfig.__freeRetries = free + 1;
              }
              const exponent = Math.min(level, Math.max(0, this.maxRetries - 1));
              await this.sleep(this.retryDelayMs(error.response, exponent));
              this.gate.expire(until);
              return this.client.request(requestConfig);
            }
          }
        }
        const isV2Request = /\/api\/v2\//.test(error.config?.url || '');
        if (isV2Request && error.response?.status === 403) {
          error.message = [
            error.message,
            'The token may lack a granular scope for this Confluence v2 endpoint (for example read:page:confluence, write:page:confluence, delete:page:confluence, read:space:confluence, read:content.metadata:confluence, read:hierarchical-content:confluence). See the README for the scopes each command needs.'
          ].join('\n');
        }
        if (error.response?.status === 401) {
          const hints = ['Authentication failed (401 Unauthorized).'];
          if (this.isScopedToken()) {
            hints.push(
              'You are using a scoped API token (api.atlassian.com). Please verify:',
              isV2Request
                ? '  - Your token has the granular scopes this command needs on the Confluence v2 API (e.g., read:page:confluence, write:page:confluence, delete:page:confluence, read:space:confluence, read:content.metadata:confluence, read:hierarchical-content:confluence); a missing scope can also be reported as 401'
                : '  - Your token has the required scopes (e.g., read:confluence-content.all, read:confluence-content.summary, read:confluence-space.summary, read:hierarchical-content:confluence)',
              '  - Your Cloud ID in the API path is correct',
              '  - Your email matches the account that created the token',
              'See: https://developer.atlassian.com/cloud/confluence/scopes-for-oauth-2-3LO-and-forge-apps/'
            );
          } else if (this.authType === 'basic' && this.isCloud()) {
            hints.push(
              'Please verify your email and API token are correct.',
              'Generate a token at: https://id.atlassian.com/manage-profile/security/api-tokens'
            );
          } else if (this.authType === 'basic') {
            hints.push(
              'Please verify your username and password are correct.'
            );
          } else if (this.authType === 'mtls') {
            hints.push(
              'Please verify your client certificate, client key, and CA certificate are correct and trusted by the server.'
            );
          } else if (this.authType === 'cookie') {
            hints.push(
              'Please verify your cookie is valid and not expired.',
              'You may need to re-authenticate through your Enterprise SSO to get a fresh cookie.'
            );
          } else if (this.authType === 'none') {
            hints.push(
              'No credentials are sent by the CLI in this mode — auth is expected from a reverse proxy.',
              'Verify the proxy is reachable and is injecting a valid Authorization header.'
            );
          } else {
            hints.push(
              'Please verify your personal access token is valid and not expired.'
            );
          }
          error.message = hints.join('\n');
        }
        return Promise.reject(error);
      }
    );
  }

  setPlantumlFormat(plantumlFormat) {
    this.converter.plantumlFormat = resolvePlantumlFormat({ plantumlFormat });
  }

  isCloud() {
    return this.isScopedToken() || (this.domain && this.domain.trim().toLowerCase().endsWith('.atlassian.net')) || this.forceCloud;
  }

  isScopedToken() {
    const d = (this.domain || '').trim().toLowerCase();
    return d === 'api.atlassian.com' || this.apiPath?.includes('/ex/confluence/');
  }

  sanitizeApiPath(rawPath) {
    const fallback = '/rest/api';
    const value = (rawPath || '').trim();

    if (!value) {
      return fallback;
    }

    const withoutLeading = value.replace(/^\/+/, '');
    const normalized = `/${withoutLeading}`.replace(/\/+$/, '');
    return normalized || fallback;
  }

  buildBasicAuthHeader() {
    if (!this.email) {
      throw new Error('Basic authentication requires an email address or username.');
    }

    const encodedCredentials = Buffer.from(`${this.email}:${this.token}`).toString('base64');
    return `Basic ${encodedCredentials}`;
  }

  buildAuthHeader() {
    if (this.authType === 'mtls' || this.authType === 'cookie' || this.authType === 'none') {
      return null;
    }

    if (!this.token) {
      throw new Error(`Authentication type "${this.authType}" requires a token or password.`);
    }

    return this.authType === 'basic' ? this.buildBasicAuthHeader() : `Bearer ${this.token}`;
  }

  buildAuthHeaders() {
    const headers = {};
    const authHeader = this.buildAuthHeader();
    if (authHeader) {
      headers.Authorization = authHeader;
    }
    // A cookie can be sent alongside any other auth type (not just `cookie`
    // auth), which supports reverse-proxy/SSO gateways (e.g. F5 BIG-IP APM)
    // that require their own session cookie in addition to an
    // application-level Bearer/Basic credential. `none` stays credential-free
    // (authentication is entirely the reverse proxy's responsibility).
    if (this.authType !== 'none' && this.cookie) {
      headers.Cookie = this.cookie;
    }
    return headers;
  }

  buildHttpsAgent() {
    if (this.protocol !== 'https' || !this.mtls) {
      return null;
    }

    const options = {};

    if (this.mtls.caCert) {
      if (!fs.existsSync(this.mtls.caCert)) {
        throw new Error(`CA certificate file not found: ${this.mtls.caCert}`);
      }
      options.ca = fs.readFileSync(this.mtls.caCert);
    }
    if (this.mtls.clientCert) {
      if (!fs.existsSync(this.mtls.clientCert)) {
        throw new Error(`Client certificate file not found: ${this.mtls.clientCert}`);
      }
      options.cert = fs.readFileSync(this.mtls.clientCert);
    }
    if (this.mtls.clientKey) {
      if (!fs.existsSync(this.mtls.clientKey)) {
        throw new Error(`Client key file not found: ${this.mtls.clientKey}`);
      }
      // Warn if private key file is readable by others (Unix only)
      if (process.platform !== 'win32') {
        try {
          const keyStats = fs.statSync(this.mtls.clientKey);
          const keyMode = keyStats.mode & 0o777;
          if ((keyMode & 0o077) && !isJsonMode()) {
            console.error(
              `Warning: Client key file "${this.mtls.clientKey}" has mode ${keyMode.toString(8)}. ` +
              'Private keys should not be readable by other users (recommended: 0600). ' +
              `Fix with: chmod 600 "${this.mtls.clientKey}"`
            );
          }
        } catch {
          // Ignore stat errors — the read below will surface them
        }
      }
      options.key = fs.readFileSync(this.mtls.clientKey);
    }

    if (Object.keys(options).length === 0) {
      return null;
    }

    return new https.Agent(options);
  }

  /**
   * Extract page ID from URL or return the ID if it's already a number
   */
  async extractPageId(pageIdOrUrl) {
    if (typeof pageIdOrUrl === 'number' || /^\d+$/.test(pageIdOrUrl)) {
      return pageIdOrUrl;
    }

    // Check if it's a Confluence URL, possibly without the scheme or host
    if (pageIdOrUrl.includes(this.domain) || pageIdOrUrl.startsWith('/')) {
      // Extract pageId from URL parameter
      const pageIdMatch = pageIdOrUrl.match(/pageId=(\d+)/);
      if (pageIdMatch) {
        return pageIdMatch[1];
      }

      const prettyMatch = pageIdOrUrl.match(/\/pages\/(\d+)(?:[/?#]|$)/);
      if (prettyMatch) {
        return prettyMatch[1];
      }

      // Handle tiny links (<context path>/x/<code>)
      const tinyLinkMatch = getUrlPathname(pageIdOrUrl, this.configuredOrigin())?.match(/\/x\/([A-Za-z0-9_-]+)\/?$/);
      if (tinyLinkMatch) {
        const decodedId = decodeTinyLinkCode(tinyLinkMatch[1]);
        if (decodedId) {
          return decodedId;
        }

        // Resolving the tiny link sends the URL through the authenticated
        // client, and the substring check above also matches look-alike hosts
        // (e.g. "<domain>.attacker.example") and http:// downgrades. Refuse to
        // send credentials anywhere but the configured origin. Mirrors the
        // rawRequest/download guards. Host-less paths resolve against the
        // configured origin, not the API baseURL.
        const origin = this.configuredOrigin();
        const tinyUrl = origin && pageIdOrUrl.startsWith('/')
          ? new URL(pageIdOrUrl, origin).href
          : pageIdOrUrl;
        this.assertSameOrigin(tinyUrl);
        try {
          const response = await this.client.get(tinyUrl, {
            maxRedirects: 0,
            validateStatus: (status) => status >= 300 && status < 400
          });
          const redirectUrl = response.headers.location;
          if (redirectUrl) {
            return this.extractPageId(redirectUrl);
          }
        } catch (error) {
          if (error.response && error.response.headers && error.response.headers.location) {
            return this.extractPageId(error.response.headers.location);
          }
        }
        throw new Error(`Could not resolve page ID from tiny link: ${pageIdOrUrl}`);
      }

      // Handle display URLs - search by space and title
      const displayMatch = pageIdOrUrl.match(/\/display\/([^/]+)\/(.+)/);
      if (displayMatch) {
        const spaceKey = displayMatch[1];
        // Confluence friendly URLs for child pages might look like /display/SPACE/Parent/Child
        // We only want the last part as the title
        const urlPath = displayMatch[2];
        const lastSegment = urlPath.split('/').pop();

        // Confluence uses + for spaces in URL titles, but decodeURIComponent doesn't convert + to space
        const rawTitle = lastSegment.replace(/\+/g, '%20');
        const title = decodeURIComponent(rawTitle);

        try {
          const matchId = await this.viaPageApi(
            async () => {
              const response = await this.client.get('/content', {
                params: {
                  spaceKey: spaceKey,
                  title: title,
                  limit: 1
                }
              });
              return response.data.results?.[0]?.id;
            },
            async () => (await this.findPagesByTitleV2(spaceKey, title, 1))[0]?.id
          );
          if (matchId) {
            return matchId;
          }
        } catch (error) {
          // Ignore error and fall through
          if (!isJsonMode()) {
            const status = error?.response?.status;
            const statusSuffix = Number.isInteger(status) ? ` (HTTP ${status})` : '';
            console.error(`Error resolving page ID from display URL${statusSuffix}.`);
          }
        }

        throw new Error(`Could not resolve page ID from display URL: ${pageIdOrUrl}`);
      }
    }

    return pageIdOrUrl;
  }

  /**
   * Extract referenced attachment filenames from HTML content
   * @param {string} htmlContent - HTML content in storage format
   * @returns {Set<string>} Set of referenced attachment filenames
   */
  extractReferencedAttachments(htmlContent) {
    const referenced = new Set();
    
    // Extract from ac:image with ri:attachment
    const imageRegex = /<ac:image[^>]*>[\s\S]*?<ri:attachment\s+ri:filename="([^"]+)"[^>]*\/?>[\s\S]*?<\/ac:image>/g;
    let match;
    while ((match = imageRegex.exec(htmlContent)) !== null) {
      referenced.add(match[1]);
    }
    
    // Extract from view-file macro
    const viewFileRegex = /<ac:structured-macro ac:name="view-file"[^>]*>[\s\S]*?<ri:attachment\s+ri:filename="([^"]+)"[^>]*\/?>[\s\S]*?<\/ac:structured-macro>/g;
    while ((match = viewFileRegex.exec(htmlContent)) !== null) {
      referenced.add(match[1]);
    }
    
    // Extract from any ri:attachment references
    const attachmentRegex = /<ri:attachment\s+ri:filename="([^"]+)"[^>]*\/?>/g;
    while ((match = attachmentRegex.exec(htmlContent)) !== null) {
      referenced.add(match[1]);
    }
    
    return referenced;
  }

  /**
   * Extract the storage body value from a content API response, throwing a clear
   * error when the content has no body (e.g. a folder or unsupported content type).
   * @param {object} data - The `response.data` from a /content/:id request
   * @param {string} pageId - The content ID, used in the error message
   * @returns {string} The storage representation HTML
   * @throws {Error} When the content has no storage body
   */
  requireStorageBody(data, pageId) {
    const value = data?.body?.storage?.value;
    if (value === undefined || value === null) {
      throw new Error(`Page ${pageId} has no readable body (it may be a folder or an unsupported content type).`);
    }
    return value;
  }

  /**
   * Read a Confluence page content
   * @param {string} pageIdOrUrl - Page ID or URL
   * @param {string} format - Output format: 'text', 'html', 'storage', or 'markdown'
   * @param {object} options - Additional options
   * @param {boolean} options.resolveUsers - Whether to resolve userkeys to display names (default: true for markdown)
   * @param {boolean} options.resolvePageLinks - Whether to replace resolvable Confluence page links with absolute URLs (default: true for markdown)
   * @param {boolean} options.extractReferencedAttachments - Whether to extract referenced attachments (default: false)
   * @throws {Error} When the target content has no storage body
   */
  async readPage(pageIdOrUrl, format = 'text', options = {}) {
    const pageId = await this.extractPageId(pageIdOrUrl);
    const shouldResolvePageLinks = format === 'markdown' && options.resolvePageLinks !== false;
    
    const content = await this.fetchContent(
      pageId,
      shouldResolvePageLinks ? 'body.storage,space' : 'body.storage'
    );

    let htmlContent = this.requireStorageBody(content, pageId);

    // Extract referenced attachments if requested
    if (options.extractReferencedAttachments) {
      this._referencedAttachments = this.extractReferencedAttachments(htmlContent);
    }
    
    if (format === 'html' || format === 'storage') {
      return htmlContent;
    }
    
    if (format === 'markdown') {
      // Resolve userkeys to display names before converting to markdown
      const resolveUsers = options.resolveUsers !== false;
      if (resolveUsers) {
        const { html: resolvedHtml } = await this.resolveUserKeysInHtml(htmlContent);
        htmlContent = resolvedHtml;
      }
      
      // Resolve page links to full URLs
      if (shouldResolvePageLinks) {
        htmlContent = await this.resolvePageLinksInHtml(
          htmlContent,
          content.space?.key,
          content._links?.base
        );
      }
      
      // Resolve children macro to child pages list
      htmlContent = await this.resolveChildrenMacro(htmlContent, pageId);
      
      return this.storageToMarkdown(htmlContent);
    }
    
    // Convert HTML to text
    return storageToText(htmlContent, {
      wordwrap: 80,
      selectors: [
        { selector: 'h1', options: { uppercase: false } },
        { selector: 'h2', options: { uppercase: false } },
        { selector: 'h3', options: { uppercase: false } },
        { selector: 'table', options: { uppercaseHeaderCells: false } }
      ]
    });
  }

  /**
   * Get page information
   */
  async getPageInfo(pageIdOrUrl) {
    const pageId = await this.extractPageId(pageIdOrUrl);
    
    const content = await this.fetchContent(pageId, 'space,history,version,ancestors');

    return this.normalizePage(content);
  }

  /**
   * Escape a string for safe use inside a CQL double-quoted literal.
   * Only escapes characters that can break out of the literal: backslash and
   * double quote. Wildcards (*, ?) and fuzzy (~) are left as-is so existing
   * search semantics are preserved.
   */
  escapeCql(str) {
    if (typeof str !== 'string') {
      return '';
    }
    return str
      .replace(/\\/g, '\\\\')
      .replace(/"/g, '\\"');
  }

  /**
   * Search for pages
   */
  async search(query, limit = 10, rawCql = false, start = 0) {
    const cql = rawCql ? query : `text ~ "${this.escapeCql(query)}"`;
    const response = await this.client.get('/search', {
      params: {
        cql,
        limit,
        start
      }
    });

    return response.data.results.map(result => {
      // Handle different result structures
      const content = result.content || result;
      return {
        id: content.id || 'Unknown',
        title: content.title || 'Untitled',
        type: content.type || 'Unknown',
        excerpt: result.excerpt || content.excerpt || ''
      };
    }).filter(item => item.id !== 'Unknown'); // Filter out items without valid IDs
  }

  /**
   * List a single page of spaces with pagination metadata
   */
  async listSpaces(options = {}) {
    const limit = this.parsePositiveInt(options.limit, 500);
    const start = this.parsePositiveInt(options.start, 0);

    const response = await this.client.get('/space', {
      params: { limit, start }
    });

    const results = Array.isArray(response.data?.results)
      ? response.data.results.map(space => ({
        key: space.key,
        name: space.name,
        type: space.type
      }))
      : [];

    return {
      results,
      nextStart: this.parseNextStart(response.data?._links?.next)
    };
  }

  /**
   * Get metadata for one space.
   */
  async getSpaceMetadata(spaceKey) {
    const response = await this.viaPageApi(
      () => returnNullForNotFound(() => (
        this.client.get(`/space/${encodeURIComponent(spaceKey)}`)
      )),
      async () => {
        const space = await this.getSpaceByKeyV2(spaceKey);
        return space ? { data: { key: space.key, name: space.name, type: space.type } } : null;
      }
    );
    if (response === null) {
      return null;
    }
    const space = response.data;
    return { key: space.key, name: space.name, type: space.type || null };
  }

  /**
   * Get spaces, paginating through results until maxResults is reached or
   * the server stops returning a `_links.next`. Pass `null` to fetch every space.
   */
  async getSpaces(maxResults = 500, options = {}) {
    const cap = maxResults === null || maxResults === undefined
      ? null
      : this.parsePositiveInt(maxResults, 500);
    return this.viaPageApi(
      () => this.collectPaginated(
        ({ limit, start }) => this.listSpaces({ limit, start }),
        {
          maxResults: cap,
          pageSize: this.parsePositiveInt(options.pageSize, 500),
          start: this.parsePositiveInt(options.start, 0)
        }
      ),
      () => this.getSpacesV2(cap, options)
    );
  }

  /**
   * List spaces via v2, following cursor pagination until `cap` is reached.
   * v2 has no offset, so `options.start` (a v1 concept) is not supported here.
   */
  async getSpacesV2(cap, options = {}) {
    // v2 pages by opaque cursor, so an offset cannot be honoured; failing beats
    // silently returning the first page to a caller that asked for a later one.
    if (this.parsePositiveInt(options.start, 0) > 0) {
      throw new Error('options.start is not supported on the Confluence Cloud v2 API (cursor pagination).');
    }
    const pageSize = Math.min(this.parsePositiveInt(options.pageSize, 250) || 250, 250);
    const url = this.v2Url('/spaces');
    const spaces = [];
    let cursor = null;
    const seenCursors = new Set();
    do {
      if (cap !== null && spaces.length >= cap) break;
      const limit = cap === null ? pageSize : Math.min(pageSize, cap - spaces.length);
      const response = await this.client.get(url, {
        params: cursor ? { limit, cursor } : { limit }
      });
      for (const space of response.data?.results || []) {
        this.rememberSpaceV2(space);
        spaces.push({ key: space.key, name: space.name, type: space.type });
      }
      cursor = this.nextCursorV2(response, seenCursors);
    } while (cursor);
    return cap !== null ? spaces.slice(0, cap) : spaces;
  }

  /**
   * Get user information by userkey
   * @param {string} userKey - The user key (e.g., "8ad05c43962471ed0196c26107d7000c")
   * @returns {Promise<{key: string, displayName: string, username: string}>}
   */
  async getUserByKey(userKey) {
    try {
      const response = await this.client.get('/user', {
        params: { key: userKey }
      });
      return {
        key: userKey,
        displayName: response.data.displayName || response.data.username || userKey,
        username: response.data.username || ''
      };
    } catch (error) {
      // Return full userkey as fallback if user not found
      return {
        key: userKey,
        displayName: userKey,
        username: ''
      };
    }
  }

  /**
   * Resolve all userkeys in HTML to display names
   * @param {string} html - HTML content with ri:user elements
   * @returns {Promise<{html: string, userMap: Map<string, string>}>}
   */
  async resolveUserKeysInHtml(html) {
    // Extract all unique userkeys
    const userKeyRegex = /ri:userkey="([^"]+)"/g;
    const userKeys = new Set();
    let match;
    while ((match = userKeyRegex.exec(html)) !== null) {
      userKeys.add(match[1]);
    }

    if (userKeys.size === 0) {
      return { html, userMap: new Map() };
    }

    // Fetch user info for all keys in parallel; isolate per-key failures so a
    // single rejection doesn't drop display names for the rest of the page.
    const keysArray = Array.from(userKeys);
    const results = await Promise.allSettled(
      keysArray.map(key => this.getUserByKey(key))
    );

    // Build userkey -> displayName map. On rejection, fall back to the raw
    // userkey (mirrors getUserByKey's own caught-error fallback).
    const userMap = new Map();
    results.forEach((result, i) => {
      const key = keysArray[i];
      if (result.status === 'fulfilled') {
        userMap.set(result.value.key, result.value.displayName);
      } else {
        userMap.set(key, key);
      }
    });

    // Replace userkey references with display names in HTML
    let resolvedHtml = html;
    userMap.forEach((displayName, userKey) => {
      const escapedKey = userKey.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const userLinkRegex = new RegExp(
        `<ac:link>\\s*<ri:user\\s+ri:userkey="${escapedKey}"\\s*/>\\s*</ac:link>`,
        'g'
      );
      resolvedHtml = resolvedHtml.replace(userLinkRegex, () => `@${displayName}`);
    });

    return { html: resolvedHtml, userMap };
  }

  /**
   * Find a page by title and space key, return page info with URL
   * @param {string} spaceKey - Space key (e.g., "~huotui" or "TECH")
   * @param {string} title - Page title
   * @param {string} [defaultBaseUrl] - Base URL to use when the result omits one
   * @returns {Promise<{title: string, url: string} | null>}
   */
  async findPageByTitleAndSpace(spaceKey, title, defaultBaseUrl) {
    try {
      const results = await this.viaPageApi(
        async () => {
          const response = await this.client.get('/content', {
            params: {
              spaceKey: spaceKey,
              title: title,
              limit: 1
            }
          });
          return response.data.results;
        },
        () => this.findPagesByTitleV2(spaceKey, title, 1)
      );

      if (results && results.length > 0) {
        const page = results[0];
        const webui = page._links?.webui || '';
        return {
          title: page.title,
          url: webui ? this.toAbsoluteUrl(webui, page._links?.base || defaultBaseUrl) : ''
        };
      }
      return null;
    } catch (error) {
      return null;
    }
  }

  /**
   * Resolve ordinary Confluence page links in storage HTML to absolute URLs
   * @param {string} html - HTML content with ri:page elements
   * @param {string} [defaultSpaceKey] - Space key of the page containing the links
   * @param {string} [defaultBaseUrl] - Base URL of the page containing the links
   * @returns {Promise<string>} - HTML with resolvable page links replaced by anchors
   */
  async resolvePageLinksInHtml(html, defaultSpaceKey, defaultBaseUrl) {
    const { document, explicitlyClosedNodes } = parseDocumentWithExplicitClosures(html);
    const pageLinks = [];

    const nodesToVisit = [document];
    while (nodesToVisit.length > 0) {
      const node = nodesToVisit.pop();
      if (
        node.type === 'tag'
        && node.name === 'ac:link'
        && explicitlyClosedNodes.has(node)
        && !node.attribs?.['ac:anchor']
        && !isSemanticMacroPageReference(node)
      ) {
        const page = findDirectChild(node, 'ri:page');
        const title = decodeHTML(page?.attribs?.['ri:content-title'] || '');
        const spaceKey = decodeHTML(page?.attribs?.['ri:space-key'] || defaultSpaceKey || '');

        if (page && title && spaceKey && Number.isInteger(node.startIndex) && Number.isInteger(node.endIndex)) {
          const body = findDirectChild(node, 'ac:plain-text-link-body')
            || findDirectChild(node, 'ac:link-body');
          pageLinks.push({
            startIndex: node.startIndex,
            endIndex: node.endIndex,
            spaceKey,
            title,
            body: readElementContents(html, body)
          });
          continue;
        }
      }

      const children = node.children || [];
      for (let index = children.length - 1; index >= 0; index--) {
        nodesToVisit.push(children[index]);
      }
    }

    if (pageLinks.length === 0) {
      return html;
    }

    const pageLookups = new Map();
    const semaphore = createSemaphore(PAGE_LINK_LOOKUP_CONCURRENCY);
    const pagePromises = pageLinks.map(async (link) => {
      const lookupKey = `${link.spaceKey}\0${link.title}`;
      if (!pageLookups.has(lookupKey)) {
        pageLookups.set(lookupKey, (async () => {
          await semaphore.acquire();
          try {
            return await this.findPageByTitleAndSpace(link.spaceKey, link.title, defaultBaseUrl);
          } finally {
            semaphore.release();
          }
        })());
      }
      return {
        ...link,
        pageInfo: await pageLookups.get(lookupKey)
      };
    });
    
    const resolvedLinks = await Promise.all(pagePromises);
    let resolvedHtml = html;

    resolvedLinks
      .filter(link => link.pageInfo?.url)
      .sort((a, b) => b.startIndex - a.startIndex)
      .forEach(link => {
        const body = link.body || escapeXmlText(link.title);
        const replacement = `<a href="${escapeXmlAttribute(link.pageInfo.url)}">${body}</a>`;
        resolvedHtml = resolvedHtml.slice(0, link.startIndex)
          + replacement
          + resolvedHtml.slice(link.endIndex + 1);
      });

    return resolvedHtml;
  }

  /**
   * Resolve children macro to child pages list
   * @param {string} html - HTML content with children macro
   * @param {string} pageId - Page ID to get children from
   * @returns {Promise<string>} - HTML with children macro replaced by markdown list
   */
  async resolveChildrenMacro(html, pageId) {
    // Check if there's a children macro (self-closing or with closing tag)
    const childrenMacroRegex = /<ac:structured-macro\s+ac:name="children"[^>]*(?:\/>|>[\s\S]*?<\/ac:structured-macro>)/g;
    const hasChildrenMacro = childrenMacroRegex.test(html);
    
    if (!hasChildrenMacro) {
      return html;
    }

    try {
      // Get child pages with full info including _links
      const childPages = await this.viaPageApi(
        async () => ((await this.client.get(`/content/${pageId}/child/page`, {
          params: {
            limit: 500,
            expand: 'space,version'
          }
        })).data.results || []),
        () => this.getChildPagesV2(pageId, 250)
      );
      
      if (childPages.length === 0) {
        // No children, remove the macro
        return html.replace(childrenMacroRegex, '');
      }

      // Convert child pages to markdown list
      // Format: - [Page Title](URL)
      const childPagesList = childPages.map(page => {
        const webui = page._links?.webui || '';
        const url = webui ? this.toAbsoluteUrl(webui, page._links?.base) : '';
        if (url) {
          return `- [${page.title}](${url})`;
        } else {
          return `- ${page.title}`;
        }
      }).join('\n');

      // Replace children macro with markdown list
      return html.replace(childrenMacroRegex, `\n${childPagesList}\n`);
    } catch (error) {
      // If error getting children, just remove the macro
      console.error(`Error resolving children macro: ${error.message}`);
      return html.replace(childrenMacroRegex, '');
    }
  }

  /**
   * List comments for a page with pagination support
   */
  async listComments(pageIdOrUrl, options = {}) {
    const pageId = await this.extractPageId(pageIdOrUrl);
    const limit = this.parsePositiveInt(options.limit, 25);
    const start = this.parsePositiveInt(options.start, 0);
    const params = {
      limit,
      start
    };

    const expand = options.expand || 'body.storage,history,version,extensions.inlineProperties,extensions.resolution,ancestors';
    if (expand) {
      params.expand = expand;
    }

    if (options.parentVersion !== undefined && options.parentVersion !== null) {
      params.parentVersion = options.parentVersion;
    }

    if (options.location) {
      params.location = options.location;
    }

    if (options.depth) {
      params.depth = options.depth;
    }

    const paramsSerializer = (input) => {
      const searchParams = new URLSearchParams();
      Object.entries(input || {}).forEach(([key, value]) => {
        if (value === undefined || value === null || value === '') {
          return;
        }
        if (Array.isArray(value)) {
          value.forEach((item) => {
            if (item !== undefined && item !== null && item !== '') {
              searchParams.append(key, item);
            }
          });
          return;
        }
        searchParams.append(key, value);
      });
      return searchParams.toString();
    };

    const response = await this.client.get(`/content/${pageId}/child/comment`, {
      params,
      paramsSerializer
    });
    const results = Array.isArray(response.data?.results)
      ? response.data.results.map((item) => this.normalizeComment(item))
      : [];

    return {
      results,
      nextStart: this.parseNextStart(response.data?._links?.next)
    };
  }

  /**
   * Fetch all comments for a page, honoring an optional maxResults cap
   */
  async getAllComments(pageIdOrUrl, options = {}) {
    return this.collectPaginated(
      ({ limit, start }) => this.listComments(pageIdOrUrl, {
        limit,
        start,
        expand: options.expand,
        location: options.location,
        depth: options.depth,
        parentVersion: options.parentVersion
      }),
      {
        maxResults: this.parsePositiveInt(options.maxResults, null) || null,
        pageSize: this.parsePositiveInt(options.pageSize || options.limit, 25),
        start: this.parsePositiveInt(options.start, 0)
      }
    );
  }

  normalizeComment(raw) {
    const history = raw?.history || {};
    const author = history.createdBy || {};
    const extensions = raw?.extensions || {};
    const ancestors = Array.isArray(raw?.ancestors)
      ? raw.ancestors.map((ancestor) => {
        const id = ancestor?.id ?? ancestor;
        return {
          id: id !== undefined && id !== null ? String(id) : null,
          type: ancestor?.type || null,
          title: ancestor?.title || null
        };
      }).filter((ancestor) => ancestor.id)
      : [];

    return {
      id: raw?.id,
      title: raw?.title,
      status: raw?.status,
      body: raw?.body?.storage?.value || '',
      author: {
        displayName: author.displayName || author.publicName || author.username || author.userKey || author.accountId || 'Unknown',
        accountId: author.accountId,
        userKey: author.userKey,
        username: author.username,
        email: author.email
      },
      createdAt: history.createdDate || null,
      version: raw?.version?.number || null,
      location: this.getCommentLocation(extensions),
      inlineProperties: extensions.inlineProperties || null,
      resolution: this.getCommentResolution(extensions),
      parentId: this.getCommentParentId(ancestors),
      ancestors,
      extensions
    };
  }

  getCommentParentId(ancestors = []) {
    if (!Array.isArray(ancestors) || ancestors.length === 0) {
      return null;
    }
    const commentAncestors = ancestors.filter((ancestor) => {
      const type = ancestor?.type ? String(ancestor.type).toLowerCase() : '';
      return type === 'comment';
    });
    if (commentAncestors.length === 0) {
      return null;
    }
    return commentAncestors[commentAncestors.length - 1].id || null;
  }

  getCommentLocation(extensions = {}) {
    const location = extensions.location;
    if (!location) {
      return null;
    }
    if (typeof location === 'string') {
      return location;
    }
    if (typeof location.value === 'string') {
      return location.value;
    }
    if (typeof location.name === 'string') {
      return location.name;
    }
    return null;
  }

  getCommentResolution(extensions = {}) {
    const resolution = extensions.resolution;
    if (!resolution) {
      return null;
    }
    if (typeof resolution === 'string') {
      return resolution;
    }
    if (typeof resolution.status === 'string') {
      return resolution.status;
    }
    if (typeof resolution.value === 'string') {
      return resolution.value;
    }
    return null;
  }

  formatCommentBody(storageValue, format = 'text') {
    const value = storageValue || '';
    if (format === 'storage' || format === 'html') {
      return value;
    }
    if (format === 'markdown') {
      return this.storageToMarkdown(value);
    }

    return storageToText(value, {
      wordwrap: 80,
      selectors: [
        { selector: 'h1', options: { uppercase: false } },
        { selector: 'h2', options: { uppercase: false } },
        { selector: 'h3', options: { uppercase: false } },
        { selector: 'table', options: { uppercaseHeaderCells: false } }
      ]
    });
  }

  /**
   * Create a comment on a page
   *
   * On Confluence Cloud a reply (`options.parentId`) goes through the v2
   * comment API, which accepts replies to inline threads without editor
   * highlight metadata. A new inline thread started with `--inline-selection`
   * alone (`options.inlineSelection`, or a legacy `inlineProperties` holding
   * only `selection`) also goes through v2, which needs no editor highlight
   * metadata either; see {@link createInlineCommentV2}. Explicit
   * `--inline-properties` JSON and the `--inline-original-selection` /
   * `--inline-marker-ref` flows keep the v1 `POST /content` call, as does
   * everything on Server/Data Center.
   */
  async createComment(pageIdOrUrl, content, format = 'storage', options = {}) {
    const pageId = await this.extractPageId(pageIdOrUrl);
    const storageContent = this.toStorageContent(content, format);

    if (options.parentId && this.isCloud()) {
      return this.createCommentReplyV2(pageId, options.parentId, storageContent);
    }

    const location = options.location || (options.inlineProperties ? 'inline' : null);
    const explicitSelection = typeof options.inlineSelection === 'string' && options.inlineSelection
      ? options.inlineSelection
      : null;
    const legacyProps = options.inlineProperties || null;
    const legacySelection = !explicitSelection && legacyProps
      && typeof legacyProps.selection === 'string' && legacyProps.selection
      ? legacyProps.selection
      : null;
    // A legacy `inlineProperties` carrying anything besides `selection`
    // (e.g. originalSelection, markerRef, matchIndex) is the advanced v1
    // payload, as are the explicit advanced options passed by the CLI. When
    // the CLI passed an explicit selection, synthetic legacy properties it
    // also built for the v1 fallback do not count as advanced usage.
    const hasAdvancedLegacyProps = legacySelection
      ? Object.keys(legacyProps).some((key) => key !== 'selection')
      : false;
    const hasAdvancedInlineOptions = Boolean(
      options.inlinePropertiesExplicit
      || options.inlineOriginalSelection
      || options.inlineMarkerRef
      || hasAdvancedLegacyProps
    );
    const textSelection = explicitSelection || legacySelection;
    if (!options.parentId && this.isCloud() && location === 'inline' && textSelection && !hasAdvancedInlineOptions) {
      return this.createInlineCommentV2(pageId, storageContent, {
        textSelection,
        matchIndex: options.matchIndex
      });
    }

    const commentData = {
      type: 'comment',
      container: {
        id: pageId,
        type: 'page'
      },
      body: {
        storage: {
          value: storageContent,
          representation: 'storage'
        }
      }
    };

    if (options.parentId) {
      commentData.ancestors = [{ id: options.parentId }];
    }

    const extensions = {};
    if (location) {
      extensions.location = location;
    }
    if (options.inlineProperties) {
      extensions.inlineProperties = options.inlineProperties;
    }
    if (Object.keys(extensions).length > 0) {
      commentData.extensions = extensions;
    }

    const response = await this.client.post('/content', commentData);
    return response.data;
  }

  /**
   * v2 comment IDs are int64 path parameters. Rejecting anything else up
   * front gives a clear message instead of an API 400, and keeps values like
   * `..` out of the request path.
   */
  assertCommentId(commentId) {
    const id = String(commentId);
    if (!/^\d+$/.test(id)) {
      throw new Error(`Invalid comment ID "${id}": comment IDs are numeric.`);
    }
    return id;
  }

  /**
   * Find a comment through the v2 API, which keeps inline and footer comments
   * behind separate endpoints. Returns `{ kind, comment }`, or null when the
   * ID is neither (Confluence Cloud only).
   */
  async findCommentV2(commentId) {
    const id = this.assertCommentId(commentId);
    for (const kind of ['inline', 'footer']) {
      const response = await returnNullForNotFound(() => (
        this.client.get(`${this.v2BaseUrl()}/${kind}-comments/${id}`)
      ));
      if (response !== null) {
        return { kind, comment: response.data };
      }
    }
    return null;
  }

  /**
   * Reply to an inline or footer comment through the v2 API (Cloud only).
   *
   * A reply must be posted to the same endpoint family as its parent, and the
   * v2 API needs no `inlineCommentProperties` for replies. The result is
   * reshaped to the v1 fields the CLI prints (`id`, `container`, `_links`).
   */
  async createCommentReplyV2(pageId, parentId, storageContent) {
    const parent = await this.findCommentV2(parentId);
    if (parent === null) {
      throw new Error(`Comment ${parentId} not found.`);
    }
    const parentContentId = parent.comment.pageId ?? parent.comment.blogPostId;
    if (parentContentId !== undefined && parentContentId !== null && String(parentContentId) !== String(pageId)) {
      throw new Error(`Comment ${parentId} belongs to content ${parentContentId}, not ${pageId}.`);
    }

    const response = await this.client.post(`${this.v2BaseUrl()}/${parent.kind}-comments`, {
      parentCommentId: String(parentId),
      body: { representation: 'storage', value: storageContent }
    });
    const reply = response.data;
    return {
      id: reply.id,
      container: { id: reply.pageId ?? reply.blogPostId ?? pageId },
      _links: reply._links
    };
  }

  /**
   * CLI match indexes are 1-based (`--match-index 1` is the first occurrence
   * of the selection text). Reject anything else up front with a clear
   * message instead of posting an index the v2 API cannot use.
   */
  assertMatchIndex(matchIndex) {
    if (matchIndex === undefined || matchIndex === null) {
      return 1;
    }
    const parsed = typeof matchIndex === 'string' && matchIndex.trim() !== ''
      ? Number(matchIndex)
      : matchIndex;
    if (!Number.isInteger(parsed) || parsed < 1) {
      throw new Error(`Invalid match index "${matchIndex}": --match-index must be a positive integer (1 for the first occurrence).`);
    }
    return parsed;
  }

  /**
   * Create a new inline comment on selected text through the v2 API
   * (Cloud only).
   *
   * Unlike the v1 `POST /content` inline flow, the v2 API does not demand
   * editor highlight metadata (lastFetchTime, serializedHighlights, ...):
   * it anchors the comment from the selection text plus how many times that
   * text occurs on the page and which occurrence to highlight. The match
   * count is computed from the text present in the page's storage body,
   * without display formatting or link destinations. Dynamic macro output
   * that is absent from storage cannot be matched. A missing selection or an index past
   * the last occurrence — fails locally with an actionable message.
   *
   * Per Atlassian's Confluence Cloud v2 REST API docs,
   * `textSelectionMatchIndex` is zero-based (pass 1 and a count of 3 to
   * highlight the second of three occurrences), while the CLI's
   * `--match-index` is 1-based; the index is converted before posting.
   * The result is reshaped to the v1 fields the CLI prints (`id`,
   * `container`, `_links`), mirroring {@link createCommentReplyV2}.
   *
   * @param {string} pageId - Page ID the comment belongs to
   * @param {string} storageContent - Comment body in storage format
   * @param {object} options
   * @param {string} options.textSelection - Page text to highlight
   * @param {number} [options.matchIndex=1] - 1-based occurrence to highlight
   */
  async createInlineCommentV2(pageId, storageContent, options = {}) {
    if (!this.isCloud()) {
      throw new Error('Creating inline comments on selected text via the v2 API requires Confluence Cloud.');
    }
    const { textSelection } = options;
    if (typeof textSelection !== 'string' || !textSelection) {
      throw new Error('Creating a new inline comment requires selection text (--inline-selection).');
    }
    const matchIndex = this.assertMatchIndex(options.matchIndex);
    const resolvedPageId = await this.extractPageId(pageId);

    const content = await this.fetchContent(resolvedPageId, 'body.storage');
    const storageBody = this.requireStorageBody(content, resolvedPageId);
    const plainText = storageSelectionText(storageBody);

    let matchCount = 0;
    let searchFrom = plainText.indexOf(textSelection);
    while (searchFrom !== -1) {
      matchCount++;
      searchFrom = plainText.indexOf(textSelection, searchFrom + textSelection.length);
    }
    if (matchCount === 0) {
      throw new Error(
        `Inline selection "${textSelection}" was not found on page ${resolvedPageId}. `
        + 'Check that the text matches the page content exactly (including case and punctuation).'
      );
    }
    if (matchIndex > matchCount) {
      throw new Error(
        `Inline selection "${textSelection}" occurs ${matchCount} time${matchCount === 1 ? '' : 's'} on page ${resolvedPageId}, `
        + `so --match-index must be between 1 and ${matchCount} (got ${matchIndex}).`
      );
    }

    const created = await this.client.post(`${this.v2BaseUrl()}/inline-comments`, {
      pageId: String(resolvedPageId),
      body: { representation: 'storage', value: storageContent },
      inlineCommentProperties: {
        textSelection,
        textSelectionMatchCount: matchCount,
        // v2 is zero-based; the CLI's --match-index is 1-based (see above).
        textSelectionMatchIndex: matchIndex - 1
      }
    });
    const comment = created.data;
    return {
      id: comment.id,
      container: { id: comment.pageId ?? comment.blogPostId ?? resolvedPageId },
      _links: comment._links
    };
  }

  /**
   * Resolve or reopen a top-level inline comment thread (Cloud only).
   *
   * Reads the current version first, because the v2 update needs the next
   * version number. Asking for the state the thread already has is a no-op.
   */
  async setCommentResolved(commentId, resolved) {
    if (!this.isCloud()) {
      throw new Error('Resolving and reopening inline comments requires Confluence Cloud.');
    }
    const id = this.assertCommentId(commentId);
    const url = `${this.v2BaseUrl()}/inline-comments/${id}`;
    const response = await returnNullForNotFound(() => this.client.get(url));
    if (response === null) {
      throw new Error(`Inline comment ${id} not found. Only inline comments can be resolved or reopened.`);
    }

    const current = response.data;
    if (current.parentCommentId) {
      throw new Error(`Comment ${id} is a reply; only top-level inline comments can be resolved or reopened.`);
    }
    const status = current.resolutionStatus || null;
    if (status === 'dangling') {
      throw new Error(`Inline comment ${id} is dangling (its highlighted text was removed) and cannot be updated.`);
    }
    if ((status === 'resolved') === resolved) {
      return { id, resolved, changed: false, status };
    }

    const version = current.version?.number;
    if (!Number.isInteger(version)) {
      throw new Error(`Could not read the current version of inline comment ${id}.`);
    }
    await this.client.put(url, { version: { number: version + 1 }, resolved });
    return { id, resolved, changed: true, status };
  }

  /**
   * Get compact ownership metadata for one comment without its body.
   */
  async getCommentMetadata(commentId) {
    const response = await returnNullForNotFound(() => (
      this.client.get(`/content/${encodeURIComponent(commentId)}`, {
        params: { expand: 'container,ancestors' }
      })
    ));
    if (response === null) {
      return null;
    }
    const content = response.data;
    if (!content || content.type !== 'comment') {
      throw new Error('Expected comment content.');
    }
    return {
      id: String(content.id),
      pageId: content.container?.id == null ? null : String(content.container.id),
      parentId: this.getCommentParentId(content.ancestors) || null,
      title: content.title || `Comment ${content.id}`,
    };
  }

  /**
   * Delete a comment by ID.
   *
   * `DELETE /content/{id}` removes any content type, so the ID is first
   * confirmed to be a comment; pages, attachments, and missing content are
   * never deleted through this method.
   */
  async deleteComment(commentId) {
    const requestedId = String(commentId ?? '');
    if (!requestedId) {
      throw new Error('A comment ID is required.');
    }
    const metadata = await this.getCommentMetadata(requestedId);
    if (metadata === null) {
      throw new Error(`Comment ${requestedId} not found.`);
    }
    if (metadata.id !== requestedId) {
      throw new Error(`Comment lookup for ${requestedId} returned content ${metadata.id}; refusing to delete.`);
    }
    await this.client.delete(`/content/${encodeURIComponent(metadata.id)}`);
    return { id: metadata.id };
  }

  /**
   * List attachments for a page with pagination support
   */
  async listAttachments(pageIdOrUrl, options = {}) {
    const pageId = await this.extractPageId(pageIdOrUrl);
    const limit = this.parsePositiveInt(options.limit, 50);
    const start = this.parsePositiveInt(options.start, 0);
    const params = {
      limit,
      start
    };

    if (options.filename) {
      params.filename = options.filename;
    }

    const response = await this.client.get(`/content/${pageId}/child/attachment`, { params });
    const results = Array.isArray(response.data.results)
      ? response.data.results.map((item) => this.normalizeAttachment(item))
      : [];

    return {
      results,
      nextStart: this.parseNextStart(response.data?._links?.next)
    };
  }

  /**
   * Fetch all attachments for a page, honoring an optional maxResults cap
   */
  async getAllAttachments(pageIdOrUrl, options = {}) {
    return this.collectPaginated(
      ({ limit, start }) => this.listAttachments(pageIdOrUrl, {
        limit,
        start,
        filename: options.filename
      }),
      {
        maxResults: this.parsePositiveInt(options.maxResults, null) || null,
        pageSize: this.parsePositiveInt(options.pageSize || options.limit, 50),
        start: this.parsePositiveInt(options.start, 0)
      }
    );
  }

  /**
   * Get compact ownership metadata for one attachment without a download URL.
   */
  async getAttachmentMetadata(attachmentId) {
    const response = await returnNullForNotFound(() => (
      this.client.get(`/content/${encodeURIComponent(attachmentId)}`, {
        params: { expand: 'container,version' }
      })
    ));
    if (response === null) {
      return null;
    }
    const content = response.data;
    if (content.type !== 'attachment') {
      throw new Error('Expected attachment content.');
    }
    return {
      id: String(content.id),
      pageId: content.container?.id == null ? null : String(content.container.id),
      title: content.title,
      mediaType: content.metadata?.mediaType || content.type || '',
      fileSize: content.extensions?.fileSize || 0,
      version: content.version?.number || 1,
    };
  }

  /**
   * Download an attachment's data stream
   *
   * Cloud and Data Center expose different working download paths:
   *  - Cloud: the REST endpoint /content/{id}/child/attachment/{id}/download accepts
   *    API-token auth and 302-redirects to a JWT-signed media URL. The web servlet path
   *    (_links.download, /download/attachments/...) returns 401 for API tokens (issue #198).
   *  - Data Center/Server: the servlet _links.download path is what works (issue #80);
   *    the REST /download endpoint is Cloud-only.
   */
  async downloadAttachment(pageIdOrUrl, attachmentIdOrAttachment, options = {}) {
    const responseType = options.responseType || 'stream';
    const isAttachmentObject = typeof attachmentIdOrAttachment === 'object' && attachmentIdOrAttachment !== null;
    const attachmentId = isAttachmentObject ? attachmentIdOrAttachment.id : attachmentIdOrAttachment;

    // Cloud: go through the authenticated REST client. It carries the configured
    // credentials, baseURL, https agent, and 401-hint interceptor, and axios follows
    // the cross-host redirect to the media host (where the Authorization header is
    // dropped as expected, since that URL is JWT-signed).
    if (this.isCloud() && attachmentId) {
      const pageId = await this.extractPageId(pageIdOrUrl);
      const response = await this.client.get(
        `/content/${pageId}/child/attachment/${attachmentId}/download`,
        { responseType }
      );
      return response.data;
    }

    // Data Center/Server: resolve the servlet download link from attachment metadata.
    let downloadUrl = isAttachmentObject ? attachmentIdOrAttachment.downloadLink : null;
    if (!downloadUrl) {
      const pageId = await this.extractPageId(pageIdOrUrl);
      const response = await this.client.get(`/content/${pageId}/child/attachment`, {
        params: { limit: 500 }
      });
      const attachment = response.data.results.find(att => att.id === String(attachmentId));
      if (!attachment) {
        throw new Error(`Attachment with ID ${attachmentId} not found on page ${pageId}`);
      }
      downloadUrl = this.toAbsoluteUrl(attachment._links?.download);
    }

    if (!downloadUrl) {
      throw new Error('Unable to determine download URL for attachment');
    }

    // Refuse to send credentials to an unexpected origin. The download URL is
    // derived from a server-supplied _links.download value, so a tampered or
    // misconfigured response could otherwise exfiltrate the bearer/basic token,
    // including via an http:// downgrade against an https-configured client.
    this.assertSameOrigin(downloadUrl);

    // Download directly using axios with the same auth headers
    const downloadRequestConfig = {
      responseType,
      headers: this.buildAuthHeaders()
    };
    const httpsAgent = this.buildHttpsAgent();
    if (httpsAgent) {
      downloadRequestConfig.httpsAgent = httpsAgent;
    }
    const downloadResponse = await axios.get(downloadUrl, downloadRequestConfig);
    return downloadResponse.data;
  }

  /**
   * Find an attachment on a page by its exact filename.
   * Resolves to the normalized attachment, or null when the page has none.
   */
  async findAttachmentByFilename(pageIdOrUrl, filename) {
    const attachments = await this.getAllAttachments(pageIdOrUrl, { filename });
    // The filename query parameter narrows the listing, but only an exact
    // title match may be treated as "the same file": a server that ignores the
    // filter must not steer an upload at an unrelated attachment.
    return attachments.find((attachment) => attachment.title === filename) || null;
  }

  /**
   * Upload an attachment to a page
   *
   * With `replace`, a file whose name matches an existing attachment becomes
   * a new version of it; otherwise a new attachment is created. Cloud does
   * this with one PUT on the attachment collection. Data Center/Server has no
   * such endpoint (PUT answers 405), so the existing attachment is looked up
   * by filename and updated with POST .../{attachmentId}/data instead.
   */
  async uploadAttachment(pageIdOrUrl, filePath, options = {}) {
    if (!filePath || typeof filePath !== 'string') {
      throw new Error('File path is required for attachment upload.');
    }

    const resolvedPath = path.resolve(filePath);
    if (!fs.existsSync(resolvedPath)) {
      throw new Error(`File not found: ${filePath}`);
    }

    const pageId = await this.extractPageId(pageIdOrUrl);
    const filename = path.basename(resolvedPath);
    let url = `/content/${pageId}/child/attachment`;
    let method = options.replace ? 'put' : 'post';

    if (options.replace && !this.isCloud()) {
      // Resolve the target before opening the file so a failed lookup leaves no
      // dangling read stream behind.
      const existing = await this.findAttachmentByFilename(pageId, filename);
      method = 'post';
      if (existing) {
        url = `${url}/${encodeURIComponent(existing.id)}/data`;
      }
    }

    const form = new FormData();
    form.append('file', fs.createReadStream(resolvedPath), { filename });

    if (options.comment !== undefined && options.comment !== null) {
      form.append('comment', options.comment, { contentType: 'text/plain; charset=utf-8' });
    }

    if (typeof options.minorEdit === 'boolean') {
      form.append('minorEdit', options.minorEdit ? 'true' : 'false');
    }

    const response = await this.client.request({
      url,
      method,
      headers: {
        ...form.getHeaders(),
        'X-Atlassian-Token': 'nocheck'
      },
      data: form,
      maxBodyLength: Infinity,
      maxContentLength: Infinity
    });

    // The collection endpoints answer { results: [...] }. The Cloud reference
    // documents POST .../{attachmentId}/data as answering with the updated
    // attachment itself (a single Content object), while the Data Center
    // reference shows { results: [...] }. Accept both so `results` stays uniform.
    let rawResults = [];
    if (Array.isArray(response.data?.results)) {
      rawResults = response.data.results;
    } else if (response.data?.type === 'attachment') {
      rawResults = [response.data];
    }
    const results = rawResults.map((item) => this.normalizeAttachment(item));

    return {
      results,
      raw: response.data
    };
  }

  /**
   * Delete an attachment by ID
   */
  async deleteAttachment(pageIdOrUrl, attachmentId) {
    if (!attachmentId) {
      throw new Error('Attachment ID is required.');
    }

    const pageId = await this.extractPageId(pageIdOrUrl);
    await this.client.delete(`/content/${pageId}/child/attachment/${attachmentId}`);
    return { id: String(attachmentId), pageId: String(pageId) };
  }

  /**
   * List content properties for a page with pagination support
   */
  async listProperties(pageIdOrUrl, options = {}) {
    const pageId = await this.extractPageId(pageIdOrUrl);
    const limit = this.parsePositiveInt(options.limit, 25);
    const start = this.parsePositiveInt(options.start, 0);
    const params = { limit, start };

    const response = await this.client.get(`/content/${pageId}/property`, { params });
    const results = Array.isArray(response.data.results) ? response.data.results : [];

    return {
      results,
      nextStart: this.parseNextStart(response.data?._links?.next)
    };
  }

  /**
   * Fetch all content properties for a page, honoring an optional maxResults cap
   */
  async getAllProperties(pageIdOrUrl, options = {}) {
    return this.collectPaginated(
      ({ limit, start }) => this.listProperties(pageIdOrUrl, { limit, start }),
      {
        maxResults: this.parsePositiveInt(options.maxResults, null) || null,
        pageSize: this.parsePositiveInt(options.pageSize || options.limit, 25),
        start: this.parsePositiveInt(options.start, 0)
      }
    );
  }

  /**
   * Get a single content property by key
   */
  async getProperty(pageIdOrUrl, key) {
    const pageId = await this.extractPageId(pageIdOrUrl);
    const response = await this.client.get(`/content/${pageId}/property/${encodeURIComponent(key)}`);
    return response.data;
  }

  /**
   * Set (create or update) a content property
   */
  async setProperty(pageIdOrUrl, key, value) {
    const pageId = await this.extractPageId(pageIdOrUrl);
    const encodedKey = encodeURIComponent(key);

    let version = 1;
    try {
      const existing = await this.client.get(`/content/${pageId}/property/${encodedKey}`);
      version = existing.data.version.number + 1;
    } catch (err) {
      if (!err.response || err.response.status !== 404) {
        throw err;
      }
    }

    const response = await this.client.put(`/content/${pageId}/property/${encodedKey}`, {
      key,
      value,
      version: { number: version }
    });
    return response.data;
  }

  /**
   * Delete a content property by key
   */
  async deleteProperty(pageIdOrUrl, key) {
    const pageId = await this.extractPageId(pageIdOrUrl);
    await this.client.delete(`/content/${pageId}/property/${encodeURIComponent(key)}`);
    return { pageId: String(pageId), key };
  }

  /**
   * Apply a map of content properties to a page, one key at a time.
   * Keys whose stored value already matches are skipped, so re-running after a
   * partial failure only retries what is still different. A failing key does
   * not stop the remaining keys; failures are collected instead of thrown.
   * Properties not in the map are left untouched.
   */
  async syncProperties(pageIdOrUrl, properties) {
    const pageId = await this.extractPageId(pageIdOrUrl);
    const result = { applied: [], unchanged: [], failed: [] };

    for (const [key, value] of Object.entries(properties || {})) {
      const encodedKey = encodeURIComponent(key);
      try {
        let version = 1;
        try {
          const existing = await this.client.get(`/content/${pageId}/property/${encodedKey}`);
          if (isDeepStrictEqual(existing.data.value, value)) {
            result.unchanged.push(key);
            continue;
          }
          version = existing.data.version.number + 1;
        } catch (err) {
          if (!err.response || err.response.status !== 404) {
            throw err;
          }
        }

        await this.client.put(`/content/${pageId}/property/${encodedKey}`, {
          key,
          value,
          version: { number: version }
        });
        result.applied.push(key);
      } catch (error) {
        result.failed.push({
          key,
          status: error.response?.status ?? null,
          error: error.response?.data?.message || error.message
        });
      }
    }

    return result;
  }

  /**
   * Fetch the listed content properties as `[key, value]` entries, in the
   * given order. Keys that do not exist on the page are omitted.
   */
  async getPropertyValues(pageIdOrUrl, keys) {
    const pageId = await this.extractPageId(pageIdOrUrl);
    const values = [];

    for (const key of keys) {
      try {
        const response = await this.client.get(`/content/${pageId}/property/${encodeURIComponent(key)}`);
        values.push([key, response.data.value]);
      } catch (err) {
        if (!err.response || err.response.status !== 404) {
          throw err;
        }
      }
    }

    return values;
  }

  markdownToStorage(markdown) {
    return this.converter.markdownToStorage(markdown);
  }

  htmlToConfluenceStorage(html) {
    return this.converter.htmlToConfluenceStorage(html);
  }

  markdownToNativeStorage(markdown) {
    return this.converter.markdownToNativeStorage(markdown);
  }

  normalizeWriteFormat(format = 'storage') {
    const value = String(format || 'storage').trim().toLowerCase();
    if (!WRITE_FORMATS.includes(value)) {
      throw new Error(`Invalid content format "${format}". Valid: ${WRITE_FORMATS.join(', ')}`);
    }
    return value;
  }

  looksLikeMarkupContent(content) {
    return typeof content === 'string' && /^\s*</.test(content);
  }

  toStorageContent(content, format = 'storage') {
    const normalizedFormat = this.normalizeWriteFormat(format);

    if (normalizedFormat === 'auto') {
      return this.looksLikeMarkupContent(content)
        ? content
        : this.markdownToStorage(content || '');
    }
    if (normalizedFormat === 'markdown') {
      return this.markdownToStorage(content || '');
    }
    if (normalizedFormat === 'html') {
      return this.htmlToConfluenceStorage(content || '');
    }
    return content;
  }

  setupConfluenceMarkdownExtensions() {
    this.converter.setupConfluenceMarkdownExtensions();
  }

  detectLanguageLabels(text) {
    return this.converter.detectLanguageLabels(text);
  }

  storageToMarkdown(storage, options = {}) {
    return this.converter.storageToMarkdown(storage, options);
  }

  htmlToMarkdown(html) {
    return htmlToMarkdown(html);
  }

  /**
   * Create a new Confluence page
   */
  async createPage(title, spaceKey, content, format = 'storage', type = 'page') {
    return this.viaPageApi(
      async () => {
        const pageData = {
          type: type,
          title: title,
          space: {
            key: spaceKey
          }
        };

        if (type !== 'folder') {
          const storageContent = this.toStorageContent(content, format);

          pageData.body = {
            storage: {
              value: storageContent,
              representation: 'storage'
            }
          };
        }

        const response = await this.client.post('/content', pageData);
        return response.data;
      },
      () => {
        const storageContent = type === 'folder' ? undefined : this.toStorageContent(content, format);
        return this.createContentV2({ title, spaceKey, storageContent, type });
      }
    );
  }

  /**
   * Create a new Confluence page as a child of another page
   */
  async createChildPage(title, spaceKey, parentId, content, format = 'storage', type = 'page') {
    return this.viaPageApi(
      async () => {
        const pageData = {
          type: type,
          title: title,
          space: {
            key: spaceKey
          },
          ancestors: [
            {
              id: parentId
            }
          ]
        };

        if (type !== 'folder') {
          const storageContent = this.toStorageContent(content, format);

          pageData.body = {
            storage: {
              value: storageContent,
              representation: 'storage'
            }
          };
        }

        const response = await this.client.post('/content', pageData);
        return response.data;
      },
      () => {
        const storageContent = type === 'folder' ? undefined : this.toStorageContent(content, format);
        return this.createContentV2({ title, spaceKey, parentId, storageContent, type });
      }
    );
  }

  /**
   * Update an existing Confluence page
   * @param {string} pageId - Page ID
   * @param {string|null|undefined} title - New title; when omitted, current title is reused
   * @param {string|null|undefined} content - New content; when omitted, existing storage body is reused
   * @param {string} format - Input format: 'storage', 'html', 'markdown', or 'auto'
   * @throws {Error} When content is omitted and the target has no storage body
   */
  async updatePage(pageId, title, content, format = 'storage') {
    // First, get the current page to get the version number and existing content
    const currentData = await this.fetchContent(pageId, 'body.storage,version,space');
    const currentPage = { data: currentData };
    const currentVersion = currentData.version.number;

    let storageContent;

    if (content !== undefined && content !== null) {
      storageContent = this.toStorageContent(content, format);
    } else {
      // If no new content, use the existing content
      storageContent = this.requireStorageBody(currentPage.data, pageId);
    }

    // The PUT goes through viaPageApi as well: a site can still serve the v1
    // GET while the v1 PUT answers 410, and a 410 applied nothing.
    return this.viaPageApi(
      async () => {
        const pageData = {
          id: pageId,
          type: 'page',
          title: title || currentPage.data.title,
          space: currentPage.data.space,
          body: {
            storage: {
              value: storageContent,
              representation: 'storage'
            }
          },
          version: {
            number: currentVersion + 1
          }
        };

        const response = await this.client.put(`/content/${pageId}`, pageData);
        return response.data;
      },
      () => this.updateContentV2(pageId, currentData, {
        title: title || currentData.title,
        storageContent
      })
    );
  }

  /**
   * Move a page to a new parent location
   */
  async movePage(pageIdOrUrl, newParentIdOrUrl, newTitle = null) {
    // Resolve both IDs from URLs if needed
    const pageId = await this.extractPageId(pageIdOrUrl);
    const newParentId = await this.extractPageId(newParentIdOrUrl);

    // Fetch current page
    const current = await this.fetchContent(pageId, 'body.storage,version,space');
    const { version, title, body, space } = current;

    // Fetch new parent to get its space (for validation)
    const parentContent = await this.fetchContent(newParentId, 'space');
    const parentSpace = parentContent.space;

    // Validate same space
    if (parentSpace.key !== space.key) {
      throw new Error(
        `Cannot move page across spaces. Page is in space "${space.key}" ` +
        `but new parent is in space "${parentSpace.key}". ` +
        'Pages can only be moved within the same space.'
      );
    }

    return this.viaPageApi(
      async () => {
        const pageData = {
          id: pageId,
          type: 'page',
          title: newTitle || title,
          space: { key: space.key },
          body: {
            storage: {
              value: body.storage.value,
              representation: 'storage'
            }
          },
          version: { number: version.number + 1 },
          ancestors: [{ id: newParentId }]
        };

        const updateResponse = await this.client.put(`/content/${pageId}`, pageData);
        return updateResponse.data;
      },
      () => this.updateContentV2(pageId, current, {
        title: newTitle || title,
        storageContent: this.requireStorageBody(current, pageId),
        parentId: newParentId
      })
    );
  }

  /**
   * Get page content for editing
   * @param {string} pageIdOrUrl - Page ID or URL
   * @throws {Error} When the target content has no storage body
   */
  async getPageForEdit(pageIdOrUrl) {
    const pageId = await this.extractPageId(pageIdOrUrl);
    
    const data = await this.fetchContent(pageId, 'body.storage,version,space');

    return {
      id: data.id,
      title: data.title,
      content: this.requireStorageBody(data, pageId),
      version: data.version.number,
      space: data.space
    };
  }

  /**
   * Delete a Confluence page
   * Note: Confluence may move the page to trash depending on instance settings.
   */
  async deletePage(pageIdOrUrl) {
    const pageId = await this.extractPageId(pageIdOrUrl);
    const encodedId = encodeURIComponent(pageId);
    await this.viaPageApi(
      () => this.client.delete(`/content/${pageId}`),
      () => this.tryV2Collections(
        [{ collection: 'pages' }, { collection: 'blogposts' }, { collection: 'folders' }],
        kind => this.client.delete(this.v2Url(`/${kind.collection}/${encodedId}`))
      )
    );
    return { id: String(pageId) };
  }

  /**
   * Build the absolute URL for the experimental version endpoint.
   * Confluence Server/Data Center exposes content versions only at
   * /rest/experimental/ (the modern /rest/api/.../version path 404s
   * there). Cloud accepts both. We use this as a fallback when the
   * configured apiPath returns 404/405.
   */
  experimentalVersionUrl(pageId, versionNumber = null) {
    const base = `${this.protocol}://${this.domain}${this.webUrlPrefix}/rest/experimental/content/${pageId}/version`;
    return versionNumber == null ? base : `${base}/${versionNumber}`;
  }

  /**
   * List historical versions of a page. Returns an array sorted by
   * version number ascending. Each entry has: number, when, by,
   * minorEdit, message.
   *
   * Pages with many versions (e.g. heavily edited or repeatedly
   * uploaded) may exceed a single page of results, so this paginates
   * via start/limit until all versions are collected.
   *
   * Path strategy: try the configured /rest/api/ path first; on 404
   * or 405 (typical of Server/DC where the version endpoints live
   * under /rest/experimental/), fall back transparently. Subsequent
   * pages use whichever path succeeded so we don't double the
   * round-trip count on long histories.
   */
  //
  // Servers may cap the page size below the requested limit (Cloud caps
  // at 100) and advertise the continuation in `_links.next`. When present,
  // only the numeric `start` query parameter of that link is used — the
  // link itself is never followed, so it cannot redirect to another host
  // or endpoint. The advertised start must move strictly forward without
  // skipping or revisiting versions; anything else is an error, because a
  // caller such as purge must never treat a partial history as complete.
  // Without `_links.next` the legacy offset rule applies (a full page means
  // "maybe more"), which keeps Server/DC instances working.
  async listVersions(pageIdOrUrl) {
    const pageId = await this.extractPageId(pageIdOrUrl);
    const limit = 200;
    const maxPages = 10000;
    let start = 0;
    let useExperimental = false;
    const all = [];
    const seenStarts = new Set();
    const seenNumbers = new Set();
    let pages = 0;
    while (true) {
      let response;
      try {
        const url = useExperimental
          ? this.experimentalVersionUrl(pageId)
          : `/content/${pageId}/version`;
        response = await this.client.get(url, { params: { start, limit } });
      } catch (error) {
        const status = error.response && error.response.status;
        if (!useExperimental && (status === 404 || status === 405)) {
          useExperimental = true;
          continue;
        }
        throw error;
      }
      pages += 1;
      seenStarts.add(start);
      const data = response.data || {};
      const results = Array.isArray(data.results) ? data.results : [];
      for (const v of results) {
        if (v && v.number != null) {
          if (seenNumbers.has(v.number)) {
            throw this.incompleteVersionHistoryError(pageId, `version ${v.number} was returned twice (repeated page at start=${start})`);
          }
          seenNumbers.add(v.number);
        }
      }
      all.push(...results);

      const nextLink = data._links && data._links.next;
      let nextStart;
      if (nextLink !== undefined && nextLink !== null) {
        nextStart = this.parseVersionNextStart(nextLink, pageId);
        if (nextStart === null) {
          throw this.incompleteVersionHistoryError(pageId, 'the server returned an unusable _links.next continuation');
        }
        if (results.length === 0) {
          throw this.incompleteVersionHistoryError(pageId, `empty page at start=${start} advertised a next page`);
        }
        if (nextStart <= start || seenStarts.has(nextStart)) {
          throw this.incompleteVersionHistoryError(pageId, `_links.next start=${nextStart} does not move forward from start=${start}`);
        }
        if (nextStart > start + results.length) {
          throw this.incompleteVersionHistoryError(pageId, `_links.next start=${nextStart} would skip versions after start=${start} (${results.length} returned)`);
        }
      } else {
        // Legacy (no next link): a page shorter than the server's page size is the last one.
        const pageLimit = Number.isInteger(data.limit) && data.limit > 0 ? Math.min(data.limit, limit) : limit;
        if (results.length < pageLimit) {
          break;
        }
        nextStart = start + results.length;
      }
      if (pages >= maxPages) {
        throw this.incompleteVersionHistoryError(pageId, `stopped after ${maxPages} pages`);
      }
      start = nextStart;
    }
    return all.map(v => ({
      number: v.number,
      when: v.when,
      by: v.by ? (v.by.displayName || v.by.publicName || v.by.email || null) : null,
      minorEdit: v.minorEdit === true,
      message: v.message || ''
    })).sort((a, b) => a.number - b.number);
  }

  /**
   * Extract the numeric `start` offset from a version-list `_links.next`
   * value without following it. Returns null when the link is not a
   * version-list continuation for this page or has no valid start.
   */
  parseVersionNextStart(nextLink, pageId) {
    if (typeof nextLink !== 'string' || nextLink.trim() === '') return null;
    let parsed;
    try {
      parsed = new URL(nextLink, 'https://confluence-next-link.invalid');
    } catch {
      return null;
    }
    const suffix = `/content/${encodeURIComponent(String(pageId))}/version`;
    if (!parsed.pathname.replace(/\/+$/, '').endsWith(suffix)) return null;
    const raw = parsed.searchParams.get('start');
    if (raw === null || !/^\d+$/.test(raw)) return null;
    const value = Number(raw);
    return Number.isSafeInteger(value) ? value : null;
  }

  incompleteVersionHistoryError(pageId, reason) {
    const err = new Error(`Could not list the complete version history of page ${pageId}: ${reason}.`);
    err.code = 'CONFLUENCE_INCOMPLETE_VERSION_HISTORY';
    return err;
  }

  /**
   * Delete a single historical version of a page.
   *
   * Confluence refuses to delete the current version (returns 400).
   * The "rolled up into the next version" wording in Atlassian's
   * docs refers to the diff representation; the deleted version's
   * snapshot is removed from page history.
   *
   * Server/DC instances expose this only at /rest/experimental/, so
   * a 404 or 405 on the configured /rest/api/ path triggers a
   * one-shot retry against the experimental URL.
   */
  async deleteVersion(pageIdOrUrl, versionNumber) {
    const pageId = await this.extractPageId(pageIdOrUrl);
    const n = Number(versionNumber);
    if (!Number.isInteger(n) || n < 1) {
      throw new Error(`versionNumber must be a positive integer, got: ${versionNumber}`);
    }
    try {
      await this.client.delete(`/content/${pageId}/version/${n}`);
      return { id: String(pageId), versionNumber: n, viaExperimental: false };
    } catch (error) {
      const status = error.response && error.response.status;
      if (status !== 404 && status !== 405) {
        throw error;
      }
      await this.client.delete(this.experimentalVersionUrl(pageId, n));
      return { id: String(pageId), versionNumber: n, viaExperimental: true };
    }
  }

  /**
   * Delete every non-current version of a page. Used to purge the
   * historical content snapshots that may still hold a leaked secret
   * even after the current version has been overwritten with a
   * redacted copy.
   *
   * Returns { id, kept, deleted, failed } where `kept` is the version
   * number that survived (the current one) and `deleted`/`failed` are
   * the counts of historical versions removed/errored.
   */
  async purgeNonCurrentVersions(pageIdOrUrl, options = {}) {
    const onProgress = typeof options.onProgress === 'function' ? options.onProgress : () => {};
    const pageId = String(await this.extractPageId(pageIdOrUrl));
    const versions = await this.listVersions(pageId);

    if (versions.length === 0) {
      return { id: pageId, kept: null, deleted: 0, failed: 0, errors: [] };
    }

    const max = Math.max(...versions.map(v => v.number));
    // Delete in descending order. Some Confluence builds renumber
    // historical versions when an earlier one is removed; deleting
    // newest-first sidesteps the resulting off-by-one drift.
    const toDelete = versions
      .filter(v => v.number !== max)
      .map(v => v.number)
      .sort((a, b) => b - a);

    let deleted = 0;
    const errors = [];
    for (const n of toDelete) {
      try {
        const res = await this.deleteVersion(pageId, n);
        deleted += 1;
        onProgress({ kind: 'deleted', versionNumber: n, viaExperimental: res.viaExperimental });
      } catch (error) {
        const detail = error.response
          ? `HTTP ${error.response.status} ${error.response.statusText || ''}`.trim()
          : error.message;
        errors.push({ versionNumber: n, message: detail });
        onProgress({ kind: 'failed', versionNumber: n, message: detail });
      }
    }

    return { id: pageId, kept: max, deleted, failed: errors.length, errors };
  }

  /**
   * Search for a page by title and space
   */
  async findPageByTitle(title, spaceKey = null) {
    let cql = `title = "${this.escapeCql(title)}"`;
    if (spaceKey) {
      cql += ` AND space = "${this.escapeCql(spaceKey)}"`;
    }

    const response = await this.client.get('/search', {
      params: {
        cql: cql,
        limit: 1,
        expand: 'content.space'
      }
    });

    if (response.data.results.length === 0) {
      throw new Error(`Page not found: "${title}"`);
    }

    const result = response.data.results[0];
    const content = result.content || result;
    
    return {
      id: content.id,
      title: content.title,
      space: content.space || { key: spaceKey || 'Unknown', name: 'Unknown' },
      url: content._links?.webui || ''
    };
  }

  /**
   * Get all child pages of a given page. `limit` is the requested page size.
   */
  async getChildPages(pageId, limit = 500, options = {}) {
    const includeAncestors = Boolean(options.includeAncestors);
    return this.viaPageApi(
      () => this.getChildPagesV1(pageId, limit, includeAncestors),
      async () => {
        const children = await this.getChildPagesV2(pageId, limit, { includeAncestors });
        return children.map(page => this.normalizePage(page, { parentId: pageId, depth: 1 }));
      }
    );
  }

  getChildPagesV1(pageId, limit, includeAncestors) {
    return this.collectPaginated(
      async ({ limit, start }) => {
        const response = await this.client.get(`/content/${pageId}/child/page`, {
          params: {
            limit,
            start,
            // Fetch lightweight payload; content fetched on-demand when copying
            expand: includeAncestors ? 'space,version,ancestors' : 'space,version'
          }
        });

        return {
          results: response.data.results.map(page => this.normalizePage(page, {
            parentId: pageId,
            depth: 1
          })),
          nextStart: this.parseNextStart(response.data?._links?.next)
        };
      },
      { pageSize: limit }
    );
  }

  /**
   * Base URL for the Confluence Cloud v2 REST API.
   *
   * Folders are a Cloud-only content type and are not exposed by the v1
   * `/content/{id}/child/*` endpoints, so folder listing is served by v2.
   * The v2 API lives alongside v1: `/wiki/rest/api` -> `/wiki/api/v2`.
   */
  v2BaseUrl() {
    const v2Path = /\/rest\/api$/.test(this.apiPath)
      ? this.apiPath.replace(/\/rest\/api$/, '/api/v2')
      : `${this.apiPath.replace(/\/+$/, '')}/api/v2`;
    return `${this.protocol}://${this.domain}${v2Path}`;
  }

  /**
   * Whether page and space operations go through the Confluence Cloud v2 API.
   *
   * Atlassian is removing the v1 `/content` and `/space` endpoints on Cloud
   * (they answer 410 Gone). In `auto` mode a Cloud client keeps using v1 until
   * one of them answers 410 and switches to `/wiki/api/v2` from then on, so a
   * site that still serves v1 sees no change in output; Server/Data Center
   * never switches. `CONFLUENCE_PAGE_API=v1|v2` (or the `pageApi` client
   * option) forces one family. The v2 helpers below return objects shaped like
   * the v1 responses (`space`, `version.number`, `body.storage.value`,
   * `_links`), so callers and the CLI output code do not need to know which
   * API answered.
   */
  usesV2PageApi() {
    if (this.pageApi === 'v1') return false;
    if (this.pageApi === 'v2') return true;
    return this._v1PageApiGone === true;
  }

  /**
   * Run `v1()` or `v2()` depending on the page API in use. In `auto` mode on
   * Cloud a 410 from `v1()` switches the client to v2 and runs `v2()`; a 410
   * means the endpoint is gone, so nothing was applied and a write is safe to
   * send again through v2.
   */
  async viaPageApi(v1, v2) {
    if (this.usesV2PageApi()) {
      return v2();
    }
    try {
      return await v1();
    } catch (error) {
      if (this.pageApi === 'auto' && this.isCloud() && error?.response?.status === 410) {
        this._v1PageApiGone = true;
        return v2();
      }
      throw error;
    }
  }

  v2Url(path) {
    return `${this.v2BaseUrl()}${path}`;
  }

  rememberSpaceV2(space) {
    if (!space || space.id === undefined || space.id === null) {
      return null;
    }
    const entry = {
      id: String(space.id),
      key: space.key || null,
      name: space.name || null,
      type: space.type || null
    };
    this._spacesById.set(entry.id, entry);
    if (entry.key) {
      this._spacesByKey.set(entry.key, entry);
    }
    return entry;
  }

  /**
   * Look up a space by key via v2 (`/spaces?keys=`). Returns null when absent.
   */
  async getSpaceByKeyV2(spaceKey) {
    const key = String(spaceKey);
    if (this._spacesByKey.has(key)) {
      return this._spacesByKey.get(key);
    }
    const response = await this.client.get(this.v2Url('/spaces'), {
      params: { keys: key, limit: 1 }
    });
    const match = (response.data?.results || []).find(space => space.key === key);
    return match ? this.rememberSpaceV2(match) : null;
  }

  /**
   * Look up a space by numeric id via v2. Returns null when absent.
   */
  async getSpaceByIdV2(spaceId) {
    if (spaceId === undefined || spaceId === null) {
      return null;
    }
    const id = String(spaceId);
    if (this._spacesById.has(id)) {
      return this._spacesById.get(id);
    }
    const response = await returnNullForNotFound(() => (
      this.client.get(this.v2Url(`/spaces/${encodeURIComponent(id)}`))
    ));
    return response ? this.rememberSpaceV2(response.data) : null;
  }

  async requireSpaceV2(spaceKey) {
    const space = await this.getSpaceByKeyV2(spaceKey);
    if (!space) {
      throw new Error(`Space not found: ${spaceKey}`);
    }
    return space;
  }

  /**
   * Site base URL (with the /wiki context path) for web links when a v2
   * response carries none: the configured siteUrl, if any. Without it, links
   * fall back to the API domain, as with v1.
   */
  siteBaseUrlV2() {
    const url = buildSiteUrl(this.siteUrl, this.webUrlPrefix);
    return url ? url.replace(/\/+$/, '') : null;
  }

  /**
   * Cursor for the next v2 page. Atlassian guarantees the continuation in the
   * `Link: <...>; rel="next"` response header; the body's `_links.next` is
   * honoured too. Only the `cursor` query value is taken from either link, so
   * a link can never redirect authenticated requests elsewhere. When `seen`
   * is given, a cursor already returned ends the listing, so a server that
   * repeats one cannot make the caller loop forever.
   */
  nextCursorV2(response, seen) {
    const cursor = this.readNextCursorV2(response);
    if (!cursor || !seen) {
      return cursor;
    }
    if (seen.has(cursor)) {
      return null;
    }
    seen.add(cursor);
    return cursor;
  }

  readNextCursorV2(response) {
    const fromBody = this.parseNextCursor(response?.data?._links?.next);
    if (fromBody) {
      return fromBody;
    }
    const headers = response?.headers || {};
    const headerName = Object.keys(headers).find(name => name.toLowerCase() === 'link');
    const linkHeader = headerName ? headers[headerName] : null;
    if (typeof linkHeader !== 'string') {
      return null;
    }
    for (const part of linkHeader.split(/,\s*(?=<)/)) {
      const match = part.match(/^\s*<([^>]*)>\s*;(.*)$/);
      if (match && /;?\s*rel\s*=\s*"?[^";]*\bnext\b/i.test(match[2])) {
        return this.parseNextCursor(match[1]);
      }
    }
    return null;
  }

  /**
   * Shape a v2 page/folder record like a v1 content record.
   * Fields that v2 does not return are left out rather than invented.
   */
  shapeV2Content(raw, { space, ancestors, type, linksBase } = {}) {
    const id = raw?.id !== undefined && raw?.id !== null ? String(raw.id) : undefined;
    const contentType = raw?.type || type || 'page';
    const links = { ...(raw?._links || {}) };
    if (!links.base) {
      links.base = linksBase || this.siteBaseUrlV2() || undefined;
    }
    if (!links.webui && id && space?.key) {
      links.webui = contentType === 'folder'
        ? `/spaces/${space.key}/folder/${id}`
        : `/spaces/${space.key}/pages/${id}`;
    }
    const shaped = {
      id,
      type: contentType,
      status: raw?.status,
      title: raw?.title,
      space: space
        ? { id: space.id, key: space.key, name: space.name }
        : (raw?.spaceId !== undefined ? { id: String(raw.spaceId) } : undefined),
      _links: links
    };
    if (raw?.version) {
      shaped.version = {
        number: raw.version.number,
        when: raw.version.createdAt,
        message: raw.version.message,
        by: raw.version.authorId ? { accountId: raw.version.authorId } : undefined
      };
    }
    if (raw?.authorId || raw?.createdAt) {
      shaped.history = {
        createdBy: raw.authorId ? { accountId: raw.authorId } : undefined,
        createdDate: raw.createdAt
      };
    }
    const storage = raw?.body?.storage;
    if (storage && storage.value !== undefined && storage.value !== null) {
      shaped.body = { storage: { value: storage.value, representation: 'storage' } };
    }
    if (ancestors) {
      shaped.ancestors = ancestors;
    }
    if (raw?.parentId !== undefined && raw?.parentId !== null) {
      shaped.parentId = String(raw.parentId);
    }
    return shaped;
  }

  /**
   * Fetch the full ancestor chain (top-down) of a page or folder via v2.
   * The endpoint returns at most 250 ancestors; when that cap is hit the
   * remainder is fetched by calling it again for the highest ancestor
   * returned (which may be of another content type) and prepending.
   */
  async getAncestorsV2(contentId, kind = 'pages') {
    const collections = { page: 'pages', folder: 'folders', whiteboard: 'whiteboards', database: 'databases', embed: 'embeds' };
    const maxAncestors = 250;
    let chain = [];
    let currentId = contentId;
    let currentKind = kind;
    const seen = new Set();
    while (currentId !== undefined && currentId !== null && !seen.has(`${currentKind}:${currentId}`)) {
      seen.add(`${currentKind}:${currentId}`);
      const response = await this.client.get(
        this.v2Url(`/${currentKind}/${encodeURIComponent(currentId)}/ancestors`),
        { params: { limit: maxAncestors } }
      );
      const results = (response.data?.results || []).map(ancestor => ({ id: ancestor.id, type: ancestor.type }));
      chain = [...results, ...chain];
      const highest = results[0];
      const nextKind = highest ? collections[highest.type] : null;
      if (results.length < maxAncestors || !nextKind) {
        break;
      }
      currentId = highest.id;
      currentKind = nextKind;
    }
    return chain;
  }

  /**
   * Run `attempt(kind)` against each candidate content collection until one
   * succeeds and return that kind. A 404 means "not this type"; a 401/403 on
   * one collection (the token may lack the scope for an unrelated content
   * type) does not stop the search either. If nothing succeeds the first
   * auth error is thrown (so a missing scope is never reported as 404),
   * otherwise the first 404. Any other failure (5xx, network) is thrown at once.
   */
  async tryV2Collections(kinds, attempt) {
    let notFound = null;
    let denied = null;
    const deniedKinds = [];
    for (const kind of kinds) {
      try {
        await attempt(kind);
        return kind;
      } catch (error) {
        const status = error?.response?.status;
        if (status === 404) {
          notFound = notFound || error;
        } else if (status === 401 || status === 403) {
          denied = denied || error;
          deniedKinds.push(kind);
        } else {
          throw error;
        }
      }
    }
    // The first collection (pages) answering 404 while a later one refuses is
    // far more often a wrong id than content hidden behind a missing scope, so
    // report "not found" and name the collections that could not be checked.
    // When pages itself is refused, the scope problem is the answer.
    if (notFound && denied && !deniedKinds.includes(kinds[0])) {
      const unchecked = kinds
        .filter(kind => deniedKinds.includes(kind))
        .map(kind => kind.collection)
        .join(', ');
      notFound.message = `${notFound.message}\nNot found; ${unchecked} could not be checked with the current token (missing scope?).`;
      throw notFound;
    }
    throw denied || notFound;
  }

  /**
   * Fetch one page (or folder) as a v1-shaped record.
   * `expand` uses the v1 vocabulary (`body.storage`, `version`, `space`,
   * `history`, `ancestors`); on Cloud it is translated into v2 parameters and
   * follow-up lookups. Folders are not served by `/pages`, so a 404 there is
   * retried against `/folders` and returns a body-less record.
   */
  async fetchContent(pageId, expand = '') {
    return this.viaPageApi(
      async () => (await this.client.get(`/content/${pageId}`, { params: { expand } })).data,
      () => this.fetchContentV2(pageId, expand)
    );
  }

  async fetchContentV2(pageId, expand = '') {
    const wants = new Set(String(expand).split(',').map(part => part.trim()).filter(Boolean));
    const encodedId = encodeURIComponent(pageId);
    const params = wants.has('body.storage') ? { 'body-format': 'storage' } : {};

    // Pages, blog posts and folders live behind different v2 collections; the
    // v1 /content/{id} served all three, so try each until one knows the id.
    const kinds = [
      { collection: 'pages', type: 'page', withBody: true },
      { collection: 'blogposts', type: 'blogpost', withBody: true },
      { collection: 'folders', type: 'folder', withBody: false }
    ];
    let raw;
    const found = await this.tryV2Collections(kinds, async (kind) => {
      raw = (await this.client.get(this.v2Url(`/${kind.collection}/${encodedId}`), {
        params: kind.withBody ? params : {}
      })).data;
    });
    const ancestorKind = { page: 'pages', folder: 'folders' }[found.type];
    const [space, ancestors] = await Promise.all([
      wants.has('space') ? this.getSpaceByIdV2(raw.spaceId) : null,
      wants.has('ancestors') && ancestorKind ? this.getAncestorsV2(pageId, ancestorKind) : undefined
    ]);
    return this.shapeV2Content(raw, { space, ancestors, type: found.type });
  }

  /**
   * Find pages by exact title in a space (v2 `/pages?space-id=&title=`),
   * returned as v1-shaped records.
   */
  async findPagesByTitleV2(spaceKey, title, limit = 1) {
    const space = await this.getSpaceByKeyV2(spaceKey);
    if (!space) {
      return [];
    }
    const response = await this.client.get(this.v2Url('/pages'), {
      // v1 `/content` matched current pages only; without `status` v2 may
      // also return an archived page of the same title.
      params: { 'space-id': space.id, title, status: 'current', limit }
    });
    const linksBase = response.data?._links?.base || null;
    return (response.data?.results || []).map(page => this.shapeV2Content(page, { space, linksBase }));
  }

  /**
   * Create a page or folder via v2.
   * @param {object} spec - { title, spaceKey, parentId, storageContent, type }
   */
  async createContentV2({ title, spaceKey, parentId, storageContent, type = 'page' }) {
    if (type !== 'page' && type !== 'folder') {
      throw new Error(`Creating content of type "${type}" is not supported on the Confluence Cloud v2 API; use "page" or "folder".`);
    }
    const space = await this.requireSpaceV2(spaceKey);
    const payload = { spaceId: space.id, title };
    if (parentId !== undefined && parentId !== null) {
      payload.parentId = String(parentId);
    }
    let url;
    if (type === 'folder') {
      url = this.v2Url('/folders');
    } else {
      url = this.v2Url('/pages');
      payload.status = 'current';
      payload.body = { representation: 'storage', value: storageContent };
    }
    // Without a parent, v2 files a page under the space homepage; v1 created
    // it at the space root, and `root-level=true` keeps that.
    const params = type !== 'folder' && payload.parentId === undefined ? { 'root-level': true } : undefined;
    const response = await this.client.post(url, payload, params ? { params } : undefined);
    return this.shapeV2Content(response.data, { space, type });
  }

  /**
   * Update a page's title/body/parent via v2. `current` is the record from fetchContent.
   */
  async updateContentV2(pageId, current, { title, storageContent, parentId }) {
    const payload = {
      id: String(pageId),
      status: 'current',
      title,
      body: { representation: 'storage', value: storageContent },
      version: { number: current.version.number + 1 }
    };
    if (parentId !== undefined && parentId !== null) {
      payload.parentId = String(parentId);
    }
    const response = await this.client.put(this.v2Url(`/pages/${encodeURIComponent(pageId)}`), payload);
    const space = current.space?.key ? current.space : await this.getSpaceByIdV2(response.data?.spaceId);
    return this.shapeV2Content(response.data, { space });
  }

  /**
   * List the direct child pages of a page via v2 `/pages/{id}/children`,
   * returned as v1-shaped records. v2 children carry no version or web link.
   */
  async getChildPagesV2(pageId, limit, options = {}) {
    const pageSize = Math.min(Math.max(this.parsePositiveInt(limit, 250) || 250, 1), 250);
    const url = this.v2Url(`/pages/${encodeURIComponent(pageId)}/children`);
    const raws = [];
    let linksBase = null;
    let cursor = null;
    const seenCursors = new Set();
    do {
      // Page-tree order, as v1 returned it; copy-tree creates siblings in this order.
      const params = { limit: pageSize, sort: 'child-position' };
      if (cursor) params.cursor = cursor;
      const response = await this.client.get(url, { params });
      linksBase = linksBase || response.data?._links?.base || null;
      raws.push(...(response.data?.results || []));
      cursor = this.nextCursorV2(response, seenCursors);
    } while (cursor);

    let parentAncestors = null;
    if (options.includeAncestors && raws.length > 0) {
      parentAncestors = [
        ...await this.getAncestorsV2(pageId),
        { id: String(pageId), type: 'page' }
      ];
    }
    const results = [];
    for (const raw of raws) {
      const space = await this.getSpaceByIdV2(raw.spaceId);
      results.push(this.shapeV2Content(raw, { space, ancestors: parentAncestors || undefined, linksBase }));
    }
    return results;
  }

  /**
   * Get direct child folders of a page (Confluence Cloud only).
   *
   * Uses the v2 `/pages/{id}/direct-children` endpoint, which returns children
   * of every content type, and keeps only folders. Passing an absolute URL to
   * the shared axios instance reuses its auth headers and TLS configuration
   * while bypassing the v1 baseURL.
   */
  async getChildFolders(pageId, limit = 250) {
    const url = `${this.v2BaseUrl()}/pages/${pageId}/direct-children`;
    const results = [];
    let cursor = null;
    const seenCursors = new Set();

    do {
      const params = cursor ? { limit, cursor } : { limit };
      const response = await this.client.get(url, { params });
      results.push(...(response.data?.results || []));
      cursor = this.nextCursorV2(response, seenCursors);
    } while (cursor);

    return results
      .filter(item => item.type === 'folder')
      .map(item => this.normalizeFolder(item, pageId));
  }

  /**
   * Normalize a v2 folder record into the same shape used for child pages so
   * the two can be listed together. Folders have no storage body, space key,
   * version, or web URL exposed by the direct-children endpoint.
   */
  normalizeFolder(raw, parentId) {
    const id = raw?.id !== undefined && raw?.id !== null ? String(raw.id) : null;
    return {
      id,
      title: raw?.title || '',
      type: 'folder',
      status: raw?.status || null,
      spaceKey: null,
      parentId: parentId !== undefined && parentId !== null ? String(parentId) : null,
      version: null,
      url: null
    };
  }

  /**
   * Get all descendant pages recursively
   */
  async getAllDescendantPages(pageId, maxDepth = 10, currentDepth = 0, options = {}) {
    if (typeof currentDepth === 'object' && currentDepth !== null) {
      options = currentDepth;
      currentDepth = 0;
    }
    const semaphore = createSemaphore(10);
    const pages = await this._collectDescendants(pageId, maxDepth, currentDepth, semaphore, options);
    if (options.withVersions) {
      await this.fillMissingVersions(pages, semaphore);
    }
    return pages;
  }

  /**
   * v2 child listings carry no version. Callers that need one (the copy-tree
   * plan fingerprint) get it from one lightweight content fetch per page; on
   * v1 every listed page already has it and nothing is requested.
   */
  async fillMissingVersions(pages, semaphore) {
    await Promise.all(pages.map(async (page) => {
      if (page.version !== null && page.version !== undefined) {
        return;
      }
      await semaphore.acquire();
      try {
        const content = await this.fetchContent(page.id, 'version');
        page.version = content?.version?.number ?? null;
      } finally {
        semaphore.release();
      }
    }));
  }

  async _collectDescendants(pageId, maxDepth, currentDepth, semaphore, options = {}) {
    if (currentDepth >= maxDepth) {
      return [];
    }

    await semaphore.acquire();
    let children;
    try {
      children = await this.getChildPages(pageId, 500, options);
    } finally {
      semaphore.release();
    }

    // Track depth for recursive JSON output while preserving direct parent linkage.
    const childrenWithDepth = children.map(child => ({
      ...child,
      parentId: child.parentId || String(pageId),
      depth: currentDepth + 1
    }));

    const grandChildrenLists = await Promise.all(
      children.map(child =>
        this._collectDescendants(child.id, maxDepth, currentDepth + 1, semaphore, options)
      )
    );

    return childrenWithDepth.concat(...grandChildrenLists);
  }

  /**
   * Copy a page tree (page and all its descendants) to a new location
   */
  async copyPageTree(sourcePageId, targetParentId, newTitle = null, options = {}) {
    const {
      maxDepth = 10,
      excludePatterns = [],
      onProgress = null,
      quiet = false,
      delayMs = 100,
      copySuffix = ' (Copy)'
    } = options;

    if (options.maxPages !== undefined && (!Number.isSafeInteger(options.maxPages) || options.maxPages < 1)) {
      throw new Error('Invalid copy page limit.');
    }
    // Get source page information
    const sourcePage = await this.getPageForEdit(sourcePageId);
    const sourceInfo = await this.getPageInfo(sourcePageId);
    
    // Determine new title
    const finalTitle = newTitle || `${sourcePage.title}${copySuffix}`;
    
    if (!quiet && onProgress) {
      onProgress(`Copying root: ${sourcePage.title} -> ${finalTitle}`);
    }

    // Create the root copied page
    const newRootPage = await this.createChildPage(
      finalTitle,
      sourceInfo.space.key,
      targetParentId,
      sourcePage.content,
      'storage'
    );

    if (!quiet && onProgress) {
      onProgress(`Root page created: ${newRootPage.title} (ID: ${newRootPage.id})`);
    }

    const result = {
      rootPage: newRootPage,
      copiedPages: [newRootPage],
      failures: [],
      totalCopied: 1,
    };

    // Precompile exclude patterns once for efficiency
    const compiledExclude = Array.isArray(excludePatterns)
      ? excludePatterns.filter(Boolean).map(p => this.globToRegExp(p))
      : [];

    await this.copyChildrenRecursive(
      sourcePageId,
      newRootPage.id,
      0,
      {
        spaceKey: sourceInfo.space.key,
        maxPages: options.maxPages,
        maxDepth,
        excludePatterns,
        compiledExclude,
        onProgress,
        quiet,
        delayMs,
      },
      result
    );

    result.totalCopied = result.copiedPages.length;
    return result;
  }

  /**
   * Build a tree structure from flat array of pages
   */
  buildPageTree(pages, rootPageId) {
    const pageMap = new Map();
    const tree = [];

    // Create nodes
    pages.forEach(page => {
      pageMap.set(page.id, { ...page, children: [] });
    });

    // Link by parentId if available; otherwise attach to root
    pages.forEach(page => {
      const node = pageMap.get(page.id);
      const parentId = page.parentId;
      if (parentId && pageMap.has(parentId)) {
        pageMap.get(parentId).children.push(node);
      } else if (parentId === rootPageId || !parentId) {
        tree.push(node);
      } else {
        // Parent not present in the list; treat as top-level under root
        tree.push(node);
      }
    });

    return tree;
  }

  /**
   * Recursively copy pages maintaining hierarchy
   */
  async copyChildrenRecursive(sourceParentId, targetParentId, currentDepth, opts, result) {
    const { spaceKey, maxDepth, excludePatterns, compiledExclude = [], onProgress, quiet, delayMs = 100 } = opts || {};

    if (currentDepth >= maxDepth) {
      return;
    }

    const children = await this.getChildPages(sourceParentId);
    for (let i = 0; i < children.length; i++) {
      const child = children[i];
      const patterns = (compiledExclude && compiledExclude.length) ? compiledExclude : excludePatterns;
      if (this.shouldExcludePage(child.title, patterns)) {
        if (!quiet && onProgress) {
          onProgress(`Skipped: ${child.title}`);
        }
        continue;
      }

      // Descendants can appear between the approved preview and the actual traversal.
      if (opts.maxPages !== undefined && result.copiedPages.length + result.failures.length >= opts.maxPages) {
        result.failures.push({ id: child.id, title: child.title, error: 'Copy exceeds maxPages.' });
        return;
      }
      if (!quiet && onProgress) {
        onProgress(`Copying: ${child.title}`);
      }

      try {
        // Fetch full content to ensure complete copy
        const fullChild = await this.getPageForEdit(child.id);
        const newPage = await this.createChildPage(
          fullChild.title,
          spaceKey,
          targetParentId,
          fullChild.content,
          'storage'
        );

        result.copiedPages.push(newPage);
        if (!quiet && onProgress) {
          onProgress(`Created: ${newPage.title} (ID: ${newPage.id})`);
        }

        // Rate limiting safety: only pause between siblings
        if (delayMs > 0 && i < children.length - 1) {
          await new Promise(resolve => setTimeout(resolve, delayMs));
        }

        // Recurse into this child's subtree
        await this.copyChildrenRecursive(child.id, newPage.id, currentDepth + 1, opts, result);
      } catch (error) {
        if (!quiet && onProgress) {
          const status = error?.response?.status;
          const statusText = error?.response?.statusText;
          const msg = status ? `${status} ${statusText || ''}`.trim() : error.message;
          onProgress(`Failed: ${child.title} - ${msg}`);
        }
        result.failures.push({
          id: child.id,
          title: child.title,
          error: error.message,
          status: error?.response?.status || null
        });
        // Continue with other pages (do not throw)
        continue;
      }
    }
  }

  /**
   * Convert a simple glob pattern to a safe RegExp
   * Supports '*' → '.*' and '?' → '.', escapes other regex metacharacters.
   */
  globToRegExp(pattern, flags = 'i') {
    // Escape regex special characters: . + ^ $ { } ( ) | [ ] \
    // Note: backslash must be escaped properly in string and class contexts
    const escaped = pattern.replace(/[.+^${}()|[\]\\]/g, '\\$&');
    const regexPattern = escaped
      .replace(/\*/g, '.*')
      .replace(/\?/g, '.');
    return new RegExp(`^${regexPattern}$`, flags);
  }

  /**
   * Check if a page should be excluded based on patterns
   */
  shouldExcludePage(title, excludePatterns) {
    if (!excludePatterns || excludePatterns.length === 0) {
      return false;
    }

    return excludePatterns.some(pattern => {
      if (pattern instanceof RegExp) return pattern.test(title);
      return this.globToRegExp(pattern).test(title);
    });
  }

  matchesPattern(value, patterns) {
    if (!patterns) {
      return true;
    }

    const list = Array.isArray(patterns) ? patterns.filter(Boolean) : [patterns];
    if (list.length === 0) {
      return true;
    }

    return list.some((pattern) => this.globToRegExp(pattern).test(value));
  }

  normalizeAttachment(raw) {
    return {
      id: raw.id,
      title: raw.title,
      mediaType: raw.metadata?.mediaType || raw.type || '',
      fileSize: raw.extensions?.fileSize || 0,
      version: raw.version?.number || 1,
      downloadLink: this.toAbsoluteUrl(raw._links?.download)
    };
  }

  normalizeUser(user) {
    if (!user) {
      return null;
    }

    return {
      displayName: user.displayName || user.publicName || user.username || user.userKey || user.accountId || 'Unknown',
      accountId: user.accountId,
      userKey: user.userKey,
      username: user.username,
      email: user.email
    };
  }

  normalizeAncestors(rawAncestors = []) {
    if (!Array.isArray(rawAncestors)) {
      return [];
    }

    return rawAncestors.map((ancestor) => {
      const id = ancestor?.id ?? ancestor;
      return {
        id: id !== undefined && id !== null ? String(id) : null,
        type: ancestor?.type || null,
        title: ancestor?.title || null
      };
    }).filter((ancestor) => ancestor.id);
  }

  normalizeSpace(space) {
    if (!space) {
      return null;
    }

    return {
      key: space.key || null,
      name: space.name || null
    };
  }

  getPageParentId(ancestors = []) {
    if (!Array.isArray(ancestors) || ancestors.length === 0) {
      return null;
    }

    return ancestors[ancestors.length - 1].id || null;
  }

  normalizePage(raw, overrides = {}) {
    const space = overrides.space === undefined
      ? this.normalizeSpace(raw?.space)
      : this.normalizeSpace(overrides.space);
    const ancestors = overrides.ancestors || this.normalizeAncestors(raw?.ancestors);
    const spaceKey = overrides.spaceKey || space?.key || null;
    const id = raw?.id !== undefined && raw?.id !== null ? String(raw.id) : null;
    const webui = raw?._links?.webui || null;
    const linksBase = raw?._links?.base || null;
    const fallbackUrl = (spaceKey && id)
      ? `${this.webUrlPrefix}/spaces/${spaceKey}/pages/${id}`
      : null;

    return {
      id,
      title: raw?.title || '',
      type: raw?.type || null,
      status: raw?.status || null,
      space,
      spaceKey,
      parentId: overrides.parentId === undefined
        ? (this.getPageParentId(ancestors) || (raw?.parentId != null ? String(raw.parentId) : null))
        : (overrides.parentId === null ? null : String(overrides.parentId)),
      version: overrides.version !== undefined ? overrides.version : (raw?.version?.number || null),
      url: overrides.url || this.toAbsoluteUrl(webui, linksBase) || (fallbackUrl ? this.buildUrl(fallbackUrl) : null),
      ancestors,
      depth: overrides.depth,
      author: overrides.author !== undefined ? overrides.author : this.normalizeUser(raw?.history?.createdBy),
      lastUpdatedBy: overrides.lastUpdatedBy !== undefined ? overrides.lastUpdatedBy : this.normalizeUser(raw?.version?.by),
      createdAt: overrides.createdAt !== undefined ? overrides.createdAt : (raw?.history?.createdDate || null),
      updatedAt: overrides.updatedAt !== undefined ? overrides.updatedAt : (raw?.version?.when || null)
    };
  }

  buildUrl(path) {
    const normalized = path && !path.startsWith('/') ? `/${path}` : (path || '');
    return `${this.protocol}://${this.domain}${normalized}`;
  }

  buildWebUrl(path) {
    return buildSiteUrl(this.siteUrl, path) || this.buildUrl(path);
  }

  configuredOrigin() {
    if (!this.domain) {
      return null;
    }
    try {
      return new URL(`${this.protocol}://${this.domain}`).origin;
    } catch {
      return null;
    }
  }

  isSameOriginAsConfigured(url) {
    const expected = this.configuredOrigin();
    if (!url || !expected) {
      return false;
    }
    try {
      return new URL(url).origin === expected;
    } catch {
      return false;
    }
  }

  assertSameOrigin(url) {
    if (this.isSameOriginAsConfigured(url)) {
      return;
    }
    let actualOrigin;
    try {
      actualOrigin = new URL(url).origin;
    } catch {
      actualOrigin = String(url);
    }
    const expectedOrigin = this.configuredOrigin() ?? `${this.protocol}://${this.domain}`;
    throw new Error(
      `Refusing to send credentials to "${actualOrigin}": origin does not match the configured Confluence origin "${expectedOrigin}". This may indicate a tampered or misconfigured API response, or an http downgrade against an https-configured client.`
    );
  }

  joinBaseUrl(baseUrl, path) {
    if (!baseUrl) {
      return null;
    }

    const normalizedBase = baseUrl.endsWith('/') ? baseUrl.slice(0, -1) : baseUrl;
    const normalizedPath = path.startsWith('/') ? path : `/${path}`;
    return `${normalizedBase}${normalizedPath}`;
  }

  toAbsoluteUrl(pathOrUrl, baseUrl = null) {
    if (!pathOrUrl) {
      return null;
    }

    if (pathOrUrl.startsWith('http://') || pathOrUrl.startsWith('https://')) {
      return pathOrUrl;
    }

    if (baseUrl) {
      return this.joinBaseUrl(baseUrl, pathOrUrl);
    }

    const pathWithPrefix = this.webUrlPrefix && !pathOrUrl.startsWith(this.webUrlPrefix)
      ? `${this.webUrlPrefix}${pathOrUrl}`
      : pathOrUrl;
    return this.buildUrl(pathWithPrefix);
  }

  parseNextStart(nextLink) {
    if (!nextLink) {
      return null;
    }

    const match = nextLink.match(/[?&]start=(\d+)/);
    if (!match) {
      return null;
    }

    const value = parseInt(match[1], 10);
    return Number.isNaN(value) ? null : value;
  }

  parseNextCursor(nextLink) {
    if (!nextLink) {
      return null;
    }

    try {
      return new URL(nextLink, this.v2BaseUrl()).searchParams.get('cursor');
    } catch {
      return null;
    }
  }

  parsePositiveInt(value, fallback) {
    const parsed = parseInt(value, 10);
    if (Number.isNaN(parsed) || parsed < 0) {
      return fallback;
    }
    return parsed;
  }

  sleep(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
  }

  /**
   * Delay before retrying a throttled request: honor a positive Retry-After
   * (seconds or HTTP-date), otherwise exponential backoff.
   *
   * A Retry-After that is missing, unparsable, zero, negative, or an HTTP-date
   * that is not in the future names no wait, so it is treated like a missing
   * one. Confluence Data Center sends `Retry-After: 0` even on 429 responses;
   * honoring it literally would fire every retry at once, fail again, and use
   * up all attempts within milliseconds.
   */
  retryDelayMs(response, attempt) {
    const retryAfterMs = this.retryAfterMs(response);
    if (retryAfterMs > 0) return retryAfterMs;
    return Math.min(this.retryBaseDelayMs * 2 ** attempt, MAX_RETRY_DELAY_MS);
  }

  /**
   * The wait a response asks for with Retry-After (seconds or HTTP-date),
   * capped at the maximum delay; 0 when it names no usable wait.
   */
  retryAfterMs(response) {
    const retryAfter = response?.headers?.['retry-after'];
    if (retryAfter === undefined || retryAfter === null || retryAfter === '') return 0;
    const seconds = Number(retryAfter);
    const waitMs = Number.isFinite(seconds)
      ? seconds * 1000
      : Date.parse(retryAfter) - Date.now();
    // NaN (unparsable) and non-positive waits name no wait.
    return waitMs > 0 ? Math.min(waitMs, MAX_RETRY_DELAY_MS) : 0;
  }

  /**
   * Accumulate results across start/limit pages until the server stops
   * returning a next link or `maxResults` is reached (null = unlimited).
   * `fetchPage({ limit, start })` must resolve to `{ results, nextStart }`.
   */
  async collectPaginated(fetchPage, { maxResults = null, pageSize, start = 0 }) {
    const items = [];
    let hasNext = true;
    while (hasNext) {
      if (maxResults !== null && items.length >= maxResults) break;
      const limit = maxResults === null
        ? pageSize
        : Math.min(pageSize, maxResults - items.length);
      const page = await fetchPage({ limit, start });
      items.push(...page.results);

      hasNext = page.nextStart !== null && page.nextStart !== undefined;
      if (hasNext) {
        start = page.nextStart;
      }
    }
    return maxResults !== null ? items.slice(0, maxResults) : items;
  }

  async rawRequest(method, endpoint, options = {}) {
    const { headers = {}, params, data } = options;

    let url;
    if (/^https?:\/\//i.test(endpoint)) {
      url = endpoint;
      // A full URL is sent through the authenticated client, whose default
      // headers carry the Authorization (and Cookie) credentials. Refuse to
      // send them to anything but the configured origin so a crafted endpoint
      // (or an http:// downgrade) can't exfiltrate the token. Mirrors the
      // download-path guard. Relative/absolute-path endpoints resolve against
      // the configured host below and are unaffected.
      this.assertSameOrigin(url);
    } else if (endpoint.startsWith('/')) {
      url = `${this.protocol}://${this.domain}${endpoint}`;
    } else {
      url = endpoint;
    }

    const response = await this.client.request({
      method: method.toUpperCase(),
      url,
      headers,
      params,
      data,
    });

    return {
      status: response.status,
      headers: response.headers,
      data: response.data,
    };
  }
}

ConfluenceClient.createLocalConverter = function (options = {}) {
  const instance = Object.create(ConfluenceClient.prototype);
  const converterOptions = options.siteUrl && !options.buildUrl
    ? {
      ...options,
      buildUrl: (path) => buildSiteUrl(options.siteUrl, path) || path,
    }
    : options;
  instance.converter = new MacroConverter(converterOptions);
  instance.markdown = instance.converter.markdown;
  return instance;
};

module.exports = ConfluenceClient;
module.exports.NAMED_ENTITIES = NAMED_ENTITIES;
