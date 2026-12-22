import test from 'node:test';
import assert from 'node:assert/strict';
import { applyReview, checkClaim, cleanReferences, passage, sourceKind, stripClaimIds } from '../src/verify.js';

const pages = [{ url: 'https://docs.acme.com/oauth/', requested: 'https://docs.acme.com/oauth', title: 'OAuth', text: 'Apps can be installed in up to **25** accounts\nbefore they are listed. Reviews take “10 business days”.' }];
const claim = (quote, source_url = 'https://docs.acme.com/oauth') => ({ id: 'c1', text: 't', quote, source_url });

test('accepts an exact quote despite formatting differences', () => {
  assert.equal(checkClaim(claim('can be installed in up to 25 accounts before they are listed'), pages, ['acme.com']).status, 'documented');
  assert.equal(checkClaim(claim('Reviews take "10 business days"'), pages, ['acme.com']).status, 'documented');
});
test('rejects a changed number', () => assert.equal(checkClaim(claim('can be installed in up to 50 accounts'), pages, ['acme.com']).status, 'unconfirmed'));
test('rejects a number that is only part of a longer one', () => assert.equal(checkClaim(claim('be installed in up to 2'), pages, ['acme.com']).status, 'unconfirmed'));
test('rejects pages that were never opened', () => assert.match(checkClaim(claim('can be installed in up to 25 accounts', 'https://docs.acme.com/other'), pages, ['acme.com']).problem, /not opened/));
test('rejects quotes too short to mean anything', () => assert.equal(checkClaim(claim('25 accounts'), pages, ['acme.com']).status, 'unconfirmed'));
test('separates official docs from forums and lookalike domains', () => {
  assert.equal(sourceKind('https://docs.acme.com/x', ['acme.com']), 'documented');
  assert.equal(sourceKind('https://community.acme.com/t/1', ['acme.com']), 'reported');
  assert.equal(sourceKind('https://notacme.com/x', ['acme.com']), 'reported');
  assert.equal(sourceKind('https://reddit.com/r/acme', ['acme.com']), 'reported');
});
test('drops references to claims that do not exist', () => assert.deepEqual(cleanReferences({ a: { evidence: ['c1', 'c9', 'c1'] } }, new Set(['c1'])).a.evidence, ['c1']));
test('review edits are applied, but not if they bring in an unknown number', () => {
  const claims = [{ id: 'c1', text: 'Reviews are on hold', quote: 'reviews are temporarily on hold', as_of: '2026-10-02', status: 'reported' }];
  const guide = { console_url: 'https://acme.com/reviews are paused', verdict: { headline: 'Good news, reviews are paused right now.', cost: 'It is entirely free' } };
  const out = applyReview(guide, claims, { problems: [{ id: 'c1', verdict: 'unsupported', corrected: '', reason: 'r' }], edits: [
    { find: 'reviews are paused right now', replace: 'reviews were on hold as of 2 October 2026', reason: 'undated' },
    { find: 'It is entirely free', replace: 'It costs $99', reason: 'invented' },
  ] });
  assert.equal(guide.verdict.headline, 'Good news, reviews were on hold as of 2 October 2026.');
  assert.equal(guide.verdict.cost, 'It is entirely free');
  assert.equal(out.claims[0].status, 'unconfirmed');
  assert.equal(out.corrections.length, 2);
});
test('claim IDs are taken out of sentences but kept in evidence', () => {
  assert.deepEqual(stripClaimIds({ a: { text: 'Lasts 1 hour (c20), then ends (c1, c2).', evidence: ['c20'] } }), { a: { text: 'Lasts 1 hour, then ends.', evidence: ['c20'] } });
});
test('the reviewer is shown where a claim gets its other figures', () => {
  const page = { url: 'https://a.com/t', text: `Refresh tokens last 90 days for every app. ${'filler text '.repeat(200)} The access token expires after 3600 seconds.` };
  assert.match(passage({ source_url: 'https://a.com/t', quote: 'Refresh tokens last 90 days for every app', text: 'Refresh tokens last 90 days and access tokens 3600 seconds.' }, [page]), /elsewhere on the page\].*3600/s);
});
