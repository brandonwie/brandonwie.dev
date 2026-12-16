import DsaIILab from './DsaIILab';
import DsaStudyPageLayout from './DsaStudyPageLayout';
import { getDsaIIContent, type StudyLocale } from '../../data/study';

/**
 * DsaIIStudyPage — Georgia Tech DSA II: BSTs, heaps, hash maps. Thin wrapper over
 * `DsaStudyPageLayout`, with the lab from `DsaIILab`.
 */
export default function DsaIIStudyPage({ locale = 'en' }: { locale?: StudyLocale }) {
	return (
		<DsaStudyPageLayout
			slug="dsa-ii"
			locale={locale}
			content={getDsaIIContent(locale)}
			lab={<DsaIILab locale={locale} />}
		/>
	);
}
