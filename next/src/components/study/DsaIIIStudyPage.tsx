import DsaIIILab from './DsaIIILab';
import DsaStudyPageLayout from './DsaStudyPageLayout';
import { getDsaIIIContent, type StudyLocale } from '../../data/study';

/**
 * DsaIIIStudyPage — Georgia Tech DSA III: balanced trees and sorting. Thin wrapper over
 * `DsaStudyPageLayout`, with the lab from `DsaIIILab`.
 */
export default function DsaIIIStudyPage({ locale = 'en' }: { locale?: StudyLocale }) {
	return (
		<DsaStudyPageLayout
			slug="dsa-iii"
			locale={locale}
			content={getDsaIIIContent(locale)}
			lab={<DsaIIILab locale={locale} />}
		/>
	);
}
