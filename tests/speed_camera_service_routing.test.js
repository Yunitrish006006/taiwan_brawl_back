import test from 'node:test';
import assert from 'node:assert/strict';
import { handleApiRequest } from '../src/api/api_router.js';

test('camera requests reach the data service with their query string', async () => {
  const request = new Request('https://example.org/api/speed-cameras/snapshot?version=abc');
  let forwarded;
  const env = { SPEED_CAMERA_API: { fetch: async input => {
    forwarded = input;
    return Response.json({ version: 'abc' });
  } } };
  const response = await handleApiRequest(request, env, new URL(request.url), {});
  assert.equal(response.status, 200);
  assert.equal(forwarded.url, request.url);
  assert.deepEqual(await response.json(), { version: 'abc' });
});

test('camera requests report an unavailable service when unconfigured', async () => {
  const request = new Request('https://example.org/api/speed-cameras/manifest');
  const response = await handleApiRequest(request, {}, new URL(request.url), {});
  assert.equal(response.status, 503);
});
