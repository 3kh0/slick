---
name: slack-source
description: Download and search Slack's own client source for Slick work. Use when finding where Slack defines a component, thunk, fetcher or API call; when a plugin's patch stopped working after a Slack update; or before choosing a patch target. Works without a running app or a Slack sign-in.
---

# Slack source

`bun run slack-src` downloads Slack's web client from its CDN and splits it into one formatted file per webpack module. No sign-in is needed: the logged-out `https://app.slack.com/client` page carries the whole chunk map.

## Get a build

```sh
bun run slack-src fetch              # newest build on the CDN (~1,800 files, ~85 MB, ~25 s)
bun run slack-src fetch --from-app   # the exact build the dev app is running
bun run slack-src list
```

Builds land in `work/slack-src/<build>/modules/` (`gantry-<n>`, from the page's `cacheKey`). Re-running `fetch` for a build you have is a no-op. The CDN can be a release ahead of a running app, so use `--from-app` when you're comparing against what's on screen.

## Find things

Search the module files with `rg`. Slack names things in a few fixed shapes:

```sh
M=work/slack-src/<build>/modules
rg -l 'displayName = "MessageWrapper"' $M                  # components with a display name
rg -l 'function MessageWrapper\b|\bMessageWrapper = ' $M   # components without one
rg -l 'name: "handleDeepLink"' $M                          # thunks (`X.meta = { name: "…" }`)
rg -l '"filesInfoFetcher"' $M                              # fetchers: `(0, x.r)("filesInfoFetcher", "files.info")`
rg -l '"files.info"' $M                                    # API methods
```

Each file is one module factory `(function(e, t, n) { … })`. Its imports are `n("id")` calls, and that id's file is named by the same rule: URI-encoded, with each capital written as `,` plus the lowercase letter, so `Leo/` is `,leo%2f.js`. React-Redux wrappers render as `Connect(Name)`, which isn't in the source.

## After a Slack update

```sh
bun run slack-src fetch
bun run slack-src check   # component and thunk names Slick uses that the build no longer has
```

`check` collects every name Slick passes to `patchComponent`, `getComponent`, `dispatchThunk` and friends, and lists the ones that appear nowhere in the build as code. Find each replacement with `rg`, then confirm it in the dev app with `bun run cdp eval "getRenderedComponent('Name')"` or `thunkNames()`.

## Pitfalls

- **Never rely on module ids or minified export keys in plugin code.** They change between builds. Find things by display name, thunk name or source string, as AGENTS.md says.
- **A name in the source isn't proof it renders on desktop.** Some components only mount in the browser (`BaseFavicon`). Check with `getRenderedComponent` in the dev app.
- **Source maps are not public** (`slack.com/source-maps/…` returns 403), so these minified-then-formatted files are as close to the original as you get.
- **Disk:** each build takes ~250 MB with its formatted modules. `bun run slack-src prune --keep 1` clears old ones.
