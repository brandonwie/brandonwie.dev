import { SOCIAL } from '../seo';

export type AboutLocale = 'en' | 'ko';

export interface AboutMetric {
	value: string;
	label: string;
}

export interface AboutTimelineItem {
	year: string;
	title: string;
	body: string;
}

export interface AboutPrinciple {
	title: string;
	body: string;
}

export interface AboutSystem {
	title: string;
	kicker: string;
	body: string;
	href: string;
}

export interface AboutLink {
	label: string;
	href: string;
}

/** The same in both locales: the names are proper nouns. */
const CONTACT_LINKS: AboutLink[] = [
	{ label: 'Email', href: `mailto:${SOCIAL.email}` },
	{ label: 'GitHub', href: SOCIAL.github },
	{ label: 'LinkedIn', href: SOCIAL.linkedin },
	{ label: 'X', href: SOCIAL.x },
];

export interface AboutContent {
	metaTitle: string;
	metaDescription: string;
	eyebrow: string;
	title: string;
	subtitle: string;
	intro: string[];
	metrics: AboutMetric[];
	sections: {
		arc: string;
		now: string;
		systems: string;
		principles: string;
		learning: string;
		contact: string;
	};
	systemsIntro: string;
	contactIntro: string;
	timeline: AboutTimelineItem[];
	now: AboutPrinciple[];
	systems: AboutSystem[];
	principles: AboutPrinciple[];
	learning: {
		kicker: string;
		title: string;
		body: string;
		items: string[];
	};
	links: AboutLink[];
}

