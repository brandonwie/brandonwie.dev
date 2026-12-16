'use client';

import BstRemovalVisualizer from './BstRemovalVisualizer';
import BstTraversalVisualizer from './BstTraversalVisualizer';
import HashMapVisualizer from './HashMapVisualizer';
import HeapVisualizer from './HeapVisualizer';
import { getDsaIIContent, type StudyLocale } from '../../data/study';

/**
 * The DSA II visual lab. A client module: the visualizers' copy holds
 * functions, which a server component cannot pass to a client component.
 */
export default function DsaIILab({ locale }: { locale: StudyLocale }) {
	const { visuals } = getDsaIIContent(locale);
	return (
		<>
			<BstTraversalVisualizer copy={visuals.bstTraversal} />
			<BstRemovalVisualizer copy={visuals.bstRemoval} />
			<HeapVisualizer copy={visuals.heap} />
			<HashMapVisualizer copy={visuals.hashMap} />
		</>
	);
}
