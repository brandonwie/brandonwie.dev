'use client';

import ArrayListVisualizer from './ArrayListVisualizer';
import BigOExplorer from './BigOExplorer';
import BinarySearchVisualizer from './BinarySearchVisualizer';
import RecursionTrace from './RecursionTrace';
import StackQueueVisualizer from './StackQueueVisualizer';
import { getDsaIContent, type StudyLocale } from '../../data/study';

/**
 * The DSA I visual lab. A client module: the visualizers' copy holds
 * functions, which a server component cannot pass to a client component.
 */
export default function DsaILab({ locale }: { locale: StudyLocale }) {
	const { visuals } = getDsaIContent(locale);
	return (
		<>
			<BigOExplorer copy={visuals.bigO} />
			<ArrayListVisualizer copy={visuals.arrayList} />
			<RecursionTrace copy={visuals.recursion} />
			<BinarySearchVisualizer copy={visuals.binarySearch} />
			<StackQueueVisualizer copy={visuals.stackQueue} />
		</>
	);
}