const content: Record<AboutLocale, AboutContent> = {
	en: {
		metaTitle: 'About Brandon Wie',
		metaDescription:
			'Brandon Wie is a full-stack AI engineer at Playtag in Seoul. He builds web interfaces and backend services for AI video analysis.',
		eyebrow: 'About Brandon',
		title: 'I studied film. Now I write software for video analysis.',
		subtitle:
			'I’m a full-stack AI engineer at Playtag in Seoul. I work on the tools people use to review what AI finds in a video.',
		intro: [
			'In 2019, I switched from film to software. I taught myself to program and got my start building for the web.',
			'When something looks wrong, I follow it back through the code and logs. I use tests to check my assumptions and write down what changed my mind.',
		],
		metrics: [
			{ value: 'Seoul', label: 'Korean and English' },
			{ value: 'Playtag', label: 'Current workplace' },
			{ value: 'Full stack', label: 'Web and backend services' },
			{ value: '2019', label: 'Switched to software' },
		],
		sections: {
			arc: 'Career arc',
			now: 'What I do at Playtag',
			systems: 'Projects',
			principles: 'Operating principles',
			learning: 'Learning edge',
			contact: 'Contact',
		},
		systemsIntro: 'Systems I build and maintain outside the day job.',
		contactIntro: 'The best ways to reach me.',
		timeline: [
			{
				year: '2004–2012',
				title: 'Film and theatre at Hanyang',
				body: 'Studied cinematography, film directing, sound, and editing before software became the craft.',
			},
			{
				year: '2019–2021',
				title: 'Self-study into engineering',
				body: 'Built a foundation through JavaScript, Java, C, Nand2Tetris, algorithms, and production-oriented web work.',
			},
			{
				year: '2021–2026',
				title: 'From the frontend to production',
				body: 'Across several roles, I moved from building web interfaces to running backend services. At Playtag from 2023 to 2025, I also helped automate deployments.',
			},
			{
				year: '2026–present',
				title: 'Back at Playtag',
				body: 'I returned in August 2026 to work on AI video analysis. I help build, release, and maintain the product.',
			},
		],
		now: [
			{
				title: 'Web interfaces',
				body: 'I build the screens people use to review an analysis, paying close attention to how the results are laid out.',
			},
			{
				title: 'Backend services',
				body: 'I build and maintain the services that deliver results to the web app.',
			},
			{
				title: 'Releases and reliability',
				body: 'I test changes before release and track down bugs that surface in production.',
			},
		],
		systems: [
			{
				title: 'B3',
				kicker: "Brandon's Binary Brain",
				body: 'A version-controlled personal operating system for notes, agent rules, skills, reviewer loops, and decision memory.',
				href: '/system/b3',
			},
			{
				title: 'Crucio',
				kicker: 'AI knowledge platform',
				body: 'A personal AI system for model experimentation, knowledge workflows, and pipeline inspection.',
				href: 'https://crucio.brandonwie.dev',
			},
			{
				title: 'brandonwie.dev',
				kicker: 'public learning surface',
				body: 'The place where production notes become essays after the evidence is strong enough to share.',
				href: '/',
			},
		],
		principles: [
			{
				title: 'Correctness before cleverness',
				body: 'I check what happens when an input is missing or the same request arrives twice.',
			},
			{
				title: 'Evidence beats confidence',
				body: 'I use AI heavily, but decisions still need tests, logs, diffs, production data, and explicit ownership.',
			},
			{
				title: 'Write the tradeoff down',
				body: 'Good systems work is remembering why a decision was reasonable when the context is no longer fresh.',
			},
		],
		learning: {
			kicker: 'Building toward',
			title: 'MLOps and AI engineering, without pretending the work is already done.',
			body: 'The next edge is deeper computer science and AI systems work: graduate-level foundations, production ML infrastructure, and tools that make agents easier to verify.',
			items: [
				'Georgia Tech OMSCS target: Fall 2027',
				'GTx math and algorithms certificates',
				'AWS Developer and Solutions Architect track',
				'Operating systems, concurrency, and lower-level systems depth',
			],
		},
		links: CONTACT_LINKS,
	},
	ko: {
		metaTitle: 'Brandon Wie 소개',
		metaDescription:
			'서울에서 Playtag의 풀스택 AI 엔지니어로 일하는 Brandon Wie입니다. AI 영상 분석을 위한 웹 화면과 백엔드 서비스를 만듭니다.',
		eyebrow: 'Brandon 소개',
		title: '영화를 전공했고, 지금은 영상 분석 소프트웨어를 만듭니다.',
		subtitle:
			'서울에서 Playtag의 풀스택 AI 엔지니어로 일합니다. AI가 영상을 분석한 결과를 사람들이 살펴볼 수 있는 도구를 만듭니다.',
		intro: [
			'2019년에 영화에서 소프트웨어 개발로 진로를 바꿨습니다. 독학으로 프로그래밍을 배운 뒤 웹 개발자로 일을 시작했습니다.',
			'이상한 점이 보이면 코드와 로그를 따라가며 원인을 찾습니다. 제 짐작이 맞는지 테스트로 확인하고, 생각이 바뀌면 그 이유를 적어 둡니다.',
		],
		metrics: [
			{ value: '서울', label: '한국어와 영어' },
			{ value: 'Playtag', label: '현재 직장' },
			{ value: '풀스택', label: '웹과 백엔드 서비스' },
			{ value: '2019', label: '소프트웨어 개발로 전환' },
		],
		sections: {
			arc: '커리어 흐름',
			now: 'Playtag에서 하는 일',
			systems: '프로젝트',
			principles: '작업 원칙',
			learning: '다음 학습 지점',
			contact: '연락',
		},
		systemsIntro: '회사 일 밖에서 만들고 유지하는 시스템들입니다.',
		contactIntro: '가장 편한 연락 방법입니다.',
		timeline: [
			{
				year: '2004–2012',
				title: '한양대학교 영화와 연극',
				body: '촬영, 연출, 사운드, 편집을 공부했습니다. 소프트웨어 이전의 첫 번째 제작 언어였습니다.',
			},
			{
				year: '2019–2021',
				title: '독학으로 엔지니어링 진입',
				body: 'JavaScript, Java, C, Nand2Tetris, 알고리즘, 실무형 웹 개발로 기반을 만들었습니다.',
			},
			{
				year: '2021–2026',
				title: '웹 화면 개발에서 서비스 운영까지',
				body: '여러 회사에서 웹 화면을 만들며 백엔드 개발과 서비스 운영까지 맡게 됐습니다. 2023년부터 2025년까지 Playtag에서 일하며 배포 자동화에도 참여했습니다.',
			},
			{
				year: '2026–현재',
				title: 'Playtag 복귀',
				body: '2026년 8월에 다시 합류했습니다. 지금은 AI 영상 분석 제품의 개발과 배포, 운영에 참여합니다.',
			},
		],
		now: [
			{
				title: '웹 화면 개발',
				body: '분석 결과를 한눈에 파악할 수 있도록 정보를 정리하고 화면을 만듭니다.',
			},
			{
				title: '백엔드 개발',
				body: '분석 결과를 웹 앱에 전달하는 서비스를 개발하고 유지보수합니다.',
			},
			{
				title: '배포와 운영',
				body: '배포 전에 변경 사항을 테스트하고, 운영 중 문제가 생기면 원인을 찾아 고칩니다.',
			},
		],
		systems: [
			{
				title: 'B3',
				kicker: "Brandon's Binary Brain",
				body: '노트, 에이전트 규칙, 스킬, 리뷰 루프, 결정 기억을 버전 관리하는 개인 운영체제입니다.',
				href: '/ko/system/b3',
			},
			{
				title: 'Crucio',
				kicker: 'AI knowledge platform',
				body: '모델 실험, 지식 워크플로, 파이프라인 점검을 위한 개인 AI 시스템입니다.',
				href: 'https://crucio.brandonwie.dev',
			},
			{
				title: 'brandonwie.dev',
				kicker: 'public learning surface',
				body: '프로덕션 노트가 충분한 근거를 갖춘 뒤 공개 글이 되는 장소입니다.',
				href: '/ko',
			},
		],
		principles: [
			{
				title: '기교보다 정확성',
				body: '입력값이 빠지거나 같은 요청이 두 번 들어오면 어떻게 되는지 확인합니다.',
			},
			{
				title: '자신감보다 증거',
				body: 'AI를 많이 쓰지만 결정은 테스트, 로그, diff, 프로덕션 데이터, 명시적인 책임으로 확인합니다.',
			},
			{
				title: '트레이드오프를 기록하기',
				body: '좋은 시스템 작업은 시간이 지나도 왜 그 결정이 합리적이었는지 기억하게 만드는 일입니다.',
			},
		],
		learning: {
			kicker: 'Building toward',
			title: 'MLOps와 AI Engineering. 이미 끝낸 일처럼 말하지 않고, 지금 쌓는 방향으로 말합니다.',
			body: '다음 경계는 더 깊은 CS와 AI 시스템입니다. 대학원 수준의 기초, 프로덕션 ML 인프라, 검증 가능한 에이전트 도구를 공부하고 있습니다.',
			items: [
				'Georgia Tech OMSCS 목표: Fall 2027',
				'GTx 수학과 알고리즘 certificate',
				'AWS Developer / Solutions Architect 트랙',
				'운영체제, 동시성, 더 낮은 레벨의 시스템 이해',
			],
		},
		links: CONTACT_LINKS,
	},
};

export function getAboutContent(locale: AboutLocale): AboutContent {
	return content[locale];
}
