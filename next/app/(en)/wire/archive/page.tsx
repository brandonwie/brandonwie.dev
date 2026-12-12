import { HistoryPage } from '@/components/wire/HistoryPage';
import { generateHistoryMetadata } from '@/seo/metadata';

export const metadata = generateHistoryMetadata('en', 'archive');

export default function Page() {
	return <HistoryPage locale="en" section="archive" />;
}
