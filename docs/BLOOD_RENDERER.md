# Blood-first, HTTP-first screening renderer

**HTTP remains the default crawl method.** An isolated Blood Browser 0.1.10 is the first JS-rendering attempt only when the worker successfully verifies isolation and the original guarded HTTP response contains self-contained inline JS. No website is navigated by Blood over the network. External-script/API pages, failed or unavailable renderers, and inconclusive evidence retain the existing secured Chromium path when that path was already warranted. A denied (401/403/429/robots), failed or external-domain response never reaches either renderer. Short genuinely static HTML skips rendering rather than loading a browser needlessly.

## Optimized candidate policy

- The existing HTTP fetcher performs robots/SSRF/DNS/redirect checks before passing same-site response bytes to the renderer. Blood accepts no URL tasks from a user, no remote subresource fetch, no cookies/headers/API tokens, and no alternate origin. Its returned JSON final URL and content type must match the approved HTTP source. A different final URL is rejected.
- More visible text is not sufficient. Existing ownership verdict, business fields, owned event facts/categories and keyword evidence must survive the replacement; gained source-backed fields, clearer existing-rule role or new discovered events/keywords justify accepting it. This captures metadata-only JS and inline JS even in a dense shell, without widening organiser ownership or making any new online requests for dense-shell cases. External dependency detection is conservative, not a completeness guarantee.
- One candidate render per homepage, no additional scan attempts or quota, max two simultaneous Blood processes with no unbounded waiting queue, 96 KiB inline input and 1.5 MB HTML output. Larger or unsuitable content uses the prior path. The file digest is verified once and its stat fingerprint checked per use; changed bytes must reverify. Three consecutive renderer failures disable it for that worker. Timeouts/output overflow kill the child; Docker containers have independent 6-second timeout and explicit random-name removal. No stderr/HTML in logs. Results include renderer identity in page/result evidence.
- The hosted worker bootstrap runs before restricted database credentials enter its environment. Pinned version v0.1.10 and compressed/uncompressed SHA-256 digests are hard-coded; no remote install script, latest release lookup or runtime update. The setup caches only the verified executable. Successful isolation+inline execution probe enables the engine; unavailable installation, image, sandbox or validation leaves Blood disabled. The quality PR workflow runs the same probe and synthetic tests without production secrets. Other workers remain HTTP/Chromium unless an approved isolated runtime and verified binary are configured.

## Isolation and limits

Blood upstream is unaudited; workers are not a sandbox and network/file access defaults permissive. See [upstream SECURITY.md](https://github.com/context-dot-dev/blood-browser/blob/5be02c6983c6550d00ddf0f5f15f11f7e05e67ec/SECURITY.md). Do not expose its CDP/HTTP/MCP ports or disable this wrapper.

Hosted Docker (preferred when available): pinned official Linux amd64 Ubuntu image digest `sha256:2cdbdced2e493da98397988c0b9d4da21e8d4e4294a9bda51ee17d2df95e246a`; local Unix Docker socket only, `--network none`, `--read-only`, unprivileged uid/gid, all capabilities dropped, no-new-privileges, read-only bind of only the verified executable, isolated tmpfs (32 MiB), no host socket/files/secrets inside container, 256 MiB RAM+swap ceiling, 0.75 CPU, 24 PIDs, 6-second in-container timeout, 8-second external timeout, random cleanup. `--pull=never` at render time. Guard inside the container verifies no external interface/route and no host workspace/socket. Website bytes are argv only, never shell source. The base-image checksum and release checksum provide integrity, not an independent security audit.

Namespace alternative: `unshare -Urn` + bwrap isolated PID/mount namespace with cap-drop ALL, no host filesystem except minimal read-only system runtime libraries and binary plus isolated proc/dev/tmp. Child verifies a different net namespace, no routes/external interface, no home/workspace/etc/run, then execs browser. Per-process CPU/address space/PIDs/file/descriptor limits, no core dumps, parent death/timeout terminates it. This is not an aggregate memory/CPU benchmark or risk-free security guarantee; Docker is preferred on hosted workers for aggregate limits. If either guard cannot be verified, do not use that renderer.

No paid service, production data mutation, external AI call, new queue attempt, or broad crawl is included.

## Measured offline synthetic regression

Same 12 labelled HTML fixtures from the earlier Blood experiment, same real `jobScan` path with injected raw HTTP fixture (no real network). Linux x64 namespace, 3 repeats, fixed time 2026-12-27. Existing production crawler source base 08765232745b0eced99734cc8d6964191a98106e; Blood binary is 0.1.10. Tests cover sync, Promise, timers, static, provider, directory, testimonial, malformed JS, metadata-only, dense shell, cancelled event and denied HTTP. Existing Chromium fixture fallback is stubbed: no external network and no fair live Chromium speed comparison.

| Metric | Raw HTTP fixture only | Earlier offline Blood experiment | Optimized isolated Blood selection |
|---|---:|---:|---:|
| Correct decisions / 12 | 6 | 10 | 12 |
| Correct source-backed fields / 68 | 13 | 46 | 68 |
| Unsupported confirmations, wrong/forbidden fields or bad source URLs | 0 | 0 | 0 |
| Median end-to-end job wall time | 104.59 ms | 232.37 ms | 156.87 ms |
| Mean job wall time | 108.21 ms | 219.14 ms | 153.74 ms |

Optimized candidate recovered all 22 previously missing expected field values without false confirmed ownership or wrong source in these fixtures. Median time about 32.5% lower than earlier isolated prototype (separate runs on disposable cloud; not a controlled fleet throughput benchmark). HTTP-only path still costs less for static data; 8 accepted renders of 12 candidate cases; 27 Blood attempts and 3 existing fallback callbacks across 3 repeats (malformed JS). The CI fidelity gate requires all 12 decisions, all 68 fields, 8 accepted renders, and zero unsupported/wrong/forbidden values or wrong-source attribution. Local actual isolated runtime covered denial, static/external dependency selection, raw conflict preservation, cross-origin rejection, timeout/output caps and concurrent-limit rejection.

A real hosted Docker run may have different latency. Real site precision/recall, external JavaScript/API-dependent sites, TLS conformance, JS compatibility at scale and production performance are unverified. Do not claim these fixture numbers represent real-world overall accuracy or speed.

To reproduce on a disposable Linux x64 cloud host: run `npm ci`, set `RUNNER_TEMP` and a fresh `GITHUB_ENV` output file, run `node scripts/prepare-blood-renderer.mjs` and source the env output only if the probe reported readiness. Then `node scripts/benchmark-blood.mjs 3`. Run `npm test` with the same environment for actual isolated runtime checks. Do not install/run upstream scripts or use a normal laptop or production credentials for experimental work.
