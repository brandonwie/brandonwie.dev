export interface BlueskyAccount {
	readonly did: string;
	readonly handle: string;
}

/**
 * The Bluesky accounts the wire follows. Each posted about AI within 30 days of
 * 2026-12-03. The DID is the identity; the handle is a fallback name. For a new
 * account, the public AppView gives the DID:
 * `/xrpc/com.atproto.identity.resolveHandle?handle=<handle>`.
 */
export const BLUESKY_ACCOUNTS: readonly BlueskyAccount[] = [
	{ did: 'did:plc:i4kytxgsu3yfsrt2ml3o7tgq', handle: 'ai2.bsky.social' },
	{ did: 'did:plc:kft6lu4trxowqmter2b6vg6z', handle: 'simonwillison.net' },
	{ did: 'did:plc:flxq4uyjfotciovpw3x3fxnu', handle: 'emollick.bsky.social' },
	{ did: 'did:plc:brkj2yocng7vtggmyujy4khq', handle: 'natolambert.bsky.social' },
	{ did: 'did:plc:ckaz32jwl6t2cno6fmuw2nhn', handle: 'timkellogg.me' },
	{ did: 'did:plc:p72jkscm4rt4xuep3lzv6doh', handle: 'melaniemitchell.bsky.social' },
	{ did: 'did:plc:3tmaleaxipegsectvamyrkyi', handle: 'mmitchell.bsky.social' },
	{ did: 'did:plc:aeug3w4mdhnc2wv73hmrh36v', handle: 'emilymbender.bsky.social' },
	{ did: 'did:plc:m4fvxlyv4gqpugzszzp4cjxf', handle: 'alexhanna.bsky.social' },
	{ did: 'did:plc:rrjvo5jwuateqep2i7ih5ckl', handle: 'cfiesler.bsky.social' },
	{ did: 'did:plc:jg7zvku4khzmvyjwbzv4lnly', handle: 'caseynewton.bsky.social' },
	{ did: 'did:plc:o3oghox372grd6gj6qfr3lkh', handle: 'andrewgwils.bsky.social' },
	{ did: 'did:plc:oxaernim5mj2mmy3ytrvb42n', handle: 'minimaxir.bsky.social' },
	{ did: 'did:plc:7chsbgw6o6oh5oiglpgc3467', handle: 'hardmaru.bsky.social' },
	{ did: 'did:plc:h2lntyv57xgd7vsuc335lawi', handle: 'arxiv.bsky.social' },
	{ did: 'did:plc:3bwecryzndblwdqgknuwjzh4', handle: 'mila-quebec.bsky.social' },
	{ did: 'did:plc:xusfanviwkj62a5if3ui6u7h', handle: 'lchoshen.bsky.social' },
	{ did: 'did:plc:yy26b5gakct6mfnzzp4pa4qn', handle: 'ednewtonrex.bsky.social' },
	{ did: 'did:plc:vg3thtvfbgfrr3u6pf6hy3yk', handle: 'dorialexander.bsky.social' },
	{ did: 'did:plc:o3pmmtxoor73pszydv7pffsv', handle: 'pytorch.org' },
	{ did: 'did:plc:7pomygqzjfkcig5cjevttro4', handle: 'mozilla.ai' },
];
