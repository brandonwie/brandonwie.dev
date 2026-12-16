'use client';

import AvlTreeVisualizer from './AvlTreeVisualizer';
import DivideConquerSortVisualizer from './DivideConquerSortVisualizer';
import IterativeSortVisualizer from './IterativeSortVisualizer';
import TwoFourTreeVisualizer from './TwoFourTreeVisualizer';
import { getDsaIIIContent, type StudyLocale } from '../../data/study';

/**
 * The DSA III visual lab. A client module: the visualizers' copy holds
 * functions, which a server component cannot pass to a client component.
 */
export default function DsaIIILab({ locale }: { locale: StudyLocale }) {
	const { visuals } = getDsaIIIContent(locale);
	return (
		<>
			<AvlTreeVisualizer copy={visuals.avl} />
			<TwoFourTreeVisualizer copy={visuals.twoFour} />
			<IterativeSortVisualizer copy={visuals.iterativeSort} />
			<DivideConquerSortVisualizer copy={visuals.dcSort} />
		</>
	);
}
