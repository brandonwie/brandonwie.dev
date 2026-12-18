/**
 * Regression tests for scripts/snapshot-3b-system.ts flow mapping and --check
 * invariants (brandonwie.dev#137).
 *
 * Run: deno task test
 */
import { assert, assertEquals } from 'https://deno.land/std@0.220.0/assert/mod.ts';
import { join } from 'https://deno.land/std@0.220.0/path/mod.ts';

const FLOW_IDS = [
	'rule-edit',
	'skill-delivery',
	'command-policy-to-runtimes',
	'task-publication',
	'knowledge-graduation',
	'friction-feedback',
	'privacy-single-source',
	'retrieval-choice',
];

Deno.test('the public snapshot accounts for every model flow', async (t) => {
	const tmp = await Deno.makeTempDir({ prefix: 'snapshot-3b-' });
	try {
		// The real CLI locates its output relative to the script, even in --check mode.
		const script = join(tmp, 'scripts', 'snapshot-3b-system.ts');
		const output = join(tmp, 'src', 'lib', 'data', 'system-snapshot.json');
		const b3 = join(tmp, 'b3');
		const project = join(b3, 'projects', 'b3');
		const modelPath = join(project, 'architecture', 'model.json');
		await Deno.mkdir(join(tmp, 'scripts'));
		await Deno.copyFile(new URL('./snapshot-3b-system.ts', import.meta.url), script);
		for (const dir of ['.agent-ssot/rules', '.agent-ssot/skills', 'knowledge']) {
			await Deno.mkdir(join(b3, dir), { recursive: true });
		}
		await Deno.mkdir(join(project, 'architecture'), { recursive: true });
		await Deno.mkdir(join(project, 'decisions'));
		await Deno.writeTextFile(join(project, 'decisions', '_index.md'), '');

		async function build(ids: string[]) {
			const model = {
				generated: '2026-12-03',
				layers: [],
				nodes: [],
				edges: [],
				blog_series: [],
				flows: ids.map((id) => ({ id, name: 'friction-log' })),
			};
			await Deno.writeTextFile(modelPath, JSON.stringify(model));
			return run(['--allow-env', `--allow-write=${join(tmp, 'src')}`, script]);
		}

		async function run(args: string[]) {
			const out = await new Deno.Command(Deno.execPath(), {
				args: ['run', '--allow-read', ...args],
				env: { B3_PATH: b3 },
			}).output();
			return { code: out.code, stderr: new TextDecoder().decode(out.stderr) };
		}

		await t.step('emits all curated labels in model order and passes --check', async () => {
			const result = await build(FLOW_IDS);
			assertEquals(result.code, 0, result.stderr);
			const snapshot = JSON.parse(await Deno.readTextFile(output));
			assertEquals(
				snapshot.flows.map((flow: { id: string }) => flow.id),
				FLOW_IDS,
			);
			for (const flow of snapshot.flows) assert(flow.display_label.trim());
			const check = await run([script, '--check']);
			assertEquals(check.code, 0, check.stderr);
		});

		await t.step('names all unmapped IDs and leaves the snapshot intact', async () => {
			const before = await Deno.readTextFile(output);
			const result = await build([...FLOW_IDS, 'new-flow', 'constructor']);
			assert(result.code !== 0);
			assert(result.stderr.includes('new-flow'), result.stderr);
			assert(result.stderr.includes('constructor'), result.stderr);
			assertEquals(await Deno.readTextFile(output), before);
		});

		await t.step('--check rejects a dropped flow even when the stat is unchanged', async () => {
			const snapshot = JSON.parse(await Deno.readTextFile(output));
			snapshot.flows.pop();
			await Deno.writeTextFile(output, JSON.stringify(snapshot));
			const check = await run([script, '--check']);
			assert(check.code !== 0);
			assert(check.stderr.includes('Documented flows'), check.stderr);
		});

		await t.step('warns when a label has no corresponding model flow', async () => {
			const result = await build(FLOW_IDS.slice(1));
			assertEquals(result.code, 0, result.stderr);
			assert(result.stderr.includes('rule-edit'), result.stderr);
		});

		await t.step('rejects duplicate flow IDs in both build and --check', async () => {
			const result = await build([...FLOW_IDS, 'rule-edit']);
			assert(result.code !== 0);
			assert(result.stderr.includes('Duplicate flow IDs'), result.stderr);

			const ok = await build(FLOW_IDS);
			assertEquals(ok.code, 0, ok.stderr);
			const snapshot = JSON.parse(await Deno.readTextFile(output));
			snapshot.flows.push({ ...snapshot.flows[0] });
			snapshot.stats.find((s: { metric: string }) => s.metric === 'Documented flows').value =
				String(snapshot.flows.length);
			await Deno.writeTextFile(output, JSON.stringify(snapshot));
			const check = await run([script, '--check']);
			assert(check.code !== 0);
			assert(check.stderr.includes('duplicate flow id'), check.stderr);
		});

		await t.step(
			'--check rejects uncurated flow IDs, altered labels, and duplicate stat rows',
			async () => {
				const ok = await build(FLOW_IDS);
				assertEquals(ok.code, 0, ok.stderr);

				const badFlow = JSON.parse(await Deno.readTextFile(output));
				badFlow.flows[0] = { id: 'not-a-curated-flow', display_label: '' };
				await Deno.writeTextFile(output, JSON.stringify(badFlow));
				const badFlowCheck = await run([script, '--check']);
				assert(badFlowCheck.code !== 0);
				assert(badFlowCheck.stderr.includes('not in FLOW_LABELS'), badFlowCheck.stderr);

				const badStat = JSON.parse(await Deno.readTextFile(output));
				badStat.stats.push({ metric: 'Documented flows', value: '99' });
				await Deno.writeTextFile(output, JSON.stringify(badStat));
				const badStatCheck = await run([script, '--check']);
				assert(badStatCheck.code !== 0);
				assert(
					badStatCheck.stderr.includes('duplicate stat: Documented flows'),
					badStatCheck.stderr,
				);
			},
		);
	} finally {
		await Deno.remove(tmp, { recursive: true });
	}
});
