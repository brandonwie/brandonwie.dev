import { AppLink } from '@/components/AppLink';
import { listPosts } from '@/content/post-list';
import { titleNodes } from '@/content/title';
import { base, postHref } from '@/data/nav';
import { systemCopy } from '@/i18n/copy';
import type { Locale } from '@/i18n/locale';

import '../../app/styles/pages/system-index.css';

export interface SystemPageProps {
	locale?: Locale;
}

// Three entry points into the longer series, in reading order.
const READING_PATH = [
	'one-folder-three-agents',
	'parallel-agents-no-collisions',
	'the-token-stack',
];

export function SystemPage({ locale = 'en' }: SystemPageProps) {
	const copy = systemCopy(locale);
	const hubHref = `${base(locale)}/system/b3`;
	const posts = listPosts(locale);

	return (
		<div className="system">
			<header className="system__head">
				<p className="eyebrow">{copy.subtitle}</p>
				<h1>{copy.title}</h1>
				<p className="system__lede">{copy.indexIntro}</p>
			</header>

			<ul className="system__list">
				<li>
					<AppLink href={hubHref} className="system__row" data-row>
						<span className="system__name">
							{copy.openHub} <span aria-hidden="true">→</span>
						</span>
						<span className="system__desc">{copy.pageDescription}</span>
					</AppLink>
				</li>
				{READING_PATH.map((slug) => {
					const post = posts.find((entry) => entry.slug === slug);
					if (!post) return null;
					return (
						<li key={slug}>
							<AppLink href={postHref(slug, locale)} className="system__row" data-row>
								<span className="system__name">{titleNodes(post.frontmatter.title)}</span>
								<span className="system__desc">{post.frontmatter.description}</span>
							</AppLink>
						</li>
					);
				})}
			</ul>
		</div>
	);
}

export default SystemPage;
