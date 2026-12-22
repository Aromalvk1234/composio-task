import test from 'node:test';
import assert from 'node:assert/strict';
import { fetchRaw, htmlToText, isAnonymousSite, markdownPage, isPublicAddress, parsePublicUrl } from '../src/fetcher.js';

test('private and special addresses are refused', () => {
  for (const ip of ['127.0.0.1', '10.1.2.3', '172.20.0.1', '192.168.1.1', '169.254.169.254', '100.64.1.1', '0.0.0.0', '::1', 'fe80::1', 'fd00::1', '::ffff:127.0.0.1', '64:ff9b::7f00:1', '2002:7f00:1::']) assert.equal(isPublicAddress(ip), false, ip);
  for (const ip of ['8.8.8.8', '2606:4700::1111']) assert.equal(isPublicAddress(ip), true, ip);
});
test('unsafe URLs are refused', () => {
  for (const u of ['file:///etc/passwd', 'http://localhost/', 'http://127.0.0.1/', 'http://2130706433/', 'http://[::1]/', 'https://a:b@example.com', 'https://example.com:8080', 'nonsense']) assert.throws(() => parsePublicUrl(u), undefined, u);
});
test('a public name that points at a private address is refused', async () => {
  await assert.rejects(fetchRaw('http://localtest.me/'), /not public|ENOTFOUND|EAI_AGAIN/);
});
test('HTML becomes readable text with links', () => {
  const p = htmlToText('<title>A &amp; B</title><nav>menu</nav><script>x()</script><h2>Limits</h2><p>Up to 25&nbsp;installs.</p><a href="/review">Review</a>', 'https://a.com/docs/');
  assert.equal(p.title, 'A & B');
  assert.match(p.text, /## Limits\nUp to 25 installs\./);
  assert.doesNotMatch(p.text, /x\(\)|menu/);
  assert.deepEqual(p.links, [{ url: 'https://a.com/review', label: 'Review' }]);
});
test('links are found in unquoted HTML and in Markdown', () => {
  assert.equal(htmlToText('<a class=x href=/app-manifests/>Manifests</a>', 'https://a.com/').links[0].url, 'https://a.com/app-manifests/');
  const m = markdownPage('# Review\nSee [the rules](/rules.md#top) first.', 'https://a.com/docs/x');
  assert.equal(m.title, 'Review');
  assert.deepEqual(m.links, [{ url: 'https://a.com/rules.md', label: 'the rules' }]);
});

test('sites on free app hosts are not used as sources', () => {
  assert.ok(isAnonymousSite('https://some-guide.vercel.app/plan/acme'));
  assert.ok(isAnonymousSite('https://consent-path.onrender.com/g/acme'), 'our own guides included');
  assert.ok(!isAnonymousSite('https://vercel.com/docs'));
  assert.ok(!isAnonymousSite('https://acme.readme.io/docs'));
});
