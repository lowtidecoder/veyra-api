import test from 'node:test';
import assert from 'node:assert/strict';
import { createSupportServer } from '../server.mjs';
import { createSupportClient, SUPPORT_TOPICS } from '../sdk/index.mjs';

test('all preset SDK topics return matching public API answers with sources', async () => {
  const server = createSupportServer({ perClient: 20, global: 50 });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  try {
    const client = createSupportClient({
      origin: 'https://veyra-preview.example',
      fetch: (url, options) => {
        assert.equal(url, 'https://veyra-preview.example/v1/lookup');
        assert.deepEqual(Object.keys(JSON.parse(options.body)), ['question']);
        return fetch('http://127.0.0.1:' + server.address().port + '/v1/lookup', options);
      },
    });
    for (const topic of Object.keys(SUPPORT_TOPICS)) {
      const result = await client.lookup(topic);
      assert.ok(result?.answer && result.sources.length, topic);
    }
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
});
