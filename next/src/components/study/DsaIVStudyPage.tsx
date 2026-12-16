import DsaIVLab from './DsaIVLab';
import DsaStudyPageLayout from './DsaStudyPageLayout';
import { getDsaIVContent, type StudyLocale } from '../../data/study';

/**
 * DsaIVStudyPage — Georgia Tech DSA IV: pattern matching, graphs, dynamic
 * programming. Thin wrapper over `DsaStudyPageLayout`, with the lab from
 * `DsaIVLab`.
 */
export default function DsaIVStudyPage({ locale = 'en' }: { locale?: StudyLocale }) {
	return (
		<DsaStudyPageLayout
			slug="dsa-iv"
			locale={locale}
			content={getDsaIVContent(locale)}
			lab={<DsaIVLab locale={locale} />}
		/>
	);
}
