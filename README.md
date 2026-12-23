# Consent Path

Before users can connect an app through OAuth, the provider has to accept the developer's own OAuth app. That can take an hour or several months, and it's hard to know which before starting.

Consent Path answers that. Look up an app to get a guide, or enter any app name or website and watch an agent research it and write one.

**Live site:** https://consent-path.onrender.com (the first visit can take about a minute to load)

Each guide covers:

- how hard it is, how long the work takes, and how long the provider's review takes
- how far you can get at each stage: just you, test users, the public
- what to have ready, and any cost or company requirement
- each step, marked as something an agent can do, something a person must do, or shared
- what to do when you get stuck
- what couldn't be confirmed, and how to find out

Every guide has its own link, plus Markdown and JSON versions for passing to a coding agent.

## Run it

You need Node 20.12 or newer.

```sh
npm install
cp .env.example .env
npm start
```

Open http://localhost:3000. The eight ready-made guides work without any keys. Writing new ones needs a `GEMINI_API_KEY`; a free `TAVILY_API_KEY` is strongly recommended for search. Other settings are explained in [.env.example](.env.example).

```sh
npm test                      # tests, no keys needed
npm run generate -- Airtable  # write a guide straight into the library
```

To host it on Render, create a Blueprint from this repository. [render.yaml](render.yaml) sets everything up and asks for the keys.

## The problem, and the part this covers

Three things are easy to mix up:

- **Provider app:** the OAuth app registered with Slack, Notion or whoever owns the data. The provider decides who may use it.
- **Integration:** the developer's own setup, which uses that app's client ID and secret.
- **User connection:** one person approving access. It only works for people the provider app is allowed to reach.

So a connection can work perfectly for the developer and still fail for everyone else. That is why each guide is organised by how far you can get (just you, test users, the public) and not only by setup steps.

With 6 to 8 hours, I put the effort into evidence and live generation instead of the number of guides. A wrong guide costs a developer more time than a missing one.

**Getting to 100 apps.** No code is written per app, so `npm run generate` can take a list. The two live test guides cost about $0.25 each and took about 80 seconds, which puts 92 more at roughly $23 and two hours, before human review. Keeping them true is the harder part. Next I would re-read sources on a schedule and rewrite a guide when a quote it relies on has changed, send people only the guides with conflicting or forum-only evidence, and move live jobs from the server's memory to a queue.

## The example guides

| | Apps | Why these |
|---|---|---|
| Composio has a managed app | Gmail, Slack, Notion | A security assessment, a marketplace with usage minimums, and one with almost no gate |
| Bring your own app | Klaviyo, Vimeo, Xero, Shopify, Webflow | Reviews reported on hold, approval only for uploads, connection limits, one submission at a time, and a review for every outside user |

## How a guide is made

1. **Identify.** Work out which app was meant and which web domains its provider runs.
2. **Research.** Open the provider's docs, published OAuth settings and recent forum reports. Code runs the first round; the agent then chooses what else to read.
3. **Write.** Each fact needs a source and a short exact quote.
4. **Check the quotes.** Ordinary code looks for each quote on the page. Facts that fail get one retry, then are shown as not confirmed.
5. **Check the meaning.** A second AI pass, which didn't write the guide, compares each fact with its surrounding text and corrects overstatements and undated news.
6. **Try the sign-in address.** A request with a made-up client ID shows whether the address responds.

## Key decisions

- **The model doesn't grade its own evidence.** Code decides whether a quote is real and whether the page belongs to the provider. Facts are labelled Documented, Reported or Not confirmed.
- **Stages, not one verdict.** "Needs review" is often only true for a marketplace listing. Slack, Notion and Klaviyo all let outside users connect without one, which can change a launch plan.
- **Unknowns are part of the guide.** A missing review time is useful to know, so guides say so instead of guessing.
- **Agent and human work are separate.** Anything involving identity, payment, legal terms, the provider login or a client secret needs a person.
- **Own search and page reader.** Guides are stored and shared, and Google's search tool doesn't allow that for its results. It also lets code check quotes against the exact text the agent read.
- **More than one AI provider.** Gemini's free plan runs out quickly, so the site moves to the next model. Paid use has a hard limit in code, because the provider only sends alerts.
- **Little machinery.** One Node server, one dependency, no build step.

## What checking the guides taught us

Key facts in the eight guides were compared with the providers' docs again, using a separate AI coding assistant. The site's "How we check" page lists the results for each app. The most useful ones:

| What was wrong | What changed |
|---|---|
| The second check removed Shopify's correct $19 fee, because the agent had cited the wrong page | The fee is back with the right source. The agent now puts one fact in each claim, and the checker sees more of the page |
| Vimeo's guide said to delete tokens at logout, which would break background agents. The terms also allow keeping them while needed | Corrected. The agent is told to keep every "or" and exception |
| Gmail's review was "several weeks", though Google publishes figures | Now 2–3 business days, 10 business days or 6 weeks, depending on the review |
| Vimeo and Xero guides had no sign-in addresses, because the reader couldn't open their docs | Better page reading, and the agent reads OAuth settings that providers publish |
| In a live test with `pipedrive.com`, 24 of 25 facts were labelled Reported, because Pipedrive's docs are on readme.io | Such a site now counts as official if its name matches and the provider links to it |
| A live test with `calendly.com` opened another person's AI-written guide, though it cited nothing from it | Sites on free app hosts, including this one, are no longer read |

### One real setup: Notion

A person signed in, accepted the terms, handled the secret and approved access. An AI assistant filled in the form and ran the connection. It took no review, and it answered things Notion's docs left open:

| Before | What happened |
|---|---|
| Rules for redirect addresses weren't published | `http://localhost` is accepted; `http://example.com` was changed to `https://` |
| Notion's pages disagreed on whether a connection's workspace can change later | The setup form says it can't |
| The docs said refreshing returns new tokens, not what happens to the old one | The old access token fails with a 401 straight away, so two jobs must not refresh at once |
| Nothing warned about default permissions | The form never asks. Our test connection requested page editing and user emails |

Still unverified: what a Gmail security assessment costs today, Xero's certification checklist, and whether Klaviyo's reviews have restarted.

## Limitations

- **Only Notion was set up for real**, and only in one workspace. The other guides are checked against documentation, plus a test that the sign-in address responds. No provider review was attempted.
- **A real quote can still be misread or out of date.** The second pass catches some of this, not all.
- **Pages behind a login can't be read**, and some public pages fail to load. Each guide's JSON lists the pages that couldn't be read.
- **Working times are estimates**, and are labelled that way.
- **Guides don't refresh themselves.** Each one shows the date its sources were read.
- **Live guides usually take one to two minutes.** The site limits how many can be written per hour and per day.
- **On a free host, the first visit can take about a minute** while the site wakes up. A restart also stops any guide being written at that moment.

## Where things are

| | |
|---|---|
| `src/agent.js` | The research, writing and checking steps |
| `src/verify.js` | Quote checks and source labels |
| `src/fetcher.js` | Page reading and search, with private network addresses blocked |
| `src/llm.js`, `src/budget.js` | AI providers, switching between them, and the spending limit |
| `src/server.js`, `src/render.js`, `src/store.js` | The site and its storage |
| `data/guides/` | The ready-made guides |
| `data/composio-directory.json` | Composio's app list, updated with `npm run sync-directory` |

Not affiliated with Composio or any provider covered here.
