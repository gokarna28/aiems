import { Inject, Injectable } from '@nestjs/common';
import { z } from 'zod';
import type { ApiEnv } from '../../common/config';
import { API_ENV } from '../../common/infrastructure.module';

/**
 * Server-side Forager company lookup.
 *
 * Configuration (server-side environment only, never exposed to the browser):
 * - FORAGER_ACCOUNT_ID: account ID from the Forager Profile page (https://app.forager.ai).
 *   Sent in the request path.
 * - FORAGER_API_KEY: Forager API key (https://app.forager.ai/keys).
 *   Sent in the X-API-KEY header. Do not log it or ship it to client code.
 *
 * Endpoint: POST https://api-v2.forager.ai/api/{account_id}/datastorage/organization_search/
 * Docs: https://www.forager.ai/docs/quickstart
 * Each request costs 1 Forager credit (https://www.forager.ai/docs/credits).
 */
export const FORAGER_API_BASE_URL = 'https://api-v2.forager.ai';
export const FORAGER_COMPANY_SEARCH_CREDIT_COST = 1;
export const FORAGER_REQUEST_TIMEOUT_MS = 10_000;

export type ForagerErrorCode =
  | 'not_configured'
  | 'invalid_request'
  | 'unauthorized'
  | 'credits_exhausted'
  | 'forbidden'
  | 'rate_limited'
  | 'timeout'
  | 'invalid_response'
  | 'api_error';

export class ForagerError extends Error {
  constructor(
    public readonly code: ForagerErrorCode,
    message: string,
    public readonly status?: number,
  ) {
    super(message);
    this.name = 'ForagerError';
  }
}

export interface ForagerCompany {
  id: number;
  name: string;
  legalName: string | null;
  domain: string | null;
  website: string | null;
  description: string | null;
  foundedDate: string | null;
  employeesRange: string | null;
  employeesAmount: number | null;
  location: string | null;
}

const companySearchResultSchema = z
  .object({
    id: z.number().int(),
    name: z.string(),
    legal_name: z.string().nullable().optional(),
    domain: z.string().nullable().optional(),
    website: z.string().nullable().optional(),
    description: z.string().nullable().optional(),
    founded_date: z.string().nullable().optional(),
    employees_range: z.string().nullable().optional(),
    employees_amount: z.number().int().nullable().optional(),
    location: z
      .object({ name: z.string() })
      .passthrough()
      .nullable()
      .optional(),
  })
  .passthrough();

const companySearchResponseSchema = z.object({
  search_results: z.array(companySearchResultSchema),
  total_search_results: z.number().int().optional(),
});

type CompanySearchResult = z.infer<typeof companySearchResultSchema>;

function mapCompany(result: CompanySearchResult): ForagerCompany {
  return {
    id: result.id,
    name: result.name,
    legalName: result.legal_name ?? null,
    domain: result.domain ?? null,
    website: result.website ?? null,
    description: result.description ?? null,
    foundedDate: result.founded_date ?? null,
    employeesRange: result.employees_range ?? null,
    employeesAmount: result.employees_amount ?? null,
    location: result.location?.name ?? null,
  };
}

function normalizeDomain(input: string): string {
  const value = input.trim().toLowerCase();
  if (!value) {
    return '';
  }
  try {
    const candidate = value.includes('://') ? value : `https://${value}`;
    return new URL(candidate).hostname.replace(/\.$/, '');
  } catch {
    return '';
  }
}

function isAbortError(error: unknown): boolean {
  return error instanceof Error && error.name === 'AbortError';
}

function mapHttpError(status: number): ForagerError {
  switch (status) {
    case 400:
      return new ForagerError(
        'invalid_request',
        'Forager rejected the request body (400).',
        status,
      );
    case 401:
      return new ForagerError(
        'unauthorized',
        'Forager rejected the API key (401). Check FORAGER_API_KEY.',
        status,
      );
    case 402:
      return new ForagerError(
        'credits_exhausted',
        'Forager credits are exhausted (402). Add credits to the Forager account.',
        status,
      );
    case 403:
      return new ForagerError(
        'forbidden',
        'Forager denied access (403). Check that FORAGER_ACCOUNT_ID matches the API key account.',
        status,
      );
    case 429:
      return new ForagerError(
        'rate_limited',
        'Forager rate limit reached (429). Retry later.',
        status,
      );
    default:
      return new ForagerError(
        'api_error',
        `Forager returned HTTP ${status}.`,
        status,
      );
  }
}

@Injectable()
export class ForagerService {
  constructor(@Inject(API_ENV) private readonly env: ApiEnv) {}

  isConfigured(): boolean {
    return Boolean(
      this.env.FORAGER_ACCOUNT_ID?.trim() && this.env.FORAGER_API_KEY?.trim(),
    );
  }

  /**
   * Search Forager for one public company by domain.
   * Returns null when Forager has no matching company record.
   * Costs 1 Forager credit per request.
   */
  async lookupCompanyByDomain(domain: string): Promise<ForagerCompany | null> {
    const accountId = this.env.FORAGER_ACCOUNT_ID?.trim();
    const apiKey = this.env.FORAGER_API_KEY?.trim();
    if (!accountId || !apiKey) {
      throw new ForagerError(
        'not_configured',
        'Forager is not configured. Set FORAGER_ACCOUNT_ID and FORAGER_API_KEY in server-side environment variables.',
      );
    }

    const normalizedDomain = normalizeDomain(domain);
    if (!normalizedDomain) {
      throw new ForagerError(
        'invalid_request',
        'A company domain is required for the Forager lookup.',
      );
    }

    const url = `${FORAGER_API_BASE_URL}/api/${encodeURIComponent(accountId)}/datastorage/organization_search/`;
    const controller = new AbortController();
    const timer = setTimeout(
      () => controller.abort(),
      FORAGER_REQUEST_TIMEOUT_MS,
    );

    try {
      const response = await fetch(url, {
        method: 'POST',
        headers: {
          'X-API-KEY': apiKey,
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({ domains: [normalizedDomain], page: 0 }),
        signal: controller.signal,
      });

      if (response.status === 404) {
        return null;
      }
      if (!response.ok) {
        throw mapHttpError(response.status);
      }

      let payload: unknown;
      try {
        payload = await response.json();
      } catch (error) {
        if (isAbortError(error)) {
          throw new ForagerError(
            'timeout',
            `Forager request timed out after ${FORAGER_REQUEST_TIMEOUT_MS} ms.`,
          );
        }
        throw new ForagerError(
          'invalid_response',
          'Forager returned a response that was not valid JSON.',
          response.status,
        );
      }

      const parsed = companySearchResponseSchema.safeParse(payload);
      if (!parsed.success) {
        throw new ForagerError(
          'invalid_response',
          'Forager returned an unexpected company search response.',
          response.status,
        );
      }

      const first = parsed.data.search_results[0];
      return first ? mapCompany(first) : null;
    } catch (error) {
      if (error instanceof ForagerError) {
        throw error;
      }
      if (isAbortError(error) || controller.signal.aborted) {
        throw new ForagerError(
          'timeout',
          `Forager request timed out after ${FORAGER_REQUEST_TIMEOUT_MS} ms.`,
        );
      }
      throw new ForagerError(
        'api_error',
        'Forager request failed before a response was received.',
      );
    } finally {
      clearTimeout(timer);
    }
  }
}
