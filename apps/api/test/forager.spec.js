"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const forager_service_1 = require("../src/modules/forager/forager.service");
const ENV = {
    FORAGER_ACCOUNT_ID: '1001',
    FORAGER_API_KEY: 'test-api-key',
};
const COMPANY_RESULT = {
    id: 42,
    name: 'Example Company',
    legal_name: 'Example Company Inc.',
    domain: 'example.com',
    website: 'https://example.com',
    description: 'Public example company record.',
    founded_date: '2001-01-01',
    employees_range: '11-50',
    employees_amount: 25,
    location: { id: 7, name: 'United States' },
};
function jsonResponse(status, body) {
    return new Response(JSON.stringify(body), {
        status,
        headers: { 'Content-Type': 'application/json' },
    });
}
const originalFetch = globalThis.fetch;
afterEach(() => {
    globalThis.fetch = originalFetch;
    jest.useRealTimers();
});
describe('ForagerService (unit)', () => {
    it('requests the official host with the account ID and API key header', async () => {
        const fetchMock = jest
            .fn()
            .mockResolvedValue(jsonResponse(200, {
            search_results: [COMPANY_RESULT],
            total_search_results: 1,
        }));
        globalThis.fetch = fetchMock;
        const service = new forager_service_1.ForagerService(ENV);
        const company = await service.lookupCompanyByDomain('https://Example.com/');
        expect(company).toEqual({
            id: 42,
            name: 'Example Company',
            legalName: 'Example Company Inc.',
            domain: 'example.com',
            website: 'https://example.com',
            description: 'Public example company record.',
            foundedDate: '2001-01-01',
            employeesRange: '11-50',
            employeesAmount: 25,
            location: 'United States',
        });
        expect(fetchMock).toHaveBeenCalledTimes(1);
        const [url, init] = fetchMock.mock.calls[0];
        expect(url).toBe('https://api-v2.forager.ai/api/1001/datastorage/organization_search/');
        expect(init.method).toBe('POST');
        expect(init.headers).toMatchObject({ 'X-API-KEY': 'test-api-key' });
        expect(JSON.parse(String(init.body))).toEqual({
            domains: ['example.com'],
            page: 0,
        });
    });
    it('returns null when Forager has no matching company', async () => {
        globalThis.fetch = jest
            .fn()
            .mockResolvedValue(jsonResponse(200, { search_results: [], total_search_results: 0 }));
        const service = new forager_service_1.ForagerService(ENV);
        await expect(service.lookupCompanyByDomain('example.com')).resolves.toBeNull();
    });
    it('maps 401 to an unauthorized error without leaking the API key', async () => {
        globalThis.fetch = jest
            .fn()
            .mockResolvedValue(jsonResponse(401, { detail: 'Invalid API key' }));
        const service = new forager_service_1.ForagerService(ENV);
        const error = await service
            .lookupCompanyByDomain('example.com')
            .catch((err) => err);
        expect(error).toBeInstanceOf(forager_service_1.ForagerError);
        expect(error.code).toBe('unauthorized');
        expect(error.status).toBe(401);
        expect(error.message).not.toContain('test-api-key');
    });
    it('maps 402 to a credits exhausted error', async () => {
        globalThis.fetch = jest
            .fn()
            .mockResolvedValue(jsonResponse(402, { detail: 'Insufficient credits' }));
        const service = new forager_service_1.ForagerService(ENV);
        const error = await service
            .lookupCompanyByDomain('example.com')
            .catch((err) => err);
        expect(error).toBeInstanceOf(forager_service_1.ForagerError);
        expect(error.code).toBe('credits_exhausted');
        expect(error.status).toBe(402);
    });
    it('maps 403 to a forbidden error for an account mismatch', async () => {
        globalThis.fetch = jest
            .fn()
            .mockResolvedValue(jsonResponse(403, { detail: 'Forbidden' }));
        const service = new forager_service_1.ForagerService(ENV);
        await expect(service.lookupCompanyByDomain('example.com')).rejects.toMatchObject({
            code: 'forbidden',
            status: 403,
        });
    });
    it('rejects with a timeout error when Forager does not answer in time', async () => {
        jest.useFakeTimers();
        globalThis.fetch = jest.fn((_url, init) => new Promise((_resolve, reject) => {
            init?.signal?.addEventListener('abort', () => {
                const error = new Error('The operation was aborted.');
                error.name = 'AbortError';
                reject(error);
            });
        }));
        const service = new forager_service_1.ForagerService(ENV);
        const promise = service.lookupCompanyByDomain('example.com');
        const assertion = expect(promise).rejects.toMatchObject({
            code: 'timeout',
        });
        await jest.advanceTimersByTimeAsync(forager_service_1.FORAGER_REQUEST_TIMEOUT_MS);
        await assertion;
    });
    it('requires server-side Forager configuration before making a request', async () => {
        const fetchMock = jest.fn();
        globalThis.fetch = fetchMock;
        const service = new forager_service_1.ForagerService({
            FORAGER_ACCOUNT_ID: '',
            FORAGER_API_KEY: '',
        });
        await expect(service.lookupCompanyByDomain('example.com')).rejects.toMatchObject({
            code: 'not_configured',
        });
        expect(fetchMock).not.toHaveBeenCalled();
    });
});
//# sourceMappingURL=forager.spec.js.map