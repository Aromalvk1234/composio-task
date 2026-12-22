const str = (description) => ({ type: 'string', description });
const list = (items, description) => ({ type: 'array', items, description });
const obj = (properties, description) => ({ type: 'object', properties, required: Object.keys(properties), ...(description && { description }) });
const evidence = list({ type: 'string' }, 'IDs of the claims that support this, such as ["c1","c4"]. Empty when it is your own judgement.');

export const identitySchema = obj({
  found: { type: 'boolean', description: 'False if this is not a real app or service you can identify.' },
  name: str('The common product name, e.g. "Klaviyo".'),
  website: str('Main website URL.'),
  official_domains: list({ type: 'string' }, 'Domains the provider runs itself, including docs, developer and support domains. No community mirrors.'),
  start_urls: list({ type: 'string' }, 'Up to 6 developer documentation pages most likely to cover creating an OAuth app, limits, and review.'),
  note: str('If the name is ambiguous, say which product you chose. Otherwise empty.'),
});

export const claimSchema = obj({
  id: str('c1, c2, c3 and so on.'),
  text: str('One specific fact in plain English.'),
  source_url: str('The exact URL of a page you opened that states it.'),
  as_of: str('Date the source gives for this, as YYYY-MM-DD or YYYY-MM. Always fill it for forum posts, announcements and anything temporary. Empty for undated docs.'),
  quote: str('6 to 25 consecutive words copied exactly from that page. Never paraphrase, join separate passages or fix typos.'),
});

export const reviewSchema = obj({
  problems: list(obj({
    id: str('Claim ID.'),
    verdict: { type: 'string', enum: ['overstated', 'unsupported'], description: 'overstated = the source supports a weaker or narrower statement. unsupported = it does not support it at all.' },
    corrected: str('For overstated: the claim rewritten so the passage fully supports it. Otherwise empty.'),
    reason: str('One plain sentence.'),
  }), 'Only claims with a real problem. Empty if there are none.'),
  edits: list(obj({
    find: str('Exact text copied from one field of the guide.'),
    replace: str('The corrected text. Add no new facts or numbers.'),
    reason: str('One plain sentence.'),
  }), 'Changes to guide wording that goes beyond the claims, or that states dated or temporary news without its date.'),
});

export const guideSchema = obj({
  oauth_support: { type: 'string', enum: ['yes', 'no', 'unclear'], description: 'Whether third-party developers can register an OAuth app with this provider.' },
  tagline: str('What the product is, in under 12 words.'),
  console_url: str('Where a developer creates the app. Empty if not found.'),
  docs_url: str('Best official starting page for OAuth.'),
  claims: list(claimSchema, 'Every fact the guide relies on: access limits, review steps, waits, costs, account needs, token lifetimes, redirect rules. 12 to 25 claims.'),
  verdict: obj({
    difficulty: { type: 'string', enum: ['easy', 'moderate', 'hard', 'closed'], description: 'For an individual developer reaching real users. closed = new developers cannot get in.' },
    headline: str('The single most useful sentence for someone deciding whether to start. Under 22 words.'),
    hands_on: str('Working time to a first successful connection, as a range, e.g. "1–2 hours".'),
    public_effort: str('Extra working time to open to the public, as a range. "None" if nothing extra.'),
    wait: str('Provider waiting time in a few words. "None" if no approval. "Not published" if the provider gives no figure. Never invent one.'),
    cost: str('Cost in a few words, e.g. "Free" or "$19 once to go public". "Not confirmed" if you found nothing.'),
    individual: { type: 'string', enum: ['yes', 'limited', 'no', 'unknown'], description: 'Can one person without a registered company open the app to the public?' },
    individual_note: str('One sentence explaining that answer.'),
    evidence,
  }),
  stages: list(obj({
    stage: { type: 'string', enum: ['just_me', 'test_users', 'public'] },
    access: { type: 'string', enum: ['open', 'limited', 'gated', 'closed', 'unknown'], description: 'open = no approval; limited = works with a cap; gated = needs approval or payment first.' },
    summary: str('Who can connect at this stage and what caps apply. One or two sentences.'),
    to_get_here: str('What the developer must do to reach this stage. One sentence.'),
    evidence,
  }), 'Exactly three, in order: just_me, test_users, public. test_users covers any outside user reached without full public review. public means anyone can connect at scale, through a marketplace listing if the provider needs one.'),
  prerequisites: list(obj({ item: str('Something to have ready.'), why: str('Why, and at which stage.'), evidence })),
  steps: list(obj({
    title: str('Starts with a verb.'),
    detail: str('Exactly what to do: where to click, which values to enter, what to copy. Name real menu labels only if a page you read shows them.'),
    phase: { type: 'string', enum: ['set_up', 'test', 'go_public'] },
    who: { type: 'string', enum: ['agent', 'you', 'together'], description: 'agent = writing or testing code only. together = agent prepares and a person finishes; use it for anything behind the provider login or that shows a client secret. you = identity, payment, legal terms or a judgement call.' },
    who_note: str('Why, or what the agent prepares. Under 20 words.'),
    done_when: str('How to tell this step worked.'),
    evidence,
  }), '6 to 11 steps in the order a developer should do them.'),
  oauth: obj({
    authorize_url: str('Empty if not found.'),
    token_url: str('Empty if not found.'),
    pkce: str('Required, supported, or not mentioned.'),
    tokens: str('Access token lifetime and refresh behaviour.'),
    redirect_rules: str('HTTPS, localhost and exact-match rules.'),
    scopes: str('The smallest useful scopes, and which ones trigger extra review.'),
    evidence,
  }),
  blockers: list(obj({ problem: str('What the developer sees or runs into.'), why: str('The cause.'), next: str('What to do now, including who to contact if stuck.'), evidence }), '3 to 6, most likely first.'),
  unknowns: list(obj({ question: str('Something important you could not confirm, including where sources disagree.'), find_out: str('The quickest way to settle it.') })),
});
