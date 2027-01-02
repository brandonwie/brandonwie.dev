---
tags: [architecture, adr, decision, adsense, privacy]
created: 2026-12-16
updated: 2027-01-02
status: completed
related:
  - ./0002-v2-text-first-blog.md
  - ./0003-live-ai-wire-page.md
  - ../../DESIGN.md
when_used: Read before a change that adds a route, or adds, moves or removes an ad unit.
---

# ADR-0005 · Ads on a listed set of pages beyond the articles

**Status:** Accepted, 2026-12-16 **Decision owner:** Brandon **Extends:** PR
#132, "feat(adsense): add article-only adsense units and update privacy
disclosures"

## Context

- **Before.** PR #132 (commit `addade6`, 2026-12-14) put Google AdSense on
  `/posts/*` and `/ko/posts/*` only. Every other route carried no ad code. A
  click from an article to any other route loaded a full document, so the ad
  script did not follow the reader.
- **Account state.** The AdSense API reports the site as READY. Google's TCF
  consent message for the EEA, the UK and Switzerland is Published. Auto ads
  have Anchor and Side rail on, In-page and Vignette off. Three manual units are
  ACTIVE: display `3945481726`, in-article `3698244721` and multiplex
  `4627862218`. These are account settings; this decision changes none of them.
- **Request.** On 2026-12-16 Brandon asked to extend ads to `/wire`, `/study`,
  `/system/b3`, `/about` and their subroutes, the home page and the Korean
  pages, with the EU restrictions in mind. He approved public ad placement with
  that request.
