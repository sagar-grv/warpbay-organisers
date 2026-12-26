# Source-backed extraction quality
Release regression base: 9fb0ccc6. The primary screening pipeline remains bounded and HTTP-first; the ownership classifier and keyword-only qualification remain distinct. No AI provider, paid service, migration, or scan quota was added.

## What changed
- Company facts: resolve JSON-LD graphs including linked/untyped address, contact point, organiser and place entities. Recognise full schema.org type URLs. Select explicit first-party organisation identity rather than arbitrary nested sponsor/location/participant entities. Source-backed contact candidates outrank weaker contact/footer text. Exclude participant/venue/privacy/job contacts, placeholders and malformed emails/telephone strings. Do not infer person names, country, or phone country codes.
- Events: keep office locations independent from event locations; scope portfolio headings to related cards (not global navigation); require real calendar evidence for an upcoming event. Preserve date ranges and source per field (common page source plus only distinct source overrides to limit storage), deduplicate equivalent ISO/named dates in a timezone-independent way, avoid merging contradictory venue fields, and exclude cancelled/postponed or year-only events from the upcoming projection. Event discovery with unverified ownership stays separate from confirmed company fields.
- Crawl: recognise additional public company-contact link vocabulary (Get in touch, enquiries, etc.) and prioritise contact links found on about pages inside existing same-host page limits. Robots, access-denial, HTTPS, SSRF and resource guards remain in place. No extra scan attempts or third-party lookups. Keyword-qualified users can still filter and find dated event discoveries; records remain explicitly unverified.
- Coverage: report first-party pages read, failures, source-backed values, absent values, incomplete page access, fields not selected for export, and not-applicable event fields. A blank value does not prove that a fact is absent on the whole site. A homepage-only scan may miss public contacts deeper in the site. Existing historical results are unchanged until rescanned/re-evaluated; the evidence UI labels their old missing-field list accordingly. Export continues to include selected core fields, and all technical metadata/event history are optional.

## Fixed regression comparison (offline, synthetic)
Run `node --test --test-force-exit tests/extraction-quality.test.mjs`. The hand-labelled HTML fixtures in `tests/fixtures/extraction-cases.mjs` cover ten websites/documents with explicit and deliberately misleading values. They contain no real private leads. Compare the same fixtures with `measure(pageEvidence,combineEvidence)` from the fixture module against the base and updated extractor.

| Metric | Base 9fb0ccc6 | Updated |
|---|---:|---:|
| Expected field values recovered correctly (33) | 17 | 33 |
| Expected field values wrong | 1 | 0 |
| Expected field values missing | 15 | 0 |
| Unsupported fields wrongly populated (18) | 15 | 0 |
| Unsupported fields correctly blank | 3 | 18 |

These are regression cases constructed to exercise known failure modes, not a random sample or production accuracy estimate. The historical 1,310-domain raw saved page evidence is not available in the current cloud checkout. Do not extrapolate the above numbers into a production precision/recall percentage or claim that contact addresses are deliverable. Re-run a separately labelled, permissioned holdout from stored evidence before making a production accuracy claim. No mass recrawl or live writes are needed for this test.
