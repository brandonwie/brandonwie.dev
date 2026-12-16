import type { ReactNode } from 'react';

import { PageAdUnit, PageAds } from '@/ads/PageAds';
import { AppLink } from '@/components/AppLink';
import { base } from '@/data/nav';
import { shellCopy } from '@/i18n/copy';
import PrintOpensRecall from './PrintOpensRecall';
import StudyPageShell from './StudyPageShell';
import StudyRoadmap from './StudyRoadmap';
import type { DsaConceptCard, DsaModule, StudyLocale } from '../../data/study';

import '../../../app/styles/pages/study-course.css';

export interface DsaStudySections {
	map: string;
	lab: string;
	notes: string;
	recall: string;
	inside: string;
}

/**
 * The structural shape every DSA course content object shares. The four
 * `Dsa*Content` interfaces each declare these fields (plus their own
 * `visuals`); typing the layout against the shared subset keeps the four
 * pages one layout instead of four copies, and `tsc` rejects any course
 * that drifts from it.
 */
export interface DsaStudyContent {
	eyebrow: string;
	title: string;
	subtitle: string;
	sections: DsaStudySections;
	coverage: string[];
	modules: DsaModule[];
	concepts: DsaConceptCard[];
}

/*
  The unit between the lab and the notes needs the notes to keep it apart from
  the unit after them. At 375 px, DSA IV's notes (2,174 to 2,924 characters by
  locale) are about 2,600 px tall; DSA III's (865 to 1,182) about 1,550 px.
*/
const LONG_NOTES_CHARS = 2000;

/**
 * Shared layout for the four DSA course pages: a header with the coverage list
 * and in-page links, then the module roadmap, the visual lab, concept notes and
 * the recall quiz. Each course keeps its thin wrapper for its content getter
 * and lab set. A server component: the ad units read `public/ads.txt`.
 *
 * Ad units sit at the end of a section (or the start of the notes), never as
 * direct children of the `.study` grid, whose row gap would add space around a
 * unit that has not loaded yet.
 *
 * Headings: one `h1`; every section an `h2`; every card title an `h3` (the
 * visualizers bring their own). The anchor ids `map`, `lab` and `recall` stay
 * because the in-page links point at them.
 */
export default function DsaStudyPageLayout({
	slug,
	locale = 'en',
	content,
	lab,
}: {
	slug: string;
	locale?: StudyLocale;
	content: DsaStudyContent;
	lab: ReactNode;
}) {
	const basePath = base(locale);
	const path = `${basePath}/study/${slug}`;
	const longNotes =
		content.concepts.reduce((sum, concept) => sum + concept.body.length, 0) >= LONG_NOTES_CHARS;
	const insideLinks = [
		{ href: '#map', label: content.sections.map },
		{ href: '#lab', label: content.sections.lab },
		{ href: '#recall', label: content.sections.recall },
	];

	return (
		<>
			<PageAds locale={locale} path={path} />
			<StudyPageShell className="course">
				<header className="study__head">
					<p className="study__crumbs" data-pagefind-ignore>
						<AppLink href={`${basePath}/study`}>
							<span aria-hidden="true">←</span> {shellCopy(locale).nav.study}
						</AppLink>
					</p>
					<p className="eyebrow">{content.eyebrow}</p>
					<h1>{content.title}</h1>
					<p className="study__lede">{content.subtitle}</p>
					<ul className="course__coverage">
						{content.coverage.map((item) => (
							<li key={item}>{item}</li>
						))}
					</ul>
					<nav className="study__toc" aria-label={content.sections.inside} data-print-hide>
						{insideLinks.map((link) => (
							<a key={link.href} href={link.href} className="text-link">
								{link.label}
							</a>
						))}
					</nav>
				</header>

				<section id="map" className="study__section" aria-labelledby="course-map">
					<h2 id="course-map" className="study__h2">
						{content.sections.map}
					</h2>
					<StudyRoadmap modules={content.modules} ariaLabel={content.sections.map} />
					<PageAdUnit locale={locale} path={path} slotkey="after-map" variant="display" />
				</section>

				<section id="lab" className="study__section" aria-labelledby="course-lab">
					<h2 id="course-lab" className="study__h2">
						{content.sections.lab}
					</h2>
					<div className="course__lab">{lab}</div>
				</section>

				<section className="study__section" aria-labelledby="course-notes">
					{longNotes ? (
						<PageAdUnit locale={locale} path={path} slotkey="after-lab" variant="in-article" />
					) : null}
					<h2 id="course-notes" className="study__h2">
						{content.sections.notes}
					</h2>
					<div className="course__grid">
						{content.concepts.map((concept) => (
							<article key={concept.title} className="course__card">
								<h3 className="course__h3">{concept.title}</h3>
								<p className="course__body">{concept.body}</p>
								<p className="course__source">{concept.source}</p>
							</article>
						))}
					</div>
					<PageAdUnit locale={locale} path={path} slotkey="after-notes" variant="in-article" />
				</section>

				<section id="recall" className="study__section" aria-labelledby="course-recall">
					<h2 id="course-recall" className="study__h2">
						{content.sections.recall}
					</h2>
					<div className="course__grid">
						{content.modules.map((module, index) => (
							<div key={index} className="course__card">
								<p className="eyebrow">{module.kicker}</p>
								<h3 className="course__h3">{module.title}</h3>
								<div className="course__recall">
									{module.recall.map((prompt) => (
										<details key={prompt.q} className="study-recall">
											<summary>{prompt.q}</summary>
											<p className="course__answer">{prompt.a}</p>
										</details>
									))}
								</div>
							</div>
						))}
					</div>
					<PrintOpensRecall />
					<PageAdUnit locale={locale} path={path} slotkey="multiplex" variant="multiplex" />
				</section>
			</StudyPageShell>
		</>
	);
}