- **Policy research.** Three Google policies bear on pages that are not
  articles:
  - [More ads than publisher-content](https://support.google.com/publisherpolicies/answer/11169917):
    ads must not exceed publisher-content, which "does not include whitespace,
    header or footer content, or links to other content on the site".
  - [Ads on screens without publisher-content](https://support.google.com/publisherpolicies/answer/11112688):
    no ads on screens "used for alerts, navigation or other behavioral
    purposes", or on dead-end screens such as error pages. Google "may limit or
    disable ad serving on pages with low value content".
  - [Ads on screens with replicated content](https://support.google.com/publisherpolicies/answer/11190248):
    no ads on content copied from other sites "without additional commentary,
    curation, or otherwise adding value". Google also writes: "Don't place ads
    on automatically generated content without manual review or curation"
    (answer 11112688).

  The research judged the home page (a post index), the study index (a hub of
  links) and the live wire (third-party titles) higher risk under these
  policies and advised against them.

## Decision

Ads run on these routes, each in English and under `/ko`:

| Route                                                           | Page                          |
| --------------------------------------------------------------- | ----------------------------- |
| `/posts/*`                                                      | Articles (as before)          |
| `/`                                                             | Post index                    |
| `/wire`, `/wire/archive`, `/wire/models`                        | AI wire, archive and rankings |
| `/study`                                                        | Study index                   |
| `/study/dsa-i` to `/study/dsa-iv`, `/study/aws-ai-practitioner` | Study pages                   |
| `/system/b3`                                                    | B3                            |
| `/about`                                                        | About                         |

These stay ad-free: `/system` (a hub of four links), `/feed` (outbound links,
noindex), `/privacy`, `/talks/*` (an unlisted deck), the not-found route, the
`.md` copies of posts, and a Korean post URL that serves the English body
because the post has no translation. The error route renders no ad units of its
own, though a client error on an ad page stays inside that document (see item 1).

1. **Allowlist.** `AD_ROUTES` in `next/src/ads/ad-routes.ts` lists the ad
   routes. A route that is not on the list renders no ad code, so a new route is
   ad-free until a line is added. A click from an ad route to an ad-free route
   loads a full document, so the ad script does not carry over. A client error
   on an ad page at the same address shows the error page without a reload, so
   an error that repeats cannot request ads in a loop. Because that error screen
   stays inside the ad document, the ad script keeps running there until leaving
   for an ad-free page loads a new document without it; a client navigation from
   an ad page into a page that fails reloads once.
2. **Density.** The units of a page stay at or under 25% of the mobile main
   content height, and the units with Google's anchor ad at or under 30%, the
   [Better Ads](https://www.betterads.org/mobile-ad-density-higher-than-30/)
   limit (`next/src/ads/ad-budget.json`). The layout check measures both. On the
   home page the measured height is the post list, which Google does not count as
   publisher-content. Google
   sets no fixed number of units. Two units always have at least one full content
   section between them.
3. **Placement.**
   - The label is "Advertisements" in English and "광고" in Korean. Google
     allows "Advertisements" or "Sponsored Links"
     ([ad placement policies](https://support.google.com/adsense/answer/1346295)).
     The English label changes on articles too.
   - A unit keeps its framed, labelled box. It sits at least 24 px, and
     normally a whole block of prose, away from a search box, filter, tab,
     button, input, quiz toggle, visualizer, pager or date picker. Units on the
     DSA courses have no prose on one side: one stands before the visual lab, one
     after the recall questions and, on DSA IV, one after the last visualizer.
   - No unit inside a list of links, no unit that looks like a row, and no unit
     directly under a heading such as "Read more" or "Links".
   - The home page is the one exception. It is a single long list, so two framed
     units stand between blocks of rows, each outside the `<ol>`. They mount
     only on the unfiltered list, and a filter or a visit to the search box ends
     them for that page view (`next/src/components/IndexAds.tsx`).
   - No unit inside a loading, empty or zero-result area. On `/wire` the unit
     stands in the notes, which show in every state of the list. A unit that must go
     leaves the DOM; CSS never hides a served ad. It is not requested again on
     the same page view.
   - One push per `<ins>`: no new request on a poll, timer, filter change or
     re-render.
   - No custom sticky units, and no clipping, overlay or resizing of a served
     ad. Ads do not print.
   - `unfill-optimized`, the answer when Google fills an empty unit with its own
     suggestions ("Discover more"), counts as filled: the unit gets the frame
     and the label
     ([data-ad-status](https://support.google.com/adsense/answer/10762946)).
   - A unit reserves no space. Google gives it a height when it asks for an ad,
     and an unfilled unit gives that height back, so a unit in view can move
     the content below it. Keeping that space would leave an empty box, and
     Google does not recommend loading a unit hidden.
4. **No ad requests from automated checks.** No check or agent loads a page in
   a browser in a way that can request an ad, on the live site or on a local
   build. A browser check blocks Google's ad and consent hosts before its first
   navigation. Nobody clicks an ad.
5. **Consent in the EEA, the UK and Switzerland.** Google's certified TCF
   message runs on each page that loads the ad tag. AdSense adds its own
   consent revocation link at the bottom of
   pages that contain the AdSense code
   ([consent revocation](https://support.google.com/adsense/answer/10959060)).
   The site therefore adds no consent control of its own. `/privacy` loads no
   ad script, so it shows neither the message nor the link; its text tells the
   reader where the link is.
6. **Auto ads.** Anchor, side rail, vignette and automatically placed ads come
   from the Auto ads settings in the AdSense console. Google documents no way
   to switch them off in site code. Its script can ask for them after the first
   manual unit too, so dropping `?client=` from the script address is no
   reliable switch, and on a page without units that address is what starts
   the consent message. The switch is in the console: Ads, By site, Edit for
   `brandonwie.dev`
   ([Auto ads settings](https://support.google.com/adsense/answer/9305577)).
   On 2027-01-02 a large anchor ad covered the post list on a desktop screen,
   and about 400 px of blank space stood above the header on a phone. Site code
   puts nothing above the header. To keep only the manual units, turn off both
   Auto ads and Auto optimize for the site; an Auto optimize experiment can
   switch formats on by itself.

## Consequences

- Ads appear on every listed page in both languages. The privacy page names the
  pages with ads and the pages without them, and its review date is
  2026-12-16.
- **Accepted risk.** The home page, the study index and the live wire are the
  pages the research judged higher risk under the three policies above. Brandon
  named them, so they carry ads under the strictest placement rules. The live
  wire and the archive show titles that code selects; no person reads them
  first. They rely on the hand-picked sources and word lists, the spiral and the
  notes as curation and added value, and Google may judge that too little. On
  the home page, Google's in-feed guidance allows ads
  [inside a home page feed](https://support.google.com/adsense/answer/9189559),
  but the rows are links. Google may
  limit or disable ad serving on a page it judges low in publisher-content.
- **Undo.** Remove the route from `AD_ROUTES` in `next/src/ads/ad-routes.ts`.
  Its page then renders no ad code, its units render nothing, and a click from
  an ad page to it loads a full document.
- **EU.** The consent message and the revocation link come from Google's tag on
  each ad page, not from site code. Nobody has yet seen the message from an EEA,
  UK or Swiss address; that check stays open.
