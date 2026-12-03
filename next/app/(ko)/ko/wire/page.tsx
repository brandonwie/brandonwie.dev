import type { Metadata } from 'next';

import { WirePage } from '@/components/wire/WirePage';
import { generateWireMetadata } from '@/seo/metadata';
// The spiral's styles load on this route only.
import '../../../styles/pages/wire.css';

export const metadata: Metadata = generateWireMetadata('ko');

export default function KoreanWirePage() {
	return <WirePage locale="ko" />;
}
