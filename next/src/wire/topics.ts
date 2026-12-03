export interface Topic {
	readonly id: string;
	readonly label: string;
	readonly match: RegExp;
}

/** Subjects a story can belong to. Labels are names, so they are not translated. */
export const TOPICS: readonly Topic[] = [
	{ id: 'openai', label: 'OpenAI', match: /\b(?:openai|chatgpt|gpt-?\d[\w.]*|sora|codex)\b/i },
	{ id: 'anthropic', label: 'Anthropic', match: /\b(?:anthropic|claude)\b/i },
	{ id: 'google', label: 'Google', match: /\b(?:gemini|deepmind|gemma|notebooklm)\b/i },
	{ id: 'meta', label: 'Meta', match: /\b(?:meta ai|llama[ -]?\d[\w.]*)\b/i },
	{ id: 'microsoft', label: 'Microsoft', match: /\b(?:microsoft|msft|copilot|phi-\d)\b/i },
	{ id: 'xai', label: 'xAI', match: /\b(?:xai|grok)\b/i },
	{ id: 'mistral', label: 'Mistral', match: /\bmistral\b/i },
	{ id: 'deepseek', label: 'DeepSeek', match: /\bdeepseek\b/i },
	{ id: 'qwen', label: 'Qwen', match: /\b(?:qwen|alibaba)\b/i },
	{ id: 'nvidia', label: 'NVIDIA', match: /\bnvidia\b/i },
	{ id: 'agents', label: 'Agents', match: /\b(?:agents?|agentic|mcp|tool[- ]use)\b/i },
	{
		id: 'coding',
		label: 'Coding',
		match: /\b(?:coding|claude code|codex|copilot|cursor|vibe[- ]cod\w+|software engineer\w*)\b/i,
	},
	{
		id: 'open',
		label: 'Open weights',
		match:
			/\b(?:open[- ]source|open[- ]weights?|gguf|ollama|llama\.cpp|self[- ]host\w*|local (?:llm|model)s?)\b/i,
	},
	{
		id: 'safety',
		label: 'Safety',
		match: /\b(?:safety|alignment|jailbreak\w*|interpretab\w+|red[- ]team\w*)\b/i,
	},
	{
		id: 'policy',
		label: 'Policy',
		match: /\b(?:regulat\w+|lawsuit|copyright|court|senate|congress|eu ai act|policy)\b/i,
	},
	{ id: 'reasoning', label: 'Reasoning', match: /\b(?:reasoning|chain[- ]of[- ]thought)\b/i },
	{
		id: 'retrieval',
		label: 'Retrieval',
		match: /\b(?:rag|retrieval|embeddings?|vector (?:db|database|search))\b/i,
	},
	{ id: 'vision', label: 'Vision', match: /\b(?:vision|images?|video|diffusion|multimodal)\b/i },
	{ id: 'speech', label: 'Speech', match: /\b(?:speech|voice|audio|tts|asr)\b/i },
	{ id: 'robotics', label: 'Robotics', match: /\b(?:robot\w*|embodied|humanoid)\b/i },
	{
		id: 'evals',
		label: 'Evals',
		match: /\b(?:benchmark\w*|evals?|evaluation|leaderboard|swe-bench)\b/i,
	},
	{
		id: 'training',
		label: 'Training',
		match: /\b(?:fine[- ]?tun\w+|training|distill\w+|lora|reinforcement learning)\b/i,
	},
	{
		id: 'inference',
		label: 'Inference',
		match: /\b(?:inference|quantiz\w+|latency|throughput)\b/i,
	},
	{
		id: 'compute',
		label: 'Compute',
		match: /\b(?:gpus?|chips?|data ?cent(?:er|re)s?|compute|tsmc)\b/i,
	},
];

const TOPIC_LIMIT = 3;

/** The first topics, in lexicon order, that the text names. */
export function matchTopics(value: string): readonly string[] {
	const found: string[] = [];
	for (const topic of TOPICS) {
		if (topic.match.test(value)) {
			found.push(topic.id);
			if (found.length === TOPIC_LIMIT) break;
		}
	}
	return found;
}

const AI_HINT =
	/\b(?:ai|a\.i\.|agi|genai|llms?|ml|machine learning|deep learning|neural|transformers?|language models?|models?|gpt|prompt\w*|arxiv|datasets?)\b/i;

/** Whether free text from a curated account is about AI at all. */
export function isAboutAi(value: string): boolean {
	return AI_HINT.test(value) || matchTopics(value).length > 0;
}
