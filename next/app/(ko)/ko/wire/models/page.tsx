import { HistoryPage } from '@/components/wire/HistoryPage';
import { generateHistoryMetadata } from '@/seo/metadata';

export const metadata = generateHistoryMetadata('ko', 'models');

export default function Page() {
	return <HistoryPage locale="ko" section="models" />;
}
