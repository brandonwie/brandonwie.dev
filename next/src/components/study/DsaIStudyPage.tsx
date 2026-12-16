import DsaILab from './DsaILab';
import DsaStudyPageLayout from './DsaStudyPageLayout';
import { getDsaIContent, type StudyLocale } from '../../data/study';

/**
 * DsaIStudyPage — Georgia Tech DSA I: Big-O, arrays, recursion, binary
 * search, stacks and queues. Thin wrapper over `DsaStudyPageLayout`, with the
 * lab from `DsaILab`.
 */
export default function DsaIStudyPage({ locale = 'en' }: { locale?: StudyLocale }) {
	return (
		<DsaStudyPageLayout
			slug="dsa-i"
			locale={locale}
			content={getDsaIContent(locale)}
			lab={<DsaILab locale={locale} />}
		/>
	);
}
