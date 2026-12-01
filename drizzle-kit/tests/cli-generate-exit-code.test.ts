import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { afterEach, expect, test, vi } from 'vitest';
import { prepareAndMigratePg } from '../src/cli/commands/migrate';
import type { GenerateConfig } from '../src/cli/commands/utils';

const directories: string[] = [];

afterEach(() => {
	vi.restoreAllMocks();
	for (const directory of directories.splice(0)) rmSync(directory, { force: true, recursive: true });
});

// Schema paths are read under TEST_CONFIG_PATH_PREFIX (tests/cli/), so the files live there.
const schemaFile = (directory: string, name: string, column: string) => {
	writeFileSync(
		join(directory, `${name}.ts`),
		`import { integer, pgTable, text } from 'drizzle-orm/pg-core';
export const users = pgTable('users', { id: integer('id').primaryKey(), ${column}: text('${column}') });
`,
	);
	return `${basename(directory)}/${name}.ts`;
};

// Dropping one column and adding another asks "created or renamed?", which throws without a TTY.
// generate must not report that failure as success.
test('generate exits with 1 when it fails', async () => {
	const directory = mkdtempSync(join(__dirname, 'cli', 'generate-exit-'));
	directories.push(directory);
	const config: GenerateConfig = {
		dialect: 'postgresql',
		schema: schemaFile(directory, 'first', 'name'),
		// Like the schema, `out` is read relative to the working directory.
		out: `tests/cli/${basename(directory)}/drizzle`,
		breakpoints: true,
		prefix: 'index',
		custom: false,
		bundle: false,
		name: 'first',
	};
	await prepareAndMigratePg(config);
	expect(existsSync(join(directory, 'drizzle', '0000_first.sql'))).toBe(true);

	const exit = vi.spyOn(process, 'exit').mockImplementation(
		((code?: number) => {
			throw new Error(`process.exit(${code})`);
		}) as never,
	);
	const error = vi.spyOn(console, 'error').mockImplementation(() => {});
	await expect(
		prepareAndMigratePg({ ...config, name: 'second', schema: schemaFile(directory, 'second', 'title') }),
	).rejects.toThrow('process.exit(1)');

	expect(exit).toHaveBeenCalledTimes(1);
	expect(String(error.mock.calls[0]?.[0])).toContain('Interactive prompts require a TTY terminal');
	expect(existsSync(join(directory, 'drizzle', '0001_second.sql'))).toBe(false);
});
