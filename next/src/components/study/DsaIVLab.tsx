'use client';

import GraphTraversalVisualizer from './GraphTraversalVisualizer';
import LcsTableVisualizer from './LcsTableVisualizer';
import MstVisualizer from './MstVisualizer';
import PatternMatchVisualizer from './PatternMatchVisualizer';
import { getDsaIVContent, type StudyLocale } from '../../data/study';

/**
 * The DSA IV visual lab. A client module: the visualizers' copy holds
 * functions, which a server component cannot pass to a client component.
 */
export default function DsaIVLab({ locale }: { locale: StudyLocale }) {
	const { visuals } = getDsaIVContent(locale);
	return (
		<>
			<PatternMatchVisualizer copy={visuals.patternMatch} />
			<GraphTraversalVisualizer copy={visuals.graphTraversal} />
			<MstVisualizer copy={visuals.mst} />
			<LcsTableVisualizer copy={visuals.lcsTable} />
		</>
	);
}
