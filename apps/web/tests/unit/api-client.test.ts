import { describe, expect, it } from 'vitest';
import { API_BASE_URL } from '../../src/lib/api-client';

describe('@aiem/web api-client', () => {
  it('defaults API_BASE_URL to localhost:4000', () => {
    expect(API_BASE_URL).toBe('http://localhost:4000');
  });
});
