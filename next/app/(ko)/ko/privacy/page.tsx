import { PrivacyPage } from '@/components/PrivacyPage';
import { generatePrivacyMetadata } from '@/seo/metadata';

export const metadata = generatePrivacyMetadata('ko');

export default function Page() {
	return <PrivacyPage locale="ko" />;
}
