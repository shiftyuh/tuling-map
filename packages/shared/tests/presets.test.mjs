import test from 'node:test';
import assert from 'node:assert/strict';
import { renderUrlTemplate } from '../src/presets.ts';

test('renderUrlTemplate builds clean Amap MCP URL and trims whitespace', () => {
  const url = renderUrlTemplate('https://mcp.amap.com/mcp?key={{AMAP_WEB_KEY}}', {
    AMAP_WEB_KEY: '  abc123def456  \n',
  });
  assert.equal(url, 'https://mcp.amap.com/mcp?key=abc123def456');
});

test('renderUrlTemplate extracts key if user pasted full Amap MCP URL into key field', () => {
  const url = renderUrlTemplate('https://mcp.amap.com/mcp?key={{AMAP_WEB_KEY}}', {
    AMAP_WEB_KEY: 'https://mcp.amap.com/mcp?key=my_real_key_789',
  });
  assert.equal(url, 'https://mcp.amap.com/mcp?key=my_real_key_789');
});

test('renderUrlTemplate strips accidental key= prefix in key field', () => {
  const url = renderUrlTemplate('https://mcp.amap.com/mcp?key={{AMAP_WEB_KEY}}', {
    AMAP_WEB_KEY: 'key=my_real_key_789',
  });
  assert.equal(url, 'https://mcp.amap.com/mcp?key=my_real_key_789');
});

test('renderUrlTemplate preserves full URL unencoded for custom-http preset', () => {
  const url = renderUrlTemplate('{{CUSTOM_URL}}', {
    CUSTOM_URL: '  https://mcp.amap.com/mcp?key=abc123  ',
  });
  assert.equal(url, 'https://mcp.amap.com/mcp?key=abc123');
});
