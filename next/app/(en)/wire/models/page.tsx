import { HistoryPage } from '@/components/wire/HistoryPage';
import { generateHistoryMetadata } from '@/seo/metadata';

export const metadata = generateHistoryMetadata('en', 'models');

export default function Page() {
	return <HistoryPage locale="en" section="models" />;
}
